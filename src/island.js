import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import { MprisController } from './mpris.js';
import { SystemStatusMonitor } from './system-status.js';
import { AlbumArtView } from './album-art.js';
import { CountdownTimer } from './timer.js';
import { CavaVisualizer } from './audio-visualizer.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Black body with concave "shoulders" that flare into the screen edge.
// St CSS cannot draw inverted corners, so the notch is painted with Cairo.
function drawNotch(cr, w, h, flare, radius, [red, green, blue, alpha]) {
    cr.moveTo(0, 0);
    cr.arc(0, flare, flare, -Math.PI / 2, 0);
    cr.lineTo(flare, h - radius);
    cr.arcNegative(flare + radius, h - radius, radius, Math.PI, Math.PI / 2);
    cr.lineTo(w - flare - radius, h);
    cr.arcNegative(w - flare - radius, h - radius, radius, Math.PI / 2, 0);
    cr.lineTo(w - flare, flare);
    cr.arc(w, flare, flare, Math.PI, 3 * Math.PI / 2);
    cr.closePath();
    cr.setSourceRGBA(red, green, blue, alpha);
    cr.fill();
}

// Solid transport glyphs, drawn here so the user's icon theme cannot turn
// them into outlines.
const triangles = 'M2.5 6.5L11.5 12L2.5 17.5ZM12.5 6.5L21.5 12L12.5 17.5Z';
const solid = d => `<path d="${d}" stroke-width="1.8" stroke-linejoin="round"/>`;
const skip10 = arrowTransform => `<g transform="${arrowTransform}">`
    + '<path d="M18.5 7.5A8.5 8.5 0 1 1 12 4.5" fill="none" stroke-width="2" stroke-linecap="round"/>'
    + '<path d="M11.5 1.8L15.8 4.5L11.5 7.2Z" stroke-width="1" stroke-linejoin="round"/></g>'
    + '<path d="M8 11.2L9.6 10.2V16" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<ellipse cx="14" cy="13.1" rx="2" ry="2.9" fill="none" stroke-width="1.6"/>';
const GLYPHS = {
    play: solid('M7 5L19.5 12L7 19Z'),
    pause: '<rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/>',
    next: solid(triangles),
    previous: `<g transform="matrix(-1 0 0 1 24 0)">${solid(triangles)}</g>`,
    seekForward: skip10(''),
    seekBack: skip10('matrix(-1 0 0 1 24 0)'),
    timer: '<circle cx="12" cy="13" r="8" fill="none" stroke-width="2"/><path d="M12 9V13L15 15M9 2H15M12 2V5" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
};

function glyphIcon(name) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" '
        + `fill="#ffffff" stroke="#ffffff" stroke-width="0">${GLYPHS[name]}</svg>`;
    return Gio.BytesIcon.new(new GLib.Bytes(new TextEncoder().encode(svg)));
}

// Unscaled layout metrics (px). The expanded width is derived from these so
// the two columns always fit; it is never a hand-picked number.
const SIDE_WIDTH = 200;          // right column: date + cards
const LEFT_MIN_WIDTH = 240;      // left column: five 34px buttons + spacing
const COLUMN_GAP = 24;
const TIMER_COLUMN_WIDTH = 160;

export class DynamicIsland {
    constructor(settings, openPreferences) {
        this._settings = settings;
        this._openPreferences = openPreferences;
        this._expanded = false;
        this._timerExpanded = false;
        this._hasPositioned = false;
        this._signals = [];
        this._clockSource = 0;
        this._destroyed = false;
        this._mediaState = null;
        this._notificationState = null;
        this._systemState = null;
        this._notificationSignals = [];
        this._mediaProgressSource = 0;
        this._timer = new CountdownTimer(() => {
            this._updateTimer();
            // The compact label shows a running countdown.
            this._updateMedia();
        }, () => Main.notify('Timer finished', 'Your countdown is complete.'));
        this._timer.setDuration(300);
        this._visualizer = new CavaVisualizer(bars => {
            this._visualizerBars = bars;
            this._updateVisualizerColor();
            this._miniVisualizer?.queue_repaint();
            this._trackVisualizer?.queue_repaint();
        }, settings);
        this._visualizerBars = Array(settings.get_int('audio-visualizer-bars')).fill(0);
        this._visualizerColor = [0.48, 0.88, 0.72];
    }

    _connectSignal(object, signal, callback) {
        const id = object.connect(signal, callback);
        this._signals.push({ object, id });
    }

