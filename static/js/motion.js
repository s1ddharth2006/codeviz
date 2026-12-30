// One set of animations per step. Starting a new step finishes the last one, so
// stepping quickly never leaves anything half way.

const { gsap, Flip } = window;
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

export const EASE = "power3.out"; // off quickly, then settles
export const CROSS = "sine.inOut"; // for two things changing places
export const TIME = { line: 220, pointer: 320, swap: 480, flash: 520, call: 280, return: 360, link: 380 };

let speed = 1;
let current = null;

export const setSpeed = (value) => { speed = value; };
export const prefersStill = () => reduced.matches;

const seconds = (ms) => ms / 1000 / Math.max(1, speed);

export function finishStep() {
  const step = current;
  current = null;
  step?.timeline.progress(1);
}

export function beginStep(animate) {
  finishStep();
  current = new Step(animate && !reduced.matches);
  return current;
}

class Step {
  constructor(animate) {
    this.animate = animate;
    this.timeline = gsap.timeline();
  }

  /** Move an element to x, y. Remembers where it is, to skip needless work. */
  move(element, x, y, ms = TIME.pointer) {
    if (element._x === x && element._y === y) return;
    const known = element._x !== undefined;
    element._x = x;
    element._y = y;
    if (this.animate && known) this.timeline.to(element, { x, y, duration: seconds(ms), ease: EASE }, 0);
    else gsap.set(element, { x, y });
  }

  /** Call `draw` with progress from 0 to 1. */
  run(draw, ms, done, ease = EASE) {
    if (!this.animate) { draw(1); done?.(); return; }
    const state = { p: 0 };
    draw(0);
    this.timeline.to(state, { p: 1, duration: seconds(ms), ease, onUpdate: () => draw(state.p), onComplete: done }, 0);
  }

  enter(element, ms = TIME.call, from = {}) {
    if (this.animate) this.timeline.from(element, { opacity: 0, ...from, duration: seconds(ms), ease: EASE, clearProps: "opacity" }, 0);
  }

  leave(element, ms = TIME.call, to = {}) {
    if (!this.animate) { element.remove(); return; }
    element.dataset.leaving = "";
    this.timeline.to(element, { opacity: 0, ...to, duration: seconds(ms), ease: EASE, onComplete: () => element.remove() }, 0);
  }

  /** Show that a value changed: the accent, fading out, while the new `text` rolls in. */
  flash(element, text) {
    if (!this.animate) return;
    if (text) this.timeline.from(text, { y: 14, opacity: 0, duration: seconds(TIME.pointer), ease: EASE, clearProps: "transform,opacity" }, 0);
    const layer = document.createElement("span");
    layer.className = "flash";
    element.append(layer);
    this.timeline.fromTo(layer, { opacity: 0.55 }, { opacity: 0, duration: seconds(TIME.flash), ease: EASE, onComplete: () => layer.remove() }, 0);
  }

  /** Do something once things have glided into place, unless another step has begun by then. */
  settled(then) {
    if (this.animate) this.timeline.call(() => { if (current === this) then(); }, null, seconds(TIME.call));
  }

  /** Change the page, then glide whatever moved from its old place. */
  reflow(container, change) {
    const before = this.animate && container.children.length ? Flip.getState([...container.children]) : null;
    change();
    const staying = before?.targets.filter((el) => el.isConnected && !el.dataset.leaving);
    if (staying?.length) {
      this.timeline.add(Flip.from(before, { targets: staying, duration: seconds(TIME.call), ease: EASE, simple: true }), 0);
    }
  }
}
