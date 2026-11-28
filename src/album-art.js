import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

// Render MPRIS artwork as a CSS image, matching GNOME Shell's native St.Widget
// image path. This supports remote HTTPS URLs as well as local file:// artwork.
export const AlbumArtView = GObject.registerClass(
class AlbumArtView extends St.Widget {
    constructor({ iconSize = 56, styleClass = '' } = {}) {
        super({
            layout_manager: new Clutter.BinLayout(),
            style_class: styleClass,
            clip_to_allocation: true,
        });

        this._fallback = new St.Icon({
            icon_name: 'audio-x-generic-symbolic',
            icon_size: iconSize,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._image = new St.Widget({
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            y_align: Clutter.ActorAlign.FILL,
            visible: false,
        });
        this.add_child(this._fallback);
        this.add_child(this._image);
    }

    setArt(url) {
        if (!url) {
            this._image.visible = false;
            this._image.set_style(null);
            this._fallback.visible = true;
            return;
        }

        // Reject missing local files early; remote URLs are handed directly to
        // St's CSS image loader rather than downloaded through Soup.
        if (url.startsWith('file://')) {
            try {
                if (!Gio.File.new_for_uri(url).query_exists(null)) {
                    this.setArt('');
                    return;
                }
            } catch {
                this.setArt('');
                return;
            }
        } else if (!/^https?:\/\//i.test(url)) {
            this.setArt('');
            return;
        }

        const escapedUrl = url.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
            .replace(/[\r\n]/g, '');
        // Match Dynamic Music Pill: give the image layer an explicit
        // allocation as well as FILL alignment. BinLayout does not reliably
        // size an otherwise empty St.Widget from expand flags alone.
        if (this.width > 0)
            this._image.width = this.width;
        if (this.height > 0)
            this._image.height = this.height;

        this._image.set_style(
            `border-radius: 6px; background-size: cover; background-position: center; background-image: url("${escapedUrl}");`
        );
        this._fallback.visible = false;
        this._image.visible = true;
    }
});
