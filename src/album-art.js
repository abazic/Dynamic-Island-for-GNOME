import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

// Turns an MPRIS artUrl into a GIcon. Remote covers are downloaded once
// into the user cache directory.
export class AlbumArt {
    constructor(onReady) {
        this._onReady = onReady;
        this._session = new Soup.Session({ timeout: 10 });
        this._cancellable = new Gio.Cancellable();
        this._pending = new Set();
        this._dir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'dynamic-island']);
    }

    // Returns null while the cover is unavailable; onReady fires after a download.
    lookup(url) {
        if (url.startsWith('file://'))
            return new Gio.FileIcon({ file: Gio.File.new_for_uri(url) });
        if (!/^https?:\/\//.test(url))
            return null;

        const name = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, url, -1);
        const file = Gio.File.new_for_path(GLib.build_filenamev([this._dir, name]));
        if (file.query_exists(null))
            return new Gio.FileIcon({ file });
        this._download(url, file);
        return null;
    }

    _download(url, file) {
        // A failed URL stays in the set, so it is not requested every second.
        if (this._pending.has(url))
            return;
        this._pending.add(url);

        const message = Soup.Message.new('GET', url);
        if (!message) {
            this._pending.delete(url);
            return;
        }
        this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, this._cancellable, (session, result) => {
            try {
                const bytes = session.send_and_read_finish(result);
                if (message.get_status() !== Soup.Status.OK) {
                    this._pending.delete(url);
                    return;
                }
                GLib.mkdir_with_parents(this._dir, 0o700);
                file.replace_contents_bytes_async(bytes, null, false,
                    Gio.FileCreateFlags.REPLACE_DESTINATION, this._cancellable, (target, res) => {
                        try {
                            target.replace_contents_finish(res);
                            this._pending.delete(url);
                            this._onReady();
                        } catch (e) {
                            this._pending.delete(url);
                            console.warn(`Dynamic Island: cannot save cover: ${e.message}`);
                        }
                    });
            } catch (e) {
                this._pending.delete(url);
                console.warn(`Dynamic Island: cannot download cover: ${e.message}`);
            }
        });
    }

    destroy() {
        this._cancellable.cancel();
        this._session.abort();
    }
}
