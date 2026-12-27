// How the panels are arranged, and how big each one is. Sizes are percentages:
// the code's share of the width, the picture's share of the height, and the call
// stack's share of the room beside the code. js/theme.js puts a saved layout back
// before the page draws.

import { prefersStill } from "./motion.js";
import { el } from "./render/dom.js";
import { placeMenu } from "./thememenu.js";

export const LAYOUTS = [
  { id: "left", name: "Code on the left", sizes: { code: 39, stage: 57.4, calls: 50 } },
  { id: "right", name: "Code on the right", sizes: { code: 39, stage: 57.4, calls: 50 } },
  { id: "above", name: "Picture on top", sizes: { code: 46, stage: 46, calls: 50 } },
  { id: "below", name: "Picture below", sizes: { code: 46, stage: 46, calls: 50 } },
];
const LIMITS = { code: [20, 78], stage: [18, 82], calls: [20, 80] };
const NUDGE = 2; // for one press of an arrow key

export class Layouts {
  /** `store` keeps the choice. `splits` are the edges you can drag, by what they size. */
  constructor({ button, panel, work, splits, store }) {
    Object.assign(this, { button, panel, work, splits, store });
    const { layout } = document.documentElement.dataset;
    this.id = LAYOUTS.some((l) => l.id === layout) ? layout : "left";
    try { this.saved = JSON.parse(store.get("sizes")) ?? {}; } catch { this.saved = {}; }
    this.menu();
    for (const [name, split] of Object.entries(splits)) this.listen(name, split);
    this.apply();
  }

  get start() { return LAYOUTS.find((l) => l.id === this.id).sizes; }

  get sizes() { return { ...this.start, ...this.saved[this.id] }; }

  // --- The menu ---------------------------------------------------------------------

  menu() {
    const { button, panel } = this;
    const group = el("div", "theme-group");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", "Layout");
    for (const { id, name } of LAYOUTS) {
      const choice = el("div", "theme-choice");
      const label = el("label", "theme-option");
      const picture = el("span", "layout-sample");
      picture.dataset.layout = id;
      picture.setAttribute("aria-hidden", "true");
      for (const part of ["code", "stage", "calls", "output"]) picture.append(el("i", `sample-${part}`));
      label.append(Object.assign(el("input", "sr-only"), { type: "radio", name: "layout", value: id }), picture, el("span", "theme-name", name));
      choice.append(label);
      group.append(choice);
    }
    const reset = Object.assign(el("button", "link layout-reset", "Reset the sizes"), { type: "button" });
    reset.addEventListener("click", () => { delete this.saved[this.id]; this.move(() => {}); });
    panel.append(el("h2", "theme-title", "Layout"), group, el("p", "layout-hint", "Drag the edge between two panels to resize them, or double-click it to put it back."), reset);
    placeMenu(button, panel, 340, () => panel.querySelector(`input[value="${this.id}"]`));
    panel.addEventListener("change", ({ target }) => this.move(() => { this.id = target.value; }));
  }

  /** Change something, with the panels gliding to their new places. */
  move(change) {
    const root = document.documentElement;
    const update = () => { change(); this.apply(); };
    if (!document.startViewTransition || prefersStill()) { update(); return; }
    root.classList.add("is-moving"); // names the panels, so each is followed on its own
    document.startViewTransition(update).finished.finally(() => root.classList.remove("is-moving"));
  }

  apply() {
    const root = document.documentElement;
    root.dataset.layout = this.id;
    for (const [name, size] of Object.entries(this.sizes)) {
      root.style.setProperty(`--size-${name}`, size);
      this.splits[name].setAttribute("aria-valuenow", Math.round(size));
    }
    this.store.set("layout", this.id);
    this.store.set("sizes", JSON.stringify(this.saved));
  }

  // --- Dragging ------------------------------------------------------------------------

  set(name, size) {
    const [least, most] = LIMITS[name];
    this.saved[this.id] = { ...this.saved[this.id], [name]: Math.round(Math.min(most, Math.max(least, size)) * 10) / 10 };
    this.apply();
  }

  /** Whether this size grows towards the left or the top of the page. */
  backwards(name) { return (name === "code" && this.id === "right") || (name === "stage" && this.id === "below"); }

  /** The size that would put the edge under the pointer. */
  sizeAt(name, { clientX, clientY }) {
    const box = this.work.getBoundingClientRect();
    // The handle is in the middle of the gap, half a gap past the panel's edge.
    const past = parseFloat(getComputedStyle(this.work).columnGap) / 2 || 0;
    const side = this.backwards(name) ? past : -past;
    if (name === "stage") return this.turn(name, ((clientY + side - box.top) / box.height) * 100);
    if (name === "code") return this.turn(name, ((clientX + side - box.left) / box.width) * 100);
    const [calls, output] = [".calls", ".printed-side"].map((part) => this.work.querySelector(part).getBoundingClientRect());
    return ((clientX - calls.left) / (output.right - calls.left)) * 100;
  }

  turn(name, share) { return this.backwards(name) ? 100 - share : share; }

  listen(name, split) {
    const root = document.documentElement;
    [split.ariaValueMin, split.ariaValueMax] = LIMITS[name].map(String);
    let last = null;
    split.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      split.setPointerCapture(event.pointerId);
      root.classList.add("is-resizing", name === "stage" ? "is-resizing-rows" : "is-resizing-columns");
      split.classList.add("is-held");
    });
    split.addEventListener("pointermove", (event) => {
      if (!split.hasPointerCapture(event.pointerId)) return;
      if (!last) requestAnimationFrame(() => { this.set(name, this.sizeAt(name, last)); last = null; });
      last = event;
    });
    split.addEventListener("lostpointercapture", () => {
      root.classList.remove("is-resizing", "is-resizing-rows", "is-resizing-columns");
      split.classList.remove("is-held");
    });
    split.addEventListener("dblclick", () => this.set(name, this.start[name]));
    split.addEventListener("keydown", (event) => {
      const way = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      const [least, most] = LIMITS[name];
      if (way) this.set(name, this.sizes[name] + way * NUDGE * (this.backwards(name) ? -1 : 1));
      else if (event.key === "Home") this.set(name, least);
      else if (event.key === "End") this.set(name, most);
      else return;
      event.preventDefault(); // these keys step the program everywhere else
    });
  }
}