    enable() {
        this._button = new St.Widget({
            style_class: 'dynamic-island',
            // Without a layout manager the child keeps its natural size at the
            // top-left corner: no centering, no filling.
            layout_manager: new Clutter.BinLayout(),
            can_focus: true,
            track_hover: true,
            reactive: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.START,
            accessible_name: 'Dynamic Island',
        });

        this._content = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'dynamic-island-content',
            x_expand: true,
        });

        this._header = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-header',
            x_expand: true,
        });

        this._miniCover = new AlbumArtView({
            iconSize: 28,
            styleClass: 'dynamic-island-mini-cover',
            visible: false,
        });

        this._primaryLabel = new St.Label({
            text: 'Dynamic Island',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'dynamic-island-primary',
            x_expand: true,
        });

        this._clockLabel = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'dynamic-island-clock',
        });

        this._header.add_child(this._miniCover);
        this._header.add_child(this._primaryLabel);
        this._miniVisualizer = this._makeVisualizer('dynamic-island-mini-visualizer');
        this._header.add_child(this._miniVisualizer);
        this._header.add_child(this._clockLabel);
        this._headerSettingsButton = this._makeSettingsButton(); 
        this._header.add_child(this._headerSettingsButton);

        this._detailLabel = new St.Label({
            text: 'Your activities will appear here.',
            style_class: 'dynamic-island-details',
            x_expand: true,
        });

        this._content.add_child(this._header);
        this._content.add_child(this._detailLabel);

        this._mediaTitle = new St.Label({
            text: '',
            style_class: 'dynamic-island-media-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._mediaPlayer = new St.Label({
            text: '',
            style_class: 'dynamic-island-media-player',
            x_expand: true,
        });
        this._mediaArtist = new St.Label({
            text: '',
            style_class: 'dynamic-island-details',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._mediaControls = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-media-controls',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._seekBackButton = this._makeMediaButton('seekBack', 'Seek back 10 seconds', () => this._mpris?.seekBy(-10 * 1000000));
        this._previousButton = this._makeMediaButton('previous', 'Previous track', () => this._mpris?.previous());
        this._playButton = this._makeMediaButton('play', 'Play or pause', () => this._mpris?.playPause());
        this._nextButton = this._makeMediaButton('next', 'Next track', () => this._mpris?.next());
        this._seekForwardButton = this._makeMediaButton('seekForward', 'Seek forward 10 seconds', () => this._mpris?.seekBy(10 * 1000000));
        this._mediaControls.add_child(this._seekBackButton);
        this._mediaControls.add_child(this._previousButton);
        this._mediaControls.add_child(this._playButton);
        this._mediaControls.add_child(this._nextButton);
        this._mediaControls.add_child(this._seekForwardButton);
        // Large cover shown beside track metadata in expanded layouts.
        this._trackRow = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-track',
            x_expand: true,
        });
        this._cover = new AlbumArtView({
            iconSize: 56,
            styleClass: 'dynamic-island-cover',
        });
        this._trackText = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._trackText.add_child(this._mediaTitle);
        this._trackText.add_child(this._mediaPlayer);
        this._trackText.add_child(this._mediaArtist);
        this._trackVisualizer = this._makeVisualizer('dynamic-island-track-visualizer');
        this._trackText.add_child(this._trackVisualizer);
        this._trackRow.add_child(this._cover);
        this._trackRow.add_child(this._trackText);
        this._content.add_child(this._trackRow);
        this._notificationLabel = new St.Label({
            text: '',
            style_class: 'dynamic-island-details',
            x_expand: true,
        });
        this._content.add_child(this._notificationLabel);
        this._systemLabel = new St.Label({
            text: '',
            style_class: 'dynamic-island-details',
            x_expand: true,
        });
        this._content.add_child(this._systemLabel);
        this._content.add_child(this._mediaControls);

        // Right column of the expanded notch: date, then one card per active feature.
        this._sideBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'dynamic-island-side',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._dateBox = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-date',
            x_align: Clutter.ActorAlign.END,
        });
        this._sideClock = new St.Label({
            style_class: 'dynamic-island-clock',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._weekdayLabel = new St.Label({
            style_class: 'dynamic-island-weekday',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._dayLabel = new St.Label({
            style_class: 'dynamic-island-day',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._dateBox.add_child(this._sideClock);
        this._dateBox.add_child(this._weekdayLabel);
        this._dateBox.add_child(this._dayLabel);
        this._sideSettingsButton = this._makeSettingsButton();
        this._dateBox.add_child(this._sideSettingsButton);
        this._sideBox.add_child(this._dateBox);
        this._timerToggleButton = new St.Button({
            style_class: 'dynamic-island-timer-toggle',
            can_focus: true,
            accessible_name: 'Toggle countdown timer',
            child: new St.Icon({
                gicon: glyphIcon('timer'),
                icon_size: 16,
            }),
        });
        this._timerToggleButton.connect('clicked', () => {
            this._timerExpanded = !this._timerExpanded;
            this._updateAppearance();
        });
        this._sideBox.add_child(this._timerToggleButton);

        this._timerBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'dynamic-island-timer',
        });
        this._timerTitle = new St.Label({ text: 'TIMER', style_class: 'dynamic-island-card-title' });
        this._timerDisplay = new St.Label({ text: '05:00', style_class: 'dynamic-island-timer-display' });
        this._timerPresets = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-timer-row',
        });
        this._timerPresetButtons = [];
        for (const [label, seconds] of [['1m', 60], ['5m', 300], ['10m', 600], ['15m', 900]]) {
            const button = this._makeTimerButton(label, () => {
                this._timer.setDuration(seconds);
                this._updateTimer();
            });
            this._timerPresetButtons.push(button);
            this._timerPresets.add_child(button);
        }
        this._timerActions = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-timer-row',
        });
        this._timerStartButton = this._makeTimerButton('Start', () => {
            if (this._timer.running)
                this._timer.pause();
            else
                this._timer.start();
            this._updateTimer();
        });
        this._timerResetButton = this._makeTimerButton('Reset', () => {
            this._timer.reset();
            this._updateTimer();
        });
        this._timerActions.add_child(this._timerStartButton);
        this._timerActions.add_child(this._timerResetButton);
        this._timerBox.add_child(this._timerTitle);
        this._timerBox.add_child(this._timerDisplay);
        this._timerBox.add_child(this._timerPresets);
        this._timerBox.add_child(this._timerActions);
        this._timerBox.add_style_class_name('dynamic-island-timer-column');

        this._notificationCard = this._makeCard();
        this._systemCard = this._makeCard();

        this._body = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-body',
            x_expand: true,
            y_expand: true,
        });
        this._body.add_child(this._content);
        this._body.add_child(this._sideBox);
        this._body.add_child(this._timerBox);

        this._background = new St.DrawingArea({ x_expand: true, y_expand: true });
        this._background.connect('repaint', area => this._paintNotch(area));

        const stack = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_expand: true,
        });
        stack.add_child(this._background);
        stack.add_child(this._body);
        this._button.add_child(stack);

        this._button.connect('button-press-event', (_actor, event) => {
            if (event.get_button() !== 1)
                return Clutter.EVENT_PROPAGATE;

            // While expanded, let child controls receive the complete
            // press/release sequence. Do not depend on event.get_source():
            // on some Clutter event paths it may identify the island actor
            // rather than the originating media button.
            if (this._expanded)
                return Clutter.EVENT_PROPAGATE;

            this._toggleExpanded();
            return Clutter.EVENT_STOP;
        });
        this._button.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape && this._expanded) {
                this._setExpanded(false);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._button.connect('enter-event', () => {
            if (this._settings.get_boolean('expand-on-hover'))
                this._setExpanded(true);
            return Clutter.EVENT_PROPAGATE;
        });
        this._button.connect('leave-event', (_actor, event) => {
            if (!this._settings.get_boolean('expand-on-hover'))
                return Clutter.EVENT_PROPAGATE;

            // Moving from the island onto one of its child controls is still
            // inside the interactive surface. Only collapse when leaving the
            // entire actor hierarchy.
            for (let related = event.get_related(); related;
                related = related.get_parent()) {
                if (related === this._button)
                    return Clutter.EVENT_PROPAGATE;
            }

            this._setExpanded(false);
            return Clutter.EVENT_PROPAGATE;
        });

        Main.layoutManager.addChrome(this._button, {
            affectsStruts: false,
            trackFullscreen: false,
        });

        this._connectSignal(Main.messageTray, 'source-added', (_tray, source) => this._watchNotificationSource(source));
        this._connectSignal(Main.layoutManager, 'monitors-changed',
            () => this._updatePosition());
        this._connectSignal(this._settings, 'changed::layout',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::animations',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::always-show',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::font-size',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::size',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::theme',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::custom-color',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::media-enabled',
            () => this._updateMedia());
        this._connectSignal(this._settings, 'changed::audio-visualizer-enabled',
            () => this._updateMedia());
        for (const key of ['audio-visualizer-color-mode', 'audio-visualizer-custom-color',
            'audio-visualizer-model', 'audio-visualizer-bars',
            'audio-visualizer-sensitivity', 'audio-visualizer-framerate',
            'audio-visualizer-smoothing', 'audio-visualizer-height', 'audio-visualizer-mini-width']) {
            this._connectSignal(this._settings, `changed::${key}`,
                () => this._updateVisualizerSettings());
        }
        this._connectSignal(this._settings, 'changed::hide-placeholder-text',
            () => this._updateMedia());
        this._connectSignal(this._settings, 'changed::notifications-enabled',
            () => this._updateNotification());
        this._connectSignal(this._settings, 'changed::system-status-enabled',
            () => this._updateSystemStatus());
        this._connectSignal(this._settings, 'changed::show-clock',
            () => this._updateClock());
        this._connectSignal(this._settings, 'changed::use-24h',
            () => this._updateClock());
        this._connectSignal(this._settings, 'changed::clock-show-seconds',
            () => this._updateClock());
        this._connectSignal(this._settings, 'changed::timer-enabled',
            () => this._updateAppearance());

        this._mpris = new MprisController(state => {
            this._mediaState = state;
            this._updateMedia();
        });
        this._mpris.start();
        this._systemMonitor = new SystemStatusMonitor(state => {
            this._systemState = state;
            this._updateSystemStatus();
        });
        this._systemMonitor.start();

        this._updateAppearance();
        this._updateClock();
        this._updateMedia();
        this._updateNotification();
        this._updateSystemStatus();
        this._mediaProgressSource = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (this._destroyed)
                return GLib.SOURCE_REMOVE;
            this._updateMedia();
            return GLib.SOURCE_CONTINUE;
        });
        this._clockSource = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (this._destroyed)
                return GLib.SOURCE_REMOVE;
            this._updateClock();
            this._timer.tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _watchNotificationSource(source) {
        if (this._notificationSignals.some(item => item.source === source))
            return;
        const id = source.connect('notification-added', (_source, notification) => {
            this._notificationState = {
                title: String(notification.title ?? source.title ?? 'Notification'),
                body: String(notification.bannerBodyText ?? notification.body ?? ''),
            };
            this._updateNotification();
        });
        this._notificationSignals.push({ source, id });
    }

    _makeSettingsButton() {
        const button = new St.Button({
            style_class: 'dynamic-island-settings-button',
            can_focus: true,
            accessible_name: 'Open Dynamic Island preferences',
            child: new St.Icon({
                icon_name: 'preferences-system-symbolic',
                icon_size: 16,
            }),
        });
        button.connect('clicked', () => this._openPreferences?.());
        return button;
    }

    _updateVisualizerColor() {
        const mode = this._settings.get_string('audio-visualizer-color-mode');
        if (mode === 'custom') {
            const hex = this._settings.get_string('audio-visualizer-custom-color');
            this._visualizerColor = this._hexToRgb(hex, [0.48, 0.88, 0.72]);
        } else if (mode === 'application') {
            const identity = String(this._mediaState?.identity ?? '').toLowerCase();
            const appColors = [
                [/spotube|spotify/, [0.12, 0.78, 0.36]],
                [/firefox/, [1.0, 0.38, 0.12]],
                [/chrome|chromium|google/, [0.26, 0.65, 0.38]],
                [/vlc/, [1.0, 0.48, 0.08]],
                [/mpv/, [0.30, 0.62, 0.95]],
                [/rhythmbox/, [0.92, 0.48, 0.18]],
                [/brave/, [0.95, 0.34, 0.18]],
                [/youtube/, [1.0, 0.12, 0.12]],
            ];
            this._visualizerColor = appColors.find(([pattern]) => pattern.test(identity))?.[1]
                ?? [0.48, 0.68, 0.96];
        } else {
            const energy = (this._visualizerBars ?? []).reduce((sum, value) => sum + value, 0)
                / Math.max(1, this._visualizerBars?.length ?? 0);
            const hue = (0.32 + energy * 0.55) % 1;
            this._visualizerColor = this._hsvToRgb(hue, 0.72, 0.95);
        }
    }

    _hexToRgb(hex, fallback) {
        if (!/^#[0-9a-fA-F]{6}$/.test(hex))
            return fallback;
        return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
    }

    _hsvToRgb(h, s, v) {
        const index = Math.floor(h * 6);
        const fraction = h * 6 - index;
        const p = v * (1 - s);
        const q = v * (1 - fraction * s);
        const t = v * (1 - (1 - fraction) * s);
        switch (index % 6) {
        case 0: return [v, t, p];
        case 1: return [q, v, p];
        case 2: return [p, v, t];
        case 3: return [p, q, v];
        case 4: return [t, p, v];
        default: return [v, p, q];
        }
    }

    _updateVisualizerSettings() {
        this._updateVisualizerColor();
        const height = this._settings.get_int('audio-visualizer-height');
        const miniWidth = this._settings.get_int('audio-visualizer-mini-width');
        this._visualizerBars = Array(this._settings.get_int('audio-visualizer-bars')).fill(0);
        this._miniVisualizer?.set_size(miniWidth, height);
        this._trackVisualizer?.set_size(72, height);
        this._visualizer?.updateSettings();
        this._miniVisualizer?.queue_repaint();
        this._trackVisualizer?.queue_repaint();
    }

    _makeVisualizer(styleClass) {
        const area = new St.DrawingArea({
            style_class: styleClass,
            reactive: false,
        });
        const width = styleClass === 'dynamic-island-mini-visualizer'
            ? this._settings.get_int('audio-visualizer-mini-width') : 72;
        area.set_size(width, this._settings.get_int('audio-visualizer-height'));
        area.connect('repaint', actor => this._paintVisualizer(actor));
        return area;
    }

    _paintVisualizer(area) {
        const [width, height] = area.get_surface_size();
        if (width <= 0 || height <= 0)
            return;
        const cr = area.get_context();
        const bars = this._visualizerBars ?? [];
        const count = bars.length;
        const model = this._settings.get_string('audio-visualizer-model');
        const [red, green, blue] = this._visualizerColor ?? [0.48, 0.88, 0.72];
        cr.setSourceRGBA(red, green, blue, 0.95);
        if (model === 'wave') {
            // CAVA provides spectrum magnitudes, not raw time-domain samples.
            // Draw them as a centered, mirrored wave so quiet values remain
            // visible instead of pinning the line to the bottom edge.
            const centerY = height / 2;
            const amplitude = height * 0.44;
            const points = Math.max(1, count);
            cr.setLineWidth(1.8);
            cr.setLineJoin(1);
            cr.setLineCap(1);

            cr.moveTo(0, centerY);
            for (let i = 0; i < points; i++) {
                const x = points > 1 ? i * width / (points - 1) : width / 2;
                const value = Math.max(0, Math.min(1, bars[i] ?? 0));
                cr.lineTo(x, centerY - value * amplitude);
            }
            for (let i = points - 1; i >= 0; i--) {
                const x = points > 1 ? i * width / (points - 1) : width / 2;
                const value = Math.max(0, Math.min(1, bars[i] ?? 0));
                cr.lineTo(x, centerY + value * amplitude);
            }
            cr.closePath();
            cr.setSourceRGBA(red, green, blue, 0.28);
            cr.fillPreserve();
            cr.setSourceRGBA(red, green, blue, 0.95);
            cr.stroke();
        } else {
            const gap = Math.min(model === 'spectrum' ? 1 : 2, width / Math.max(1, count * 2));
            const barWidth = Math.max(0.5, (width - gap * (count - 1)) / count);
            for (let i = 0; i < count; i++) {
                const value = Math.max(0, Math.min(1, bars[i] ?? 0));
                const barHeight = Math.max(2, value * height);
                const x = i * (barWidth + gap);
                const y = model === 'mirrored' ? (height - barHeight) / 2 : height - barHeight;
                cr.rectangle(x, y, barWidth, model === 'mirrored' ? barHeight : barHeight);
            }
            cr.fill();
        }
        cr.$dispose();
    }

    _makeCard() {
        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'dynamic-island-card',
        });
        const title = new St.Label({ style_class: 'dynamic-island-card-title' });
        const body = new St.Label({ style_class: 'dynamic-island-card-body' });
        box.add_child(title);
        box.add_child(body);
        this._sideBox.add_child(box);
        return { box, title, body };
    }

    _setCard(card, visible, title, body) {
        card.box.visible = visible;
        card.title.text = title;
        card.body.text = body;
        card.body.visible = Boolean(body);
    }

    _isWideLayout() {
        // Both layouts use the same two-column content when expanded.
        // Only the outer silhouette differs: Pill stays a capsule, Notch
        // keeps its screen-edge shape.
        return this._expanded;
    }

    _updateNotification() {
        if (!this._notificationLabel)
            return;
        const enabled = this._settings.get_boolean('notifications-enabled');
        const notification = this._notificationState;
        const wide = this._isWideLayout();
        const show = enabled && Boolean(notification) && this._expanded;
        this._notificationLabel.visible = show && !wide;
        // Notification bodies can span lines; a card keeps each field to one.
        this._setCard(this._notificationCard, show && wide,
            notification?.title.replace(/\s+/g, ' ') ?? '',
            notification?.body.replace(/\s+/g, ' ') ?? '');
        this._notificationLabel.text = notification
            ? `${notification.title}${notification.body ? ': ' + notification.body : ''}`
            : '';
    }

    _updateSystemStatus() {
        if (!this._systemLabel)
            return;
        const enabled = this._settings.get_boolean('system-status-enabled');
        const state = this._systemState;
        const parts = [];
        if (state?.battery) {
            const battery = state.battery;
            const suffix = battery.state === 1 ? ' charging'
                : battery.state === 4 ? ' full' : '';
            parts.push(`Battery ${battery.percentage}%${suffix}`);
        }
        if (state?.network)
            parts.push(state.network);
        this._systemLabel.text = parts.join(' · ');
        const wide = this._isWideLayout();
        const show = enabled && this._expanded && parts.length > 0;
        this._systemLabel.visible = show && !wide;
        this._setCard(this._systemCard, show && wide, parts[0] ?? '', parts.slice(1).join(' · '));
    }

    _makeTimerButton(label, callback) {
        const button = new St.Button({
            style_class: 'dynamic-island-timer-button',
            can_focus: true,
            child: new St.Label({ text: label }),
        });
        button.connect('clicked', callback);
        return button;
    }

    _updateTimer() {
        if (!this._timerBox)
            return;

        const enabled = this._settings.get_boolean('timer-enabled');
        if (!enabled)
            this._timerExpanded = false;
        this._timerToggleButton.visible = enabled && this._expanded;
        this._timerBox.visible = enabled && this._expanded && this._timerExpanded;
        const remaining = this._timer.getRemaining();
        const minutes = Math.floor(remaining / 60);
        const seconds = remaining % 60;
        this._timerDisplay.text = String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
        this._timerStartButton.child.text = this._timer.running ? 'Pause' : 'Start';
        this._timerResetButton.reactive = true;
        this._timerResetButton.opacity = 255;
        this._updateVisibility();
    }

    // With "Always active" off, the island exists only while music is playing
    // or the countdown is running. It never disappears while expanded, so
    // pausing from the island does not pull it away from under the pointer.
    _updateVisibility() {
        const playing = this._settings.get_boolean('media-enabled')
            && this._mediaState?.status === 'Playing';
        const counting = this._settings.get_boolean('timer-enabled')
            && Boolean(this._timer?.running);
        this._button.visible = this._settings.get_boolean('always-show')
            || this._expanded || playing || counting;
    }

    _makeMediaButton(glyph, accessibleName, callback) {
        const button = new St.Button({
            style_class: 'dynamic-island-media-button',
            can_focus: true,
            accessible_name: accessibleName,
            child: new St.Icon({
                gicon: glyphIcon(glyph),
                icon_size: glyph === 'play' ? 28 : 22,
            }),
        });
        button.connect('clicked', callback);
        return button;
    }

    _getMediaArtwork(state) {
        // MPRIS artUrl is the album cover for tracks. For ordinary web media,
        // prefer the source site's favicon so video thumbnails do not masquerade
        // as album artwork.
        const hasTrackMetadata = Boolean(state.artist || state.album);
        if (hasTrackMetadata && state.artUrl)
            return state.artUrl;

        if (state.sourceUrl) {
            try {
                const uri = GLib.Uri.parse(state.sourceUrl, GLib.UriFlags.NONE);
                const scheme = uri.get_scheme();
                const host = uri.get_host();
                if ((scheme === 'https' || scheme === 'http') && host)
                    return `${scheme}://${host}/favicon.ico`;
            } catch (e) {
                console.warn(`Dynamic Island: cannot parse media source URL: ${e.message}`);
            }
        }

        return state.artUrl || '';
    }

    _updateMedia() {
        if (!this._mediaTitle)
            return;
        const state = this._mediaState;
        const available = Boolean(state);
        const enabled = this._settings.get_boolean('media-enabled');
        const showMedia = available && enabled;
        const visualizerEnabled = this._settings.get_boolean('audio-visualizer-enabled');
        const visualizerActive = showMedia && visualizerEnabled && state.status === 'Playing';
        this._visualizer?.setActive(visualizerActive);
        this._miniVisualizer.visible = visualizerActive && !this._expanded;
        this._trackVisualizer.visible = visualizerActive && this._expanded && this._isWideLayout();
        // Compact mode has room for one line only, so the track title
        // replaces the header text and the other rows stay hidden.
        // A running countdown takes the compact view unless music is playing.
        const compactTimer = !this._expanded && this._timer?.running
            && this._settings.get_boolean('timer-enabled')
            && !(showMedia && state.status === 'Playing');
        this._miniCover.visible = showMedia && !this._expanded && !compactTimer;
        this._mediaTitle.visible = showMedia && this._expanded;
        this._mediaArtist.visible = showMedia && this._expanded;
        this._mediaControls.visible = showMedia && this._expanded;
        const showPlaceholder = !showMedia && !this._settings.get_boolean('hide-placeholder-text');
        if (compactTimer) {
            const left = this._timer.getRemaining();
            this._primaryLabel.text = `Timer ${String(Math.floor(left / 60)).padStart(2, '0')}:`
                + String(left % 60).padStart(2, '0');
        } else {
            this._primaryLabel.text = showMedia && !this._expanded ? state.title : 'Dynamic Island';
        }
        this._primaryLabel.visible = compactTimer || showMedia || showPlaceholder;
        const hasNotification = this._settings.get_boolean('notifications-enabled')
            && Boolean(this._notificationState);
        const wide = this._isWideLayout();
        this._detailLabel.visible = this._expanded && !wide && !showMedia && !hasNotification;
        this._trackRow.visible = showMedia && this._expanded;
        this._cover.visible = showMedia && wide;
        this._mediaPlayer.visible = showMedia && this._expanded && !wide;
        this._updateColumns(wide, showMedia);
        this._updateVisibility();
        if (!showMedia) {
            this._mediaTitle.text = '';
            this._mediaPlayer.text = '';
            this._mediaArtist.text = '';
            this._miniCover.setArt('');
            this._cover.setArt('');
            this._coverUrl = null;
            return;
        }
        this._mediaTitle.text = state.title;
        this._updateVisualizerColor();
        const artworkUrl = this._getMediaArtwork(state);
        if (this._coverUrl !== artworkUrl) {
            this._coverUrl = artworkUrl;
            this._cover.setArt(artworkUrl);
            this._miniCover.setArt(artworkUrl);
        }
        this._mediaPlayer.text = state.identity;
        const elapsed = Math.max(0, Math.floor(state.position / 1000000));
        const duration = Math.max(0, Math.floor(state.length / 1000000));
        const format = seconds => {
            const m = Math.floor(seconds / 60);
            const s = seconds % 60;
            return `${m}:${String(s).padStart(2, '0')}`;
        };
        const progress = duration > 0
            ? ` · ${format(elapsed)} / ${format(duration)}`
            : '';
        this._mediaArtist.text = `${state.artist}${progress}`;
        // Swap the image only when the status changes, not on every tick.
        const glyph = state.status === 'Playing' ? 'pause' : 'play';
        if (this._playGlyph !== glyph) {
            this._playGlyph = glyph;
            this._playButton.child.gicon = glyphIcon(glyph);
        }
        this._previousButton.visible = state.canGoPrevious;
        this._nextButton.visible = state.canGoNext;
        // Keep the transport control visible; some MPRIS proxies briefly report
        // stale capability flags while playback state is changing.
        this._playButton.visible = true;
        this._seekBackButton.visible = state.canSeek;
        this._seekForwardButton.visible = state.canSeek;
    }

    // Wide layouts place media on the left and date/status cards on the right.
    _updateColumns(wide, showMedia) {
        this._content.visible = !wide || showMedia;
        this._sideBox.visible = wide;
        this._sideBox.x_expand = wide && !showMedia;
        if (this._twoColumns !== (wide && showMedia)) {
            this._twoColumns = wide && showMedia;
            this._updatePosition();
        }
    }

    _toggleExpanded() {
        this._setExpanded(!this._expanded);
    }

    _setExpanded(expanded) {
        if (this._expanded === expanded)
            return;

        this._expanded = expanded;
        if (!expanded)
            this._timerExpanded = false;
        this._updateAppearance();
    }

    _updateAppearance() {
        if (!this._button)
            return;

        const layout = this._settings.get_string('layout');
        const animated = this._settings.get_boolean('animations');
        const theme = this._settings.get_string('theme');
        const customColor = this._settings.get_string('custom-color');

        this._button.remove_style_class_name('dynamic-island-pill');
        this._button.remove_style_class_name('dynamic-island-notch');
        this._button.remove_style_class_name('dynamic-island-expanded');
        this._button.remove_style_class_name('dynamic-island-no-animation');
        this._button.remove_style_class_name('dynamic-island-theme-black');
        this._button.remove_style_class_name('dynamic-island-theme-liquid-glass');
        this._button.remove_style_class_name('bms-popup-blur-target');
        this._button.set_style(null);

        this._button.add_style_class_name(
            layout === 'notch' ? 'dynamic-island-notch' : 'dynamic-island-pill'
        );

        if (this._expanded)
            this._button.add_style_class_name('dynamic-island-expanded');
        if (!animated)
            this._button.add_style_class_name('dynamic-island-no-animation');

        const isNotch = layout === 'notch';
        const wide = this._isWideLayout();
        this._background.visible = isNotch;
        this._header.visible = !wide;
        this._headerSettingsButton.visible = this._expanded && !wide;
        this._sideSettingsButton.visible = this._expanded && wide;
        this._mediaControls.x_align = wide ? Clutter.ActorAlign.START : Clutter.ActorAlign.CENTER;
        if (wide)
            this._body.add_style_class_name('dynamic-island-body-wide');
        else
            this._body.remove_style_class_name('dynamic-island-body-wide');

        if (isNotch) {
            // The Cairo layer paints the color; no rectangular CSS background or blur.
            const hex = /^#[0-9a-fA-F]{6}$/.test(customColor) ? customColor : '#202020';
            this._notchColor = theme === 'custom'
                ? [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).concat(1)
                : theme === 'liquid-glass'
                    ? [28 / 255, 28 / 255, 32 / 255, 0.38]
                    : [0, 0, 0, 1];
            this._background.queue_repaint();
        } else if (theme === 'custom') {
            const safeColor = /^#[0-9a-fA-F]{6}$/.test(customColor)
                ? customColor
                : '#202020';
            this._button.set_style(`background-color: ${safeColor};`);
        } else if (theme === 'liquid-glass') {
            this._button.add_style_class_name('dynamic-island-theme-liquid-glass');
            this._button.add_style_class_name('bms-popup-blur-target');
        } else {
            this._button.add_style_class_name('dynamic-island-theme-black');
        }

        this._applySize(this._settings.get_int('size') / 100);
        this._updateMedia();
        this._updateNotification();
        this._updateSystemStatus();
        this._updateTimer();
        this._detailLabel.text = this._expanded
            ? (layout === 'notch'
                ? 'Notch layout · Expanded view'
                : 'Pill layout · Expanded view')
            : '';

        this._updatePosition();
    }

    // Size fonts and icons for real. Scaling the actor with set_scale() stretches
    // already-rendered text and makes it blurry.
    _applySize(scale) {
        const px = value => Math.round(value * scale);
        const fontScale = this._settings.get_int('font-size') / 100;
        const fonts = [
            [this._primaryLabel, 13], [this._clockLabel, 12], [this._sideClock, 12],
            [this._detailLabel, 12], [this._mediaTitle, 13], [this._mediaPlayer, 11],
            [this._mediaArtist, 12], [this._notificationLabel, 12], [this._systemLabel, 12],
            [this._timerDisplay, 22], [this._timerTitle, 11],
            [this._weekdayLabel, 13], [this._dayLabel, 24],
        ];
        for (const card of [this._notificationCard, this._systemCard])
            fonts.push([card.title, 13], [card.body, 12]);
        for (const [label, size] of fonts)
            label.set_style(`font-size: ${px(size * fontScale)}px;`);

        for (const button of [this._seekBackButton, this._previousButton,
            this._nextButton, this._seekForwardButton])
            button.child.icon_size = px(22);
        this._playButton.child.icon_size = px(28);
        this._cover.set_size(px(56), px(56));
        this._miniCover.set_size(px(28), px(28));
        // Everything that used to be a fixed CSS pixel value (button size,
        // spacing, padding) is scaled here too. Otherwise, below 100% size
        // the fonts shrink but these stay the same, the left column no longer
        // fits, and the date column is pushed out past the island's edge.
        for (const button of [this._seekBackButton, this._previousButton,
            this._playButton, this._nextButton, this._seekForwardButton]) {
            button.set_style(`min-width: ${px(34)}px; min-height: ${px(34)}px; `
                + `border-radius: ${px(17)}px;`);
        }
        this._mediaControls.set_style(`spacing: ${px(12)}px;`);
        this._trackRow.set_style(`spacing: ${px(12)}px;`);

        const isNotch = this._settings.get_string('layout') === 'notch';
        if (this._isWideLayout()) {
            const [padY, padX] = isNotch ? [14, 36] : [10, 22];
            this._body.set_style(`padding: ${px(padY)}px ${px(padX)}px; spacing: ${px(24)}px;`);
        } else {
            this._body.set_style(null);
        }

        // Larger text needs a wider right column. The date row is right
        // aligned to the same edge as the cards below it.
        this._sideBox.set_style(`width: ${px(SIDE_WIDTH * Math.max(1, fontScale))}px; `
            + `spacing: ${px(8)}px;`);
        this._timerBox.set_style(`spacing: ${px(8)}px;`);
        this._dateBox.set_style(`spacing: ${px(8)}px;`);
    }

    _updatePosition() {
        if (!this._button)
            return;

        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;

        const layout = this._settings.get_string('layout');
        const scale = this._settings.get_int('size') / 100;
        const isNotch = layout === 'notch';
        // Two-column layouts need room for media and the information column.
        const fontScale = this._settings.get_int('font-size') / 100;
        const extraWidth = this._twoColumns ? SIDE_WIDTH * Math.max(0, fontScale - 1) : 0;
        const bodyPadX = isNotch ? 36 : 22;
        // Width the two columns really need (padding + left + gap + right).
        const neededWidth = 2 * bodyPadX + LEFT_MIN_WIDTH + COLUMN_GAP
            + SIDE_WIDTH * Math.max(1, fontScale);
        const expandedWidth = this._twoColumns
            ? Math.max(560 + extraWidth, neededWidth)
            : 360;
        // Measure the timer column's natural width (not a hard-coded width).
        // Its preset buttons can need more room than the nominal 160px column.
        const [, timerNaturalWidth] = this._timerBox.get_preferred_width(-1);
        const timerColumnWidth = Math.max(TIMER_COLUMN_WIDTH, Math.ceil(timerNaturalWidth));
        const timerExtraWidth = this._expanded && this._timerExpanded
            && this._settings.get_boolean('timer-enabled')
            ? timerColumnWidth + COLUMN_GAP : 0;
        const width = this._expanded ? expandedWidth + timerExtraWidth : (isNotch ? 300 : 220);
        const height = isNotch ? 42 : 44;
        const scaledWidth = Math.round(width * scale);
        const scaledHeight = Math.round(height * scale);
        const x = monitor.x + Math.max(0, Math.round((monitor.width - scaledWidth) / 2));
        // Notch sticks to the screen edge; Pill is centered inside the top panel.
        const pillOffset = Math.max(0, Math.round((Main.panel.height - height * scale) / 2));
        const y = monitor.y + (layout === 'notch' ? 0 : pillOffset);

        const align = this._expanded ? Clutter.ActorAlign.FILL : Clutter.ActorAlign.CENTER;
        this._body.x_align = align;
        this._body.y_align = align;
        this._content.y_align = align;

        // Measure the body itself at the width it will actually receive.
        // Measuring the outer BinLayout actor can return its current allocated
        // height, which is still the compact height during an expand transition.
        // Include the expanded Pill's vertical CSS padding separately.
        const buttonHorizontalPadding = isNotch ? 0 : 32;
        const buttonVerticalPadding = isNotch ? 0 : 20;
        const bodyWidth = Math.max(1, scaledWidth - buttonHorizontalPadding);
        const expandedBodyHeight = this._body.get_preferred_height(bodyWidth)[1];
        const targetHeight = this._expanded
            ? Math.ceil(expandedBodyHeight + buttonVerticalPadding)
            : scaledHeight;
        const canAnimate = this._hasPositioned
            && this._settings.get_boolean('animations');

        if (canAnimate) {
            // Ease the actual actor geometry with a soft cubic curve. Clutter
            // automatically replaces an in-flight transition when the pointer
            // reverses direction, keeping expand/collapse responsive.
            this._button.ease({
                x,
                y,
                width: scaledWidth,
                height: targetHeight,
                duration: 320,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        } else {
            this._button.set_size(scaledWidth, targetHeight);
            this._button.set_position(x, y);
        }
        this._hasPositioned = true;
    }

    _paintNotch(area) {
        const [width, height] = area.get_surface_size();
        const cr = area.get_context();
        const scale = this._settings.get_int('size') / 100;
        const [flare, radius] = (this._expanded ? [16, 26] : [10, 16]).map(v => v * scale);
        drawNotch(cr, width, height, flare, radius, this._notchColor ?? [0, 0, 0, 1]);
        cr.$dispose();
    }

    _updateClock() {
        if (!this._clockLabel)
            return;

        const now = GLib.DateTime.new_now_local();
        this._weekdayLabel.text = now.format('%a').toUpperCase();
        this._dayLabel.text = String(now.get_day_of_month());

        const visible = this._settings.get_boolean('show-clock');
        this._clockLabel.visible = visible;
        this._sideClock.visible = visible;
        this._updateTimer();

        if (!visible)
            return;

        const use24h = this._settings.get_boolean('use-24h');
        const showSeconds = this._settings.get_boolean('clock-show-seconds');
        this._clockLabel.text = new Intl.DateTimeFormat(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            second: showSeconds ? '2-digit' : undefined,
            hour12: !use24h,
        }).format(new Date());
        this._sideClock.text = this._clockLabel.text;
    }

    destroy() {
        this._destroyed = true;

        if (this._mediaProgressSource) {
            GLib.Source.remove(this._mediaProgressSource);
            this._mediaProgressSource = 0;
        }

        for (const { source, id } of this._notificationSignals)
            source.disconnect(id);
        this._notificationSignals = [];

        this._visualizer?.destroy();
        this._visualizer = null;
        this._timer?.destroy();
        this._timer = null;
        this._mpris?.destroy();
        this._systemMonitor?.destroy();
        this._systemMonitor = null;
        this._mpris = null;

        if (this._clockSource) {
            GLib.Source.remove(this._clockSource);
            this._clockSource = 0;
        }

        for (const { object, id } of this._signals)
            object.disconnect(id);
        this._signals = [];

        if (this._button) {
            Main.layoutManager.removeChrome(this._button);
            this._button.destroy();
            this._button = null;
        }

        this._content = null;
        this._miniVisualizer = null;
        this._trackVisualizer = null;
        this._visualizerBars = null;
        this._headerSettingsButton = null;
        this._sideSettingsButton = null;
        this._openPreferences = null;
        this._body = null;
        this._background = null;
        this._dateBox = null;
        this._sideBox = null;
        this._sideClock = null;
        this._notificationCard = null;
        this._systemCard = null;
        this._trackRow = null;
        this._trackText = null;
        this._cover = null;
        this._miniCover = null;
        this._coverUrl = null;
        this._twoColumns = false;
        this._weekdayLabel = null;
        this._dayLabel = null;
        this._header = null;
        this._primaryLabel = null;
        this._clockLabel = null;
        this._detailLabel = null;
        this._mediaTitle = null;
        this._mediaPlayer = null;
        this._mediaArtist = null;
        this._notificationLabel = null;
        this._systemLabel = null;
        this._mediaControls = null;
        this._seekBackButton = null;
        this._previousButton = null;
        this._playButton = null;
        this._playGlyph = null;
        this._nextButton = null;
        this._seekForwardButton = null;
    }
}
