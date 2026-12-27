// The run strip: every call as a block, so recursion has a shape you can see.
// It's the timeline when watching, and the track in a race.

import { callBlocks, functionName } from "./blocks.js";
import { TIME } from "./motion.js";

const NS = "http://www.w3.org/2000/svg";
const TALLEST = 26; // pixels for one call
const HEAD = 22; // room above for the flag on the needle
const FOOT = 7; // room underneath for the marks where something was printed
const CHAR = 6.7; // an 11 px letter

function make(name, attributes, parent) {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  parent.append(element);
  return element;
}

export class Strip {
  /** `needle` marks the current step, and says its number, counting from `first`. */
  constructor(svg, needle, { first = 1 } = {}) {
    Object.assign(this, { svg, needle, first });
    new ResizeObserver(() => this.trace && this.draw()).observe(svg);
  }

  clear() {
    this.trace = this.ahead = null;
    this.index = undefined;
    this.svg.replaceChildren();
    this.needle.hidden = true;
  }

  /** `longest` is how many steps the full width stands for: this run's, unless it's racing. */
  load(trace, { longest = trace.steps.length } = {}) {
    Object.assign(this, { trace, longest });
    this.draw();
  }

  x(step) { return (step / Math.max(1, this.longest - 1)) * this.width; }

  draw() {
    const { svg, trace } = this;
    const { steps, slots, error } = trace;
    svg.replaceChildren();
    this.ahead = null;
    this.needle.hidden = true;
    this.width = svg.clientWidth;
    const height = svg.clientHeight;
    if (steps.length < 2 || !this.width) return;
    svg.setAttribute("viewBox", `0 0 ${this.width} ${height}`);

    const blocks = callBlocks(steps);
    const deepest = Math.max(...blocks.map((block) => block.depth)) + 1;
    const tall = Math.min(TALLEST, (height - HEAD - FOOT) / deepest);
    const gap = tall > 6 ? 2 : 0;
    const end = steps.length - 1;
    for (const { func, depth, from, to } of blocks) {
      const x = this.x(from);
      const wide = this.x(Math.min(to + 1, end)) - x;
      const y = height - FOOT - (depth + 1) * tall;
      const slot = func === "<module>" ? "main" : slots.get(func);
      const width = Math.max(0.6, wide - (wide > 5 ? 2 : 0));
      const rx = Math.min(7, (tall - gap) / 2.6, width / 2);
      make("rect", { x, y, width, height: tall - gap, rx, fill: `url(#clip-${slot})`, class: "block" }, svg);
      const name = functionName(func);
      if (tall >= 14 && wide > name.length * CHAR + 34) {
        const middle = y + (tall - gap) / 2;
        make("use", { href: `#shape-${slot}`, x: x + 8, y: middle - 4.5, width: 9, height: 9, class: `block-name slot-${slot}` }, svg);
        make("text", { x: x + 23, y: middle, class: `block-name slot-${slot}` }, svg).textContent = name;
      }
    }
    steps.forEach(({ out }, i) => {
      if (i && out > steps[i - 1].out) make("circle", { cx: this.x(i), cy: height - 2.5, r: 2, class: "block-print" }, svg);
    });
    // Everything still to come is faded, so the colour fills in as it runs.
    this.ahead = make("rect", { y: 0, height, class: "block-ahead" }, svg);
    if (error) make("path", { d: `M${this.x(end) - 9} ${HEAD - 12}l8 8m0 -8l-8 8`, class: "block-error" }, svg);
    this.setIndex(this.index ?? 0);
  }

  /** Slides there as part of `step`, or goes straight there without one. */
  setIndex(index, step) {
    const from = this.index ?? index;
    this.index = index;
    if (!this.ahead) return;
    this.needle.hidden = false;
    const place = (at) => {
      const x = this.x(at);
      this.ahead?.setAttribute("x", x);
      this.ahead?.setAttribute("width", Math.max(0, this.width - x));
      this.needle.style.transform = `translateX(${x}px)`;
      this.needle.dataset.step = Math.round(at) + this.first;
    };
    if (step?.animate) step.run((p) => place(from + (index - from) * p), TIME.line);
    else place(index);
  }
}
