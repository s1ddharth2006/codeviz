// Holds the current step number and moves it: play, pause, step and scrub.

const STEP_TIME = 850; // milliseconds per step at 1x
const HURRY = 5; // from this speed on, drawing every step could take longer than the time there is

export class Player {
  /** `onStep(index, animate)` draws a step. `onState()` updates the controls. */
  constructor({ onStep, onState }) {
    Object.assign(this, { onStep, onState });
    this.count = 0;
    this.index = 0;
    this.speed = 1;
    this.playing = false;
  }

  load(count, index = 0) {
    this.pause();
    this.count = count;
    this.index = Math.min(index, Math.max(0, count - 1));
    if (count) this.onStep(this.index, false);
    this.onState();
  }

  get atEnd() { return this.index >= this.count - 1; }

  go(index) {
    const next = Math.max(0, Math.min(this.count - 1, index));
    if (!this.count || next === this.index) return;
    const animate = Math.abs(next - this.index) === 1;
    this.index = next;
    this.onStep(next, animate);
    this.onState();
  }

  /** Move by hand, which stops playback. */
  seek(index) {
    this.pause();
    this.go(index);
  }

  play() {
    if (!this.count || this.playing) return;
    if (this.atEnd) this.go(0);
    this.playing = true;
    this.drawn = performance.now();
    this.queue();
    this.onState();
  }

  pause() {
    clearTimeout(this.timer);
    if (!this.playing) return;
    this.playing = false;
    this.onState();
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  setSpeed(speed) {
    this.speed = speed;
    if (this.playing) this.queue();
  }

  queue() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const due = this.speed < HURRY ? 1 : Math.max(1, Math.round((performance.now() - this.drawn) / (STEP_TIME / this.speed)));
      this.drawn = performance.now();
      this.go(this.index + due);
      if (!this.playing) return; // whoever drew that step stopped it there
      if (this.atEnd) this.pause();
      else this.queue();
    }, STEP_TIME / this.speed);
  }
}
