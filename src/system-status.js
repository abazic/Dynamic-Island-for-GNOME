import Gio from 'gi://Gio';

const UPOWER_NAME = 'org.freedesktop.UPower';
const UPOWER_PATH = '/org/freedesktop/UPower/devices/DisplayDevice';
const UPOWER_IFACE = 'org.freedesktop.UPower.Device';
const NM_NAME = 'org.freedesktop.NetworkManager';
const NM_PATH = '/org/freedesktop/NetworkManager';
const NM_IFACE = 'org.freedesktop.NetworkManager';

export class SystemStatusMonitor {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._signals = [];
        this._battery = null;
        this._networkState = null;
    }

    start() {
        this._batteryProxy = this._createProxy(
            UPOWER_NAME, UPOWER_PATH, UPOWER_IFACE,
            () => this._readBattery()
        );
        this._networkProxy = this._createProxy(
            NM_NAME, NM_PATH, NM_IFACE,
            () => this._readNetwork()
        );
        this._readBattery();
        this._readNetwork();
    }

    _createProxy(name, path, iface, callback) {
        try {
            const proxy = Gio.DBusProxy.new_for_bus_sync(
                Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
                name, path, iface, null
            );
            const id = proxy.connect('g-properties-changed', callback);
            this._signals.push({ proxy, id });
            return proxy;
        } catch (e) {
            console.warn(`Dynamic Island: system service ${name} unavailable: ${e.message}`);
            return null;
        }
    }

    _property(proxy, name) {
        try {
            return proxy?.get_cached_property(name)?.deep_unpack() ?? null;
        } catch {
            return null;
        }
    }

    _readBattery() {
        const present = this._property(this._batteryProxy, 'IsPresent');
        const percentage = this._property(this._batteryProxy, 'Percentage');
        const state = this._property(this._batteryProxy, 'State');
        this._battery = present === false || percentage === null
            ? null
            : { percentage: Math.round(percentage), state };
        this._emit();
    }

    _readNetwork() {
        this._networkState = this._property(this._networkProxy, 'State');
        this._emit();
    }

    _emit() {
        this._onChanged(this.getState());
    }

    getState() {
        const network = this._networkState;
        // NetworkManager global state: 3 = connected, 4 = disconnected.
        const networkLabel = network === 70 ? 'Online'
            : network === 20 ? 'Offline'
                : network === null ? null : 'Connecting';
        return { battery: this._battery, network: networkLabel };
    }

    destroy() {
        for (const { proxy, id } of this._signals)
            proxy.disconnect(id);
        this._signals = [];
        this._batteryProxy = null;
        this._networkProxy = null;
    }
}
