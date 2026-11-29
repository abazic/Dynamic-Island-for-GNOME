import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class DynamicIslandPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });

        const layoutGroup = new Adw.PreferencesGroup({
            title: 'Layout',
            description: 'Choose how Dynamic Island sits at the top of your desktop.',
        });

        const layoutRow = new Adw.ComboRow({
            title: 'Island style',
            subtitle: 'Switch between a floating capsule and a top-attached notch.',
            model: Gtk.StringList.new(['Pill', 'Notch']),
        });

        layoutRow.selected = settings.get_string('layout') === 'notch' ? 1 : 0;
        layoutRow.connect('notify::selected', () => {
            settings.set_string('layout', layoutRow.selected === 1 ? 'notch' : 'pill');
        });
        settings.connect('changed::layout', () => {
            layoutRow.selected = settings.get_string('layout') === 'notch' ? 1 : 0;
        });

        layoutGroup.add(layoutRow);
        page.add(layoutGroup);

        const appearanceGroup = new Adw.PreferencesGroup({
            title: 'Appearance',
            description: 'Adjust the overall size of the Pill or Notch.',
        });

        const sizeAdjustment = new Gtk.Adjustment({
            lower: 70,
            upper: 150,
            step_increment: 5,
            page_increment: 10,
            value: settings.get_int('size'),
        });

        const sizeRow = new Adw.SpinRow({
            title: 'Island size',
            subtitle: 'Percentage of the default size (70%–150%).',
            adjustment: sizeAdjustment,
            digits: 0,
        });
        settings.bind('size', sizeRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(sizeRow);

        const fontRow = new Adw.SpinRow({
            title: 'Font size',
            subtitle: 'Text size relative to the island size (80%–150%).',
            adjustment: new Gtk.Adjustment({
                lower: 80,
                upper: 150,
                step_increment: 5,
                page_increment: 10,
                value: settings.get_int('font-size'),
            }),
            digits: 0,
        });
        settings.bind('font-size', fontRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(fontRow);

        const themeRow = new Adw.ComboRow({
            title: 'Theme',
            subtitle: 'Liquid Glass uses Blur my Shell’s Popups blur pipeline.',
            model: Gtk.StringList.new(['Black', 'Custom color', 'Liquid glass']),
        });

        const themeValues = ['black', 'custom', 'liquid-glass'];
        themeRow.selected = Math.max(0, themeValues.indexOf(settings.get_string('theme')));
        themeRow.connect('notify::selected', () => {
            settings.set_string('theme', themeValues[themeRow.selected] ?? 'black');
        });
        settings.connect('changed::theme', () => {
            const selected = themeValues.indexOf(settings.get_string('theme'));
            themeRow.selected = selected >= 0 ? selected : 0;
        });
        appearanceGroup.add(themeRow);

        const colorRow = new Adw.EntryRow({
            title: 'Custom color (HEX)',
            text: settings.get_string('custom-color'),
        });
        colorRow.add_prefix(new Gtk.Image({
            icon_name: 'color-select-symbolic',
            valign: Gtk.Align.CENTER,
        }));
        colorRow.connect('changed', () => {
            const value = colorRow.text.trim();
            if (/^#[0-9a-fA-F]{6}$/.test(value))
                settings.set_string('custom-color', value);
        });
        settings.connect('changed::custom-color', () => {
            if (colorRow.text !== settings.get_string('custom-color'))
                colorRow.text = settings.get_string('custom-color');
        });
        colorRow.visible = themeRow.selected === 1;
        themeRow.connect('notify::selected', () => {
            colorRow.visible = themeRow.selected === 1;
        });
        appearanceGroup.add(colorRow);
        page.add(appearanceGroup);

        const visibilityGroup = new Adw.PreferencesGroup({
            title: 'Visibility',
            description: 'Choose whether the island stays visible on your desktop.',
        });

        const alwaysShowRow = new Adw.SwitchRow({
            title: 'Always active',
            subtitle: 'When off, the island appears only while music is playing or a timer is running.',
        });
        settings.bind('always-show', alwaysShowRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        visibilityGroup.add(alwaysShowRow);

        const hideLabelRow = new Adw.SwitchRow({
            title: 'Hide “Dynamic Island” text',
            subtitle: 'Hide the placeholder label when no media is active.',
        });
        settings.bind('hide-placeholder-text', hideLabelRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        visibilityGroup.add(hideLabelRow);
        page.add(visibilityGroup);

        const behaviorGroup = new Adw.PreferencesGroup({
            title: 'Behavior',
            description: 'Control how the island responds to pointer interaction.',
        });

        const hoverRow = new Adw.SwitchRow({
            title: 'Expand on hover',
            subtitle: 'Open the expanded view when the pointer enters the island.',
        });
        settings.bind('expand-on-hover', hoverRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(hoverRow);

        const animationRow = new Adw.SwitchRow({
            title: 'Animations',
            subtitle: 'Animate changes between compact and expanded states.',
        });
        settings.bind('animations', animationRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(animationRow);
        page.add(behaviorGroup);

        const clockGroup = new Adw.PreferencesGroup({
            title: 'Clock',
            description: 'Configure the compact clock display.',
        });

        const clockRow = new Adw.SwitchRow({
            title: 'Show clock',
        });
        settings.bind('show-clock', clockRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        clockGroup.add(clockRow);

        const formatRow = new Adw.SwitchRow({
            title: '24-hour format',
        });
        settings.bind('use-24h', formatRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        clockGroup.add(formatRow);

        const secondsRow = new Adw.SwitchRow({
            title: 'Show seconds',
            subtitle: 'Include seconds in the compact and expanded clock.',
        });
        settings.bind('clock-show-seconds', secondsRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        clockGroup.add(secondsRow);
        page.add(clockGroup);

        const featuresGroup = new Adw.PreferencesGroup({
            title: 'Features',
            description: 'Choose which activity integrations are shown in the island.',
        });

        const timerRow = new Adw.SwitchRow({
            title: 'Countdown timer',
            subtitle: 'Show quick countdown presets in the expanded island.',
        });
        settings.bind('timer-enabled', timerRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        featuresGroup.add(timerRow);

        const visualizerRow = new Adw.SwitchRow({
            title: 'CAVA audio visualizer',
            subtitle: 'Show live audio spectrum bars while media is playing. Requires CAVA installed.',
        });
        settings.bind('audio-visualizer-enabled', visualizerRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        featuresGroup.add(visualizerRow);

        const mediaRow = new Adw.SwitchRow({
            title: 'Media controls',
            subtitle: 'Show the active MPRIS player with playback controls.',
        });
        settings.bind('media-enabled', mediaRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        featuresGroup.add(mediaRow);

        const notificationsRow = new Adw.SwitchRow({
            title: 'Notification previews',
            subtitle: 'Show the latest GNOME notification when the island is expanded.',
        });
        settings.bind('notifications-enabled', notificationsRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        featuresGroup.add(notificationsRow);

        const systemRow = new Adw.SwitchRow({
            title: 'System status',
            subtitle: 'Show battery and network status in the expanded island.',
        });
        settings.bind('system-status-enabled', systemRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        featuresGroup.add(systemRow);
        page.add(featuresGroup);

        const cavaGroup = new Adw.PreferencesGroup({
            title: 'CAVA visualizer',
            description: 'Tune the live audio visualization. Changes apply while music is playing.',
        });

        const colorModeValues = ['auto', 'application', 'custom'];
        const colorModeLabels = ['Auto (reacts to music)', 'Application', 'Custom'];
        const colorModeRow = new Adw.ComboRow({
            title: 'Visualizer color',
            subtitle: 'Auto reacts to audio intensity; Application follows the player app identity.',
            model: Gtk.StringList.new(colorModeLabels),
        });
        colorModeRow.selected = Math.max(0, colorModeValues.indexOf(settings.get_string('audio-visualizer-color-mode')));
        colorModeRow.connect('notify::selected', () => settings.set_string('audio-visualizer-color-mode', colorModeValues[colorModeRow.selected] ?? 'auto'));
        settings.connect('changed::audio-visualizer-color-mode', () => {
            const index = colorModeValues.indexOf(settings.get_string('audio-visualizer-color-mode'));
            colorModeRow.selected = index >= 0 ? index : 0;
        });
        cavaGroup.add(colorModeRow);

        const visualizerColorRow = new Adw.EntryRow({
            title: 'Custom visualizer color (HEX)',
            text: settings.get_string('audio-visualizer-custom-color'),
        });
        visualizerColorRow.add_prefix(new Gtk.Image({
            icon_name: 'color-select-symbolic',
            valign: Gtk.Align.CENTER,
        }));
        visualizerColorRow.connect('changed', () => {
            const value = visualizerColorRow.text.trim();
            if (/^#[0-9a-fA-F]{6}$/.test(value))
                settings.set_string('audio-visualizer-custom-color', value);
        });
        settings.connect('changed::audio-visualizer-custom-color', () => {
            if (visualizerColorRow.text !== settings.get_string('audio-visualizer-custom-color'))
                visualizerColorRow.text = settings.get_string('audio-visualizer-custom-color');
        });
        visualizerColorRow.visible = colorModeRow.selected === 2;
        colorModeRow.connect('notify::selected', () => {
            visualizerColorRow.visible = colorModeRow.selected === 2;
        });
        cavaGroup.add(visualizerColorRow);

        const modelValues = ['bars', 'mirrored', 'wave', 'spectrum'];
        const modelLabels = ['Bars', 'Mirrored', 'Wave', 'Spectrum'];
        const modelRow = new Adw.ComboRow({
            title: 'Visualizer model',
            subtitle: 'Choose how the audio spectrum is drawn.',
            model: Gtk.StringList.new(modelLabels),
        });
        modelRow.selected = Math.max(0, modelValues.indexOf(settings.get_string('audio-visualizer-model')));
        modelRow.connect('notify::selected', () => settings.set_string('audio-visualizer-model', modelValues[modelRow.selected] ?? 'bars'));
        settings.connect('changed::audio-visualizer-model', () => {
            const index = modelValues.indexOf(settings.get_string('audio-visualizer-model'));
            modelRow.selected = index >= 0 ? index : 0;
        });
        cavaGroup.add(modelRow);

        const addCavaSpin = (key, title, subtitle, lower, upper, step) => {
            const row = new Adw.SpinRow({
                title,
                subtitle,
                adjustment: new Gtk.Adjustment({
                    lower, upper, step_increment: step, page_increment: step * 2,
                    value: settings.get_int(key),
                }),
                digits: 0,
            });
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            cavaGroup.add(row);
        };
        addCavaSpin('audio-visualizer-bars', 'Number of bars', 'More bars show a finer spectrum.', 8, 48, 2);
        addCavaSpin('audio-visualizer-sensitivity', 'Sensitivity', 'Higher values make quieter audio more visible.', 50, 200, 10);
        addCavaSpin('audio-visualizer-framerate', 'Frame rate', 'Higher values make the animation smoother.', 15, 60, 5);
        addCavaSpin('audio-visualizer-smoothing', 'Smoothing', 'Reduce rapid changes between audio frames.', 0, 100, 5);
        addCavaSpin('audio-visualizer-height', 'Visualizer height', 'Height of the visualizer in pixels.', 12, 40, 2);
        addCavaSpin('audio-visualizer-mini-width', 'Mini visualizer width', 'Width of the compact visualizer; 28 px matches the mini album cover.', 28, 72, 4);
        page.add(cavaGroup);


        window.add(page);
    }
}
