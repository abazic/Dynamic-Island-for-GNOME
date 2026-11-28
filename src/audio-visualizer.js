import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export class CavaVisualizer {
    constructor(onFrame, settings) {
        this._settings = settings;
        this._onFrame = onFrame;
        this._process = null;
        this._stream = null;
        this._cancellable = null;
        this._active = false;
        this._generation = 0;
        this._warnedMissing = false;
        this._configPath = GLib.build_filenamev([
            GLib.get_user_cache_dir(), 'dynamic-island', 'cava.conf',
        ]);
    }

    updateSettings() {
        if (!this._active)
            return;
        this._stop();
        this._active = true;
        this._start();
    }

    setActive(active) {
        if (this._active === active)
            return;
        this._active = active;
        if (active)
            this._start();
        else
            this._stop();
    }

    _start() {
        const cavaPath = GLib.find_program_in_path('cava');
        if (!cavaPath) {
            if (!this._warnedMissing) {
                console.warn('Dynamic Island: CAVA is not installed; audio visualizer is unavailable.');
                this._warnedMissing = true;
            }
            return;
        }

        try {
            const directory = Gio.File.new_for_path(GLib.path_get_dirname(this._configPath));
            try {
                directory.make_directory_with_parents(null);
            } catch (e) {
                // The cache directory is shared across starts; an existing
                // directory is expected and should not prevent CAVA startup.
                if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                    throw e;
            }
            const config = [
                '[general]',
                `bars = ${this._settings.get_int('audio-visualizer-bars')}`,
                `framerate = ${this._settings.get_int('audio-visualizer-framerate')}`,
                `sensitivity = ${this._settings.get_int('audio-visualizer-sensitivity')}`,
                'autosens = 0',
                '',
                '[output]',
                'method = raw',
                'raw_target = /dev/stdout',
                'data_format = ascii',
                'ascii_max_range = 1000',
                'bar_delimiter = 32',
                'frame_delimiter = 10',
                '',
                '[smoothing]',
                `noise_reduction = ${this._settings.get_int('audio-visualizer-smoothing')}`,
                `monstercat = ${['spectrum', 'wave'].includes(this._settings.get_string('audio-visualizer-model')) ? 1 : 0}`,
                `waves = ${this._settings.get_string('audio-visualizer-model') === 'wave' ? 1 : 0}`,
                '',
            ].join('\n');
            Gio.File.new_for_path(this._configPath).replace_contents(
                config, null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null
            );

            this._cancellable = new Gio.Cancellable();
            this._process = Gio.Subprocess.new(
                [cavaPath, '-p', this._configPath],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
            );
            this._stream = new Gio.DataInputStream({
                base_stream: this._process.get_stdout_pipe(),
            });
            this._generation++;
            this._readFrame(this._generation);
        } catch (e) {
            console.warn(`Dynamic Island: could not start CAVA: ${e.message}`);
            this._stop();
        }
    }

    _readFrame(generation) {
        if (!this._stream || !this._cancellable || generation !== this._generation)
            return;
        this._stream.read_line_async(GLib.PRIORITY_DEFAULT, this._cancellable, (stream, result) => {
            try {
                const [line] = stream.read_line_finish_utf8(result);
                if (line === null) {
                    if (generation === this._generation)
                        this._stop();
                    return;
                }
                const values = line.trim().split(' ').filter(Boolean).map(value => {
                    const parsed = Number(value);
                    return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed / 1000)) : 0;
                });
                if (values.length > 0 && generation === this._generation)
                    this._onFrame(values);
                this._readFrame(generation);
            } catch (e) {
                if (generation === this._generation && !this._cancellable?.is_cancelled())
                    console.warn(`Dynamic Island: CAVA output read failed: ${e.message}`);
                if (generation === this._generation)
                    this._stop();
            }
        });
    }

    _stop() {
        this._generation++;
        this._cancellable?.cancel();
        this._cancellable = null;
        try {
            this._stream?.close(null);
        } catch (e) {
            // The stream may already have been closed by process termination.
        }
        this._stream = null;
        if (this._process) {
            try {
                this._process.force_exit();
            } catch (e) {
                // The process may already have exited.
            }
        }
        this._process = null;
        this._onFrame(Array(this._settings?.get_int('audio-visualizer-bars') ?? 24).fill(0));
    }

    destroy() {
        this._active = false;
        this._stop();
        this._onFrame = () => {};
    }
}
