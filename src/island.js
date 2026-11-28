import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import { MprisController } from './mpris.js';
import { SystemStatusMonitor } from './system-status.js';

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

export class DynamicIsland {
    constructor(settings) {
        this._settings = settings;
        this._expanded = false;
        this._signals = [];
        this._clockSource = 0;
        this._destroyed = false;
        this._mediaState = null;
        this._notificationState = null;
        this._systemState = null;
        this._notificationSignals = [];
        this._mediaProgressSource = 0;
        this._mediaControlClicked = false;
    }

    _connectSignal(object, signal, callback) {
        const id = object.connect(signal, callback);
        this._signals.push({ object, id });
    }

    enable() {
        this._button = new St.Button({
            style_class: 'dynamic-island',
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

        this._primaryLabel = new St.Label({
            text: 'Dynamic Island',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'dynamic-island-primary',
        });

        this._clockLabel = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'dynamic-island-clock',
        });

        this._header.add_child(this._primaryLabel);
        this._header.add_child(this._clockLabel);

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
        this._seekBackButton = this._makeMediaButton('media-seek-backward-symbolic', 'Seek back 10 seconds', () => this._mpris?.seekBy(-10 * 1000000));
        this._previousButton = this._makeMediaButton('media-skip-backward-symbolic', 'Previous track', () => this._mpris?.previous());
        this._playButton = this._makeMediaButton('media-playback-start-symbolic', 'Play or pause', () => this._mpris?.playPause());
        this._nextButton = this._makeMediaButton('media-skip-forward-symbolic', 'Next track', () => this._mpris?.next());
        this._seekForwardButton = this._makeMediaButton('media-seek-forward-symbolic', 'Seek forward 10 seconds', () => this._mpris?.seekBy(10 * 1000000));
        this._mediaControls.add_child(this._seekBackButton);
        this._mediaControls.add_child(this._previousButton);
        this._mediaControls.add_child(this._playButton);
        this._mediaControls.add_child(this._nextButton);
        this._mediaControls.add_child(this._seekForwardButton);
        this._content.add_child(this._mediaTitle);
        this._content.add_child(this._mediaPlayer);
        this._content.add_child(this._mediaArtist);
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

        // Right column of the expanded notch.
        this._dateBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'dynamic-island-date',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._weekdayLabel = new St.Label({
            style_class: 'dynamic-island-weekday',
            x_align: Clutter.ActorAlign.END,
        });
        this._dayLabel = new St.Label({
            style_class: 'dynamic-island-day',
            x_align: Clutter.ActorAlign.END,
        });
        this._dateBox.add_child(this._weekdayLabel);
        this._dateBox.add_child(this._dayLabel);

        this._body = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'dynamic-island-body',
            x_expand: true,
            y_expand: true,
        });
        this._body.add_child(this._content);
        this._body.add_child(this._dateBox);

        this._background = new St.DrawingArea({ x_expand: true, y_expand: true });
        this._background.connect('repaint', area => this._paintNotch(area));

        const stack = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_expand: true,
        });
        stack.add_child(this._background);
        stack.add_child(this._body);
        this._button.set_child(stack);

        this._button.connect('clicked', () => {
            // Media buttons are nested inside the island actor. Their click also
            // bubbles to this parent St.Button, so don't treat it as an expand toggle.
            if (this._mediaControlClicked)
                return;
            this._toggleExpanded();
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
        this._button.connect('leave-event', () => {
            if (this._settings.get_boolean('expand-on-hover'))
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
        this._connectSignal(this._settings, 'changed::size',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::theme',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::custom-color',
            () => this._updateAppearance());
        this._connectSignal(this._settings, 'changed::media-enabled',
            () => this._updateMedia());
        this._connectSignal(this._settings, 'changed::notifications-enabled',
            () => this._updateNotification());
        this._connectSignal(this._settings, 'changed::system-status-enabled',
            () => this._updateSystemStatus());
        this._connectSignal(this._settings, 'changed::show-clock',
            () => this._updateClock());
        this._connectSignal(this._settings, 'changed::use-24h',
            () => this._updateClock());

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

    _updateNotification() {
        if (!this._notificationLabel)
            return;
        const enabled = this._settings.get_boolean('notifications-enabled');
        const notification = this._notificationState;
        this._notificationLabel.visible = enabled && Boolean(notification) && this._expanded;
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
        this._systemLabel.visible = enabled && this._expanded && parts.length > 0
            && this._settings.get_string('layout') !== 'notch';
    }

    _makeMediaButton(iconName, accessibleName, callback) {
        const button = new St.Button({
            style_class: 'dynamic-island-media-button',
            can_focus: true,
            accessible_name: accessibleName,
            child: new St.Icon({ icon_name: iconName, icon_size: 16 }),
        });
        button.connect('clicked', () => {
            this._mediaControlClicked = true;
            callback();
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._mediaControlClicked = false;
                return GLib.SOURCE_REMOVE;
            });
        });
        return button;
    }

    _updateMedia() {
        if (!this._mediaTitle)
            return;
        const state = this._mediaState;
        const available = Boolean(state);
        const enabled = this._settings.get_boolean('media-enabled');
        const showMedia = available && enabled;
        // Compact mode has room for one line only, so the track title
        // replaces the header text and the other rows stay hidden.
        this._mediaTitle.visible = showMedia && this._expanded;
        this._mediaPlayer.visible = showMedia && this._expanded;
        this._mediaArtist.visible = showMedia && this._expanded;
        this._mediaControls.visible = showMedia && this._expanded;
        this._primaryLabel.text = showMedia && !this._expanded ? state.title : 'Dynamic Island';
        const hasNotification = this._settings.get_boolean('notifications-enabled')
            && Boolean(this._notificationState);
        this._detailLabel.visible = this._expanded && !showMedia && !hasNotification;
        if (!showMedia) {
            this._mediaTitle.text = '';
            this._mediaPlayer.text = '';
            this._mediaArtist.text = '';
            return;
        }
        this._mediaTitle.text = state.title;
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
        this._playButton.set_child(new St.Icon({
            icon_name: state.status === 'Playing'
                ? 'media-playback-pause-symbolic'
                : 'media-playback-start-symbolic',
            icon_size: 16,
        }));
        this._previousButton.visible = state.canGoPrevious;
        this._nextButton.visible = state.canGoNext;
        this._playButton.visible = state.canPlay || state.canPause;
        this._seekBackButton.visible = state.canSeek;
        this._seekForwardButton.visible = state.canSeek;
    }

    _toggleExpanded() {
        this._setExpanded(!this._expanded);
    }

    _setExpanded(expanded) {
        if (this._expanded === expanded)
            return;

        this._expanded = expanded;
        this._updateAppearance();
    }

    _updateAppearance() {
        if (!this._button)
            return;

        const layout = this._settings.get_string('layout');
        const animated = this._settings.get_boolean('animations');
        const alwaysShow = this._settings.get_boolean('always-show');
        const theme = this._settings.get_string('theme');
        const customColor = this._settings.get_string('custom-color');

        this._button.visible = alwaysShow;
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
        const wide = isNotch && this._expanded;
        this._background.visible = isNotch;
        this._header.visible = !wide;
        this._dateBox.visible = wide;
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

        this._updateMedia();
        this._updateNotification();
        this._updateSystemStatus();
        this._detailLabel.text = this._expanded
            ? (layout === 'notch'
                ? 'Notch layout · Expanded view'
                : 'Pill layout · Expanded view')
            : '';

        this._updatePosition();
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
        const width = this._expanded ? (isNotch ? 560 : 360) : (isNotch ? 300 : 220);
        const height = isNotch ? (this._expanded ? 160 : 42) : 44;
        const x = monitor.x + Math.max(0, Math.round((monitor.width - width * scale) / 2));
        // Notch sticks to the screen edge; Pill is centered inside the top panel.
        const pillOffset = Math.max(0, Math.round((Main.panel.height - height * scale) / 2));
        const y = monitor.y + (layout === 'notch' ? 0 : pillOffset);

        const align = this._expanded ? Clutter.ActorAlign.FILL : Clutter.ActorAlign.CENTER;
        this._body.x_align = align;
        this._body.y_align = align;
        this._content.y_align = align;

        // -1 lets the expanded pill grow to fit its content.
        this._button.set_size(width, this._expanded && !isNotch ? -1 : height);
        this._button.set_scale(scale, scale);
        this._button.set_position(x, y);
    }

    _paintNotch(area) {
        const [width, height] = area.get_surface_size();
        const cr = area.get_context();
        const [flare, radius] = this._expanded ? [16, 26] : [10, 16];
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

        if (!visible)
            return;

        const use24h = this._settings.get_boolean('use-24h');
        this._clockLabel.text = new Intl.DateTimeFormat(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            hour12: !use24h,
        }).format(new Date());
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
        this._body = null;
        this._background = null;
        this._dateBox = null;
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
        this._nextButton = null;
        this._seekForwardButton = null;
    }
}
