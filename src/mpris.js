import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const BUS_NAME = 'org.freedesktop.DBus';
const BUS_PATH = '/org/freedesktop/DBus';
const BUS_IFACE = 'org.freedesktop.DBus';
const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const ROOT_IFACE = 'org.mpris.MediaPlayer2';

export class MprisController {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._players = new Map();
        this._active = null;
        this._signals = [];
        this._bus = Gio.DBus.session;
    }

    start() {
        this._nameOwnerId = this._bus.signal_subscribe(
            BUS_NAME, BUS_IFACE, 'NameOwnerChanged', BUS_PATH, null,
            Gio.DBusSignalFlags.NONE,
            (_c, _s, _p, _i, _sig, params) => {
                const [name, oldOwner, newOwner] = params.deep_unpack();
                if (!name.startsWith('org.mpris.MediaPlayer2.'))
                    return;
                if (oldOwner && !newOwner)
                    this._removePlayer(name);
                if (newOwner)
                    this._addPlayer(name);
                this._chooseActive();
            }
        );
        this._bus.call(
            BUS_NAME, BUS_PATH, BUS_IFACE, 'ListNames', null,
            new GLib.VariantType('(as)'), Gio.DBusCallFlags.NONE, -1, null,
            (connection, result) => {
                try {
                    const names = connection.call_finish(result).deep_unpack()[0];
                    for (const name of names) {
                        if (name.startsWith('org.mpris.MediaPlayer2.'))
                            this._addPlayer(name);
                    }
                    this._chooseActive();
                } catch (e) {
                    console.warn(`Dynamic Island: cannot enumerate MPRIS players: ${e.message}`);
                }
            }
        );
    }

    _addPlayer(name) {
        if (this._players.has(name))
            return;
        try {
            const proxy = Gio.DBusProxy.new_sync(
                this._bus, Gio.DBusProxyFlags.NONE, null,
                name, '/org/mpris/MediaPlayer2', PLAYER_IFACE, null
            );
            const root = Gio.DBusProxy.new_sync(
                this._bus, Gio.DBusProxyFlags.NONE, null,
                name, '/org/mpris/MediaPlayer2', ROOT_IFACE, null
            );
            const playerState = { positionBase: 0, positionAt: GLib.get_monotonic_time() };
            const id = proxy.connect('g-properties-changed', () => {
                const cachedPosition = proxy.get_cached_property('Position');
                if (cachedPosition) {
                    playerState.positionBase = Number(cachedPosition.deep_unpack());
                    playerState.positionAt = GLib.get_monotonic_time();
                }
                this._chooseActive();
                this._onChanged(this.getState());
            });
            const initialPosition = proxy.get_cached_property('Position');
            if (initialPosition)
                playerState.positionBase = Number(initialPosition.deep_unpack());
            this._players.set(name, { proxy, root, id, playerState });
        } catch (e) {
            console.warn(`Dynamic Island: cannot connect to ${name}: ${e.message}`);
        }
    }

    _removePlayer(name) {
        const player = this._players.get(name);
        if (!player)
            return;
        player.proxy.disconnect(player.id);
        this._players.delete(name);
        if (this._active === name)
            this._active = null;
        this._onChanged(this.getState());
    }

    _unpack(player, key, fallback = null) {
        try {
            return player.proxy.get_cached_property(key)?.deep_unpack() ?? fallback;
        } catch {
            return fallback;
        }
    }

    _chooseActive() {
        const entries = [...this._players.entries()];
        const playing = entries.find(([, p]) => this._unpack(p, 'PlaybackStatus') === 'Playing');
        const paused = entries.find(([, p]) => this._unpack(p, 'PlaybackStatus') === 'Paused');
        const next = (playing ?? paused ?? entries[0])?.[0] ?? null;
        if (next !== this._active) {
            this._active = next;
            this._onChanged(this.getState());
        }
    }

    getState() {
        if (!this._active)
            return null;
        const player = this._players.get(this._active);
        if (!player)
            return null;
        const metadata = this._unpack(player, 'Metadata', {}) ?? {};
        const unpack = value => value?.deep_unpack?.() ?? value;
        const artists = unpack(metadata['xesam:artist']) ?? [];
        return {
            busName: this._active,
            identity: player.root.get_cached_property('Identity')?.deep_unpack() ?? this._active.split('.').pop(),
            title: unpack(metadata['xesam:title']) ?? 'Unknown track',
            artist: Array.isArray(artists) ? artists.join(', ') : String(artists),
            album: unpack(metadata['xesam:album']) ?? '',
            artUrl: unpack(metadata['mpris:artUrl']) ?? '',
            length: Number(unpack(metadata['mpris:length']) ?? 0),
            status: this._unpack(player, 'PlaybackStatus', 'Stopped'),
            position: Number(player.playerState.positionBase) + (this._unpack(player, 'PlaybackStatus') === 'Playing'
                ? Math.max(0, GLib.get_monotonic_time() - player.playerState.positionAt) : 0),
            canPlay: this._unpack(player, 'CanPlay', false),
            canPause: this._unpack(player, 'CanPause', false),
            canGoNext: this._unpack(player, 'CanGoNext', false),
            canGoPrevious: this._unpack(player, 'CanGoPrevious', false),
            canSeek: this._unpack(player, 'CanSeek', false),
        };
    }

    _call(method, parameters = null, capability = null) {
        if (!this._active)
            return false;
        const player = this._players.get(this._active);
        if (!player)
            return false;
        if (capability && !this._unpack(player, capability, false))
            return false;
        try {
            player.proxy.call(
                method, parameters, Gio.DBusCallFlags.NONE, 5000, null,
                (proxy, result) => {
                    try {
                        proxy.call_finish(result);
                    } catch (e) {
                        console.warn(`Dynamic Island: MPRIS ${method} failed for ${this._active}: ${e.message}`);
                    }
                }
            );
            return true;
        } catch (e) {
            console.warn(`Dynamic Island: cannot send MPRIS ${method}: ${e.message}`);
            return false;
        }
    }

    playPause() {
        const state = this.getState();
        if (!state)
            return false;
        // Use Play/Pause separately so the command matches the advertised
        // capability instead of assuming every player implements PlayPause.
        // Do not gate transport commands on cached capability properties.
        // Some sandboxed MPRIS proxies (including xdg-dbus-proxy) can expose
        // stale CanPlay/CanPause values even while the player accepts commands.
        if (state.status === 'Playing')
            return this._call('Pause');
        return this._call('Play');
    }

    next() {
        return this._call('Next', null, 'CanGoNext');
    }

    previous() {
        return this._call('Previous', null, 'CanGoPrevious');
    }

    seekBy(offsetUsec) {
        if (!this._active)
            return;
        const player = this._players.get(this._active);
        const state = this.getState();
        if (!player || !state?.canSeek)
            return false;
        return this._call('Seek', new GLib.Variant('(x)', [offsetUsec]), 'CanSeek');
    }

    seek(positionUsec) {
        if (!this._active)
            return;
        const player = this._players.get(this._active);
        const state = this.getState();
        if (!player || !state?.canSeek)
            return false;
        return this._call('SetPosition',
            new GLib.Variant('(ox)', ['/org/mpris/MediaPlayer2', positionUsec]), 'CanSeek');
    }

    destroy() {
        if (this._nameOwnerId) {
            this._bus.signal_unsubscribe(this._nameOwnerId);
            this._nameOwnerId = 0;
        }
        for (const player of this._players.values())
            player.proxy.disconnect(player.id);
        this._players.clear();
        this._active = null;
    }
}
