import GLib from 'gi://GLib';

// Countdown state is based on the monotonic clock, so wall-clock changes do
// not make a running timer jump forwards or backwards.
export class CountdownTimer {
    constructor(onUpdate = () => {}, onFinished = () => {}) {
        this._duration = 0;
        this._remaining = 0;
        this._deadline = 0;
        this._running = false;
        this._onUpdate = onUpdate;
        this._onFinished = onFinished;
    }

    get running() {
        return this._running;
    }

    setDuration(seconds) {
        this._running = false;
        this._duration = Math.max(1, Math.floor(seconds));
        this._remaining = this._duration;
        this._deadline = 0;
        this._onUpdate();
    }

    getRemaining() {
        if (!this._running)
            return this._remaining;

        return Math.max(0, Math.ceil(
            (this._deadline - GLib.get_monotonic_time()) / 1000000
        ));
    }

    start() {
        if (this._running)
            return;

        if (this._remaining <= 0)
            this._remaining = this._duration;

        if (this._remaining <= 0)
            return;

        this._deadline = GLib.get_monotonic_time() + this._remaining * 1000000;
        this._running = true;
        this._onUpdate();
    }

    pause() {
        if (!this._running)
            return;

        this._remaining = this.getRemaining();
        this._running = false;
        this._deadline = 0;
        this._onUpdate();
        if (this._remaining <= 0) {
            this._remaining = 0;
            this._onFinished();
        }
    }

    reset() {
        this._running = false;
        this._deadline = 0;
        this._remaining = this._duration;
        this._onUpdate();
    }

    tick() {
        if (!this._running)
            return;

        this._remaining = this.getRemaining();
        if (this._remaining <= 0) {
            this._remaining = 0;
            this._running = false;
            this._deadline = 0;
            this._onUpdate();
            this._onFinished();
            return;
        }

        this._onUpdate();
    }

    destroy() {
        this._running = false;
        this._deadline = 0;
        this._onUpdate = () => {};
        this._onFinished = () => {};
    }
}
