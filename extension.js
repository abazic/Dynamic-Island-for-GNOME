import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { DynamicIsland } from './src/island.js';

export default class DynamicIslandExtension extends Extension {
    enable() {
        this._stylesheet = this.dir.get_child('stylesheet.css');
        Main.getTheme().load_stylesheet(this._stylesheet);

        this._settings = this.getSettings();
        this._island = new DynamicIsland(this._settings);
        this._island.enable();
    }

    disable() {
        this._island?.destroy();
        this._island = null;
        this._settings = null;

        if (this._stylesheet) {
            Main.getTheme().unload_stylesheet(this._stylesheet);
            this._stylesheet = null;
        }
    }
}
