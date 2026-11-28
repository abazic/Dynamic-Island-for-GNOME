import { Extension } from 'resource:///org/gnome/Shell/Extensions/js/extensions/extension.js';
import { DynamicIsland } from './src/island.js';

export default class DynamicIslandExtension extends Extension {
    enable() {
        this.loadStylesheet();
        this._settings = this.getSettings();
        this._island = new DynamicIsland(this._settings);
        this._island.enable();
    }

    disable() {
        this._island?.destroy();
        this._island = null;
        this._settings = null;
        this.unloadStylesheet();
    }
}
