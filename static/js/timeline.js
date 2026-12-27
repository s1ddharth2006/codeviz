// Draws the ruler behind the timeline: a tick per step, with the call depth
// plotted above it, so recursion has a visible shape.

const NS = "http://www.w3.org/2000/svg";
const HEIGHT = 44;
const BASE = 34;
const TOP = 6;

function make(name, attributes, parent) {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  parent.append(element);
  return element;
}

/** Tick spacing that keeps marks at least 5 px apart. */
export function tickEvery(count, width) {
  return [1, 2, 5, 10, 20, 50, 100, 200, 500].find((n) => (width / Math.max(1, count - 1)) * n >= 5) ?? 1000;
}

export class Timeline {
  constructor(svg) {
    this.svg = svg;
    new ResizeObserver(() => this.trace && this.draw()).observe(svg);
  }

  load(trace) {
    this.trace = trace;
    this.draw();
  }

  draw() {
    const { svg, trace } = this;
    svg.replaceChildren();
    this.played = null;
    const count = trace.steps.length;
    const width = svg.clientWidth;
    if (count < 2 || !width) return;
    svg.setAttribute("viewBox", `0 0 ${width} ${HEIGHT}`);
    const x = (i) => (i / (count - 1)) * width;

    const every = tickEvery(count, width);
    for (let i = 0; i < count; i += every) {
      const major = (i / every) % 10 === 0;
      make("line", { x1: x(i), x2: x(i), y1: BASE + 1, y2: BASE + (major ? 9 : 5), class: `scale-tick${major ? " is-major" : ""}` }, svg);
    }

    const depths = trace.steps.map((s) => s.stack.length + (s.hidden ?? 0));
    const deepest = Math.max(...depths);
    const unit = Math.min(7, (BASE - TOP) / deepest);
    const y = (depth) => BASE - (depth - 1) * unit;
    let path = `M0 ${y(depths[0])}`;
    for (let i = 1; i < count; i++) if (depths[i] !== depths[i - 1]) path += `H${x(i)}V${y(depths[i])}`;
    path += `H${width}`;
    make("path", { d: path, class: "scale-depth" }, svg);

    const clip = make("clipPath", { id: "played" }, svg);
    this.played = make("rect", { x: -2, y: 0, width: 2, height: HEIGHT }, clip);
    make("path", { d: path, class: "scale-depth is-played", "clip-path": "url(#played)" }, svg);

    if (trace.error) {
      make("path", { d: `M${width - 4} ${TOP - 4}l8 8m0 -8l-8 8`, class: "scale-error", fill: "none" }, svg);
    }
    this.x = x;
    this.setIndex(this.index ?? 0);
  }

  setIndex(index) {
    this.index = index;
    this.played?.setAttribute("width", this.x(index) + 2);
  }
}
