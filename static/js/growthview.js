// The Growth view: runs the program on bigger and bigger inputs, plots how many
// lines each took, and says which curve that is.

import { pretty } from "./cost.js";
import { compare, doubling, fit } from "./growth.js";
import { prefersStill } from "./motion.js";
import { SQUARE, el } from "./render/dom.js";

const NS = "http://www.w3.org/2000/svg";
const LEFT = 4 * SQUARE; // room for the numbers up the side
const FOOT = 3 * SQUARE;
const TRIED = 4; // inputs to try before giving up on finding one that matters

const THINGS = {
  list: { one: "item", many: "items", is: (n) => `a list of ${n}`, axis: "items in the list" },
  length: { one: "item", many: "items", is: (n) => `a list of ${n}`, axis: "items in the list" },
  text: { one: "letter", many: "letters", is: (n) => `${n} letters`, axis: "letters in the text" },
  graph: { one: "node", many: "nodes", is: (n) => `a graph of ${n}`, axis: "nodes in the graph" },
  grid: { one: "row and column", many: "rows and columns", is: (n) => `a grid with ${n} rows`, axis: "rows and columns" },
  number: { one: "", many: "", is: (n) => `now ${n}`, axis: "" },
};
const count = (n) => Math.round(n).toLocaleString("en-GB");
const short = (n) => (n >= 10_000 ? `${+(n / 1000).toPrecision(3)}K` : count(n));

/** The smallest round number that's at least `n`. */
export function roundUp(n) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(n, 1)));
  return Math.max(1, [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * unit).find((k) => k >= n && (k % 1 === 0)) ?? 10 * unit);
}

function make(name, attributes, parent, text) {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

export class Growth {
  /** `runner` counts the lines. */
  constructor(root, runner) {
    Object.assign(this, { root, runner, points: [] });
    this.$ = (name) => root.querySelector(`#growth-${name}`);
    this.svg = this.$("chart");
    this.$("input").addEventListener("change", ({ target }) => this.measure(this.code, Number(target.value)));
    this.svg.addEventListener("pointermove", (event) => this.point(event));
    this.svg.addEventListener("pointerleave", () => this.point(null));
    new ResizeObserver(() => this.draw()).observe(this.svg);
  }

  /** Measure `code`, unless it's what's already on show. */
  open(code) {
    if (code !== this.code) return this.start(code);
    this.draw();
    return null;
  }

  async start(code) {
    this.code = code;
    this.say("Measuring…", "");
    this.reset();
    const turn = (this.turn = (this.turn ?? 0) + 1);
    const { choices, cost } = await this.runner.inputs(code);
    if (turn !== this.turn) return;
    Object.assign(this, { choices, cost });
    this.$("input").replaceChildren(...choices.map(({ index, name, kind, line, size }) => new Option(`${name ?? "line " + line}, ${THINGS[kind].is(count(size))}`, index)));
    this.$("choice").hidden = !choices.length;
    if (!cost && !choices.length) {
      this.say("Python can't read this code yet", "There's an error in it. Run it in Watch to see where.");
      return;
    }
    if (!choices.length) {
      this.say("Nothing here to make bigger", "This needs a list, some text, a graph or a number in the main part of the program, such as sort([5, 2, 9]). If your code is only functions, add a line that calls one.");
      return;
    }
    // Changing some inputs makes no difference, so look for one that does.
    for (const { index } of choices.slice(0, TRIED)) {
      if (!(await this.measure(code, index, turn))) return;
      if (this.found?.power > 0 && this.found.clear) return;
    }
    if (choices.length > 1) await this.measure(code, choices[0].index, turn);
  }

  reset() {
    this.point(null);
    this.points = [];
    this.found = null;
    this.draw();
    this.table();
  }

  /** Try every size of one input. False if something else has started since. */
  async measure(code, index, turn = (this.turn += 1)) {
    this.choice = this.choices.find((choice) => choice.index === index);
    this.$("input").value = index;
    this.reset();
    const end = await this.runner.grow(code, index, (point) => {
      if (turn !== this.turn) return;
      this.points.push(point);
      this.points.sort((a, b) => a.size - b.size);
      this.draw();
    });
    if (turn !== this.turn) return false;
    this.found = fit(this.points);
    this.conclude(end);
    this.draw(true);
    this.table();
    return true;
  }

  say(title, text, note = "") {
    this.$("title").textContent = title;
    this.$("text").textContent = text;
    this.$("note").textContent = note;
  }

  conclude({ why, problem } = {}) {
    const { found, points } = this;
    const { one, many } = THINGS[this.choice.kind];
    const what = this.choice.name ?? "it";
    if (problem) { this.say(problem.title, problem.explain); return; }
    if (!found) {
      const broke = why && !["size", "lines", "time"].includes(why);
      this.say("Too few sizes to tell", broke ? `The program stops with ${/^[AEIOU]/.test(why) ? "an" : "a"} ${why} when ${what} changes size, probably because another part of it has to match.` : "It runs too many lines, too soon, to see a pattern.");
      return;
    }
    const last = points.at(-1);
    if (!found.clear) { this.say("No clear pattern", `The number of lines jumps about as ${what} grows, so it depends on more than size.`); return; }
    if (found.power === 0) { this.say("It doesn't grow", `However big ${what} gets, it runs about ${count(last.lines)} ${last.lines === 1 ? "line" : "lines"}.`, this.beside()); return; }

    const twice = doubling(found, points);
    const each = one ? `Each extra ${one}` : `Each step up in ${what}`;
    const double = many ? `With twice as many ${many}, it runs` : `When ${what} doubles, it runs`;
    const times = +twice.toFixed(1);
    const text = found.name === "n!" ? `${each} multiplies the lines by more than the one before did.`
      : found.power >= 90 ? `${each} multiplies the lines by about ${+found.base.toFixed(1)}.`
      : found.power === 0.5 ? `${double} only about ${count(Math.max(1, found.a))} more ${found.a < 1.5 ? "line" : "lines"}.`
      : `${double} about ${times === 2 ? "twice" : `${twice < 9.5 ? times : Math.round(twice)} times`} as many lines.`;
    this.say(`Grows like ${pretty(found.name)}`, text, this.beside());
  }

  /** How that compares with the guess from reading the code. */
  beside() {
    const guess = this.cost?.time;
    const how = guess && compare(this.found, guess);
    if (!how) return "";
    const said = pretty(guess);
    if (how === "same") return `That matches the guess from reading the code: ${said}.`;
    if (how === "fewer") return `The guess from reading the code is higher: ${said}. A guess is for the worst case, and it counts work hidden inside one line, such as sorted() or a slice. This only counts lines.`;
    return `The guess from reading the code is lower: ${said}. Trust the measurement, as the guess never runs the code.`;
  }

  table() {
    const rows = this.points.map(({ size, lines }) => {
      const row = el("tr");
      row.append(el("td", "", count(size)), el("td", "", count(lines)));
      return row;
    });
    this.$("rows").replaceChildren(...rows);
    this.$("numbers").hidden = !rows.length;
    this.$("size-name").textContent = THINGS[this.choice?.kind]?.axis || this.choice?.name || "Size";
  }

  /** The plot is whole squares, so the paper's own lines are its gridlines. */
  draw(fresh = false) {
    const { svg, points } = this;
    svg.replaceChildren();
    this.scale = null;
    const wide = svg.clientWidth, high = svg.clientHeight;
    if (!points.length || wide < 200) return;
    const across = Math.floor((wide - LEFT - SQUARE) / (4 * SQUARE));
    const up = Math.floor((high - FOOT - SQUARE) / (2 * SQUARE));
    if (across < 1 || up < 1) return;
    const stepX = roundUp(points.at(-1).size / across), stepY = roundUp(Math.max(...points.map((p) => p.lines)) / up);
    const floor = SQUARE * (Math.floor((high - FOOT) / SQUARE));
    const x = (size) => LEFT + (size / stepX) * 4 * SQUARE;
    const y = (lines) => floor - (lines / stepY) * 2 * SQUARE;
    const right = LEFT + across * 4 * SQUARE, top = floor - up * 2 * SQUARE;
    this.scale = { x, y, floor, right, top };

    make("path", { d: `M${LEFT} ${top}V${floor}H${right}`, class: "axis" }, svg);
    for (let i = 0; i <= up; i++) make("text", { x: LEFT - 10, y: floor - i * 2 * SQUARE, class: "tick tick-y" }, svg, short(i * stepY));
    for (let i = 1; i <= across; i++) make("text", { x: LEFT + i * 4 * SQUARE, y: floor + 18, class: "tick" }, svg, short(i * stepX));
    make("text", { x: right, y: floor + 42, class: "axis-name axis-x" }, svg, THINGS[this.choice.kind].axis || this.choice.name);
    make("text", { x: LEFT + 10, y: top + 4, class: "axis-name" }, svg, "lines run");

    if (this.found?.clear) {
      const { a, b, at, name } = this.found;
      const last = points.at(-1);
      const curve = (f) => Array.from({ length: 97 }, (_, i) => points[0].size + ((last.size - points[0].size) * i) / 96).map((n, i) => `${i ? "L" : "M"}${x(n).toFixed(1)} ${Math.min(floor, Math.max(top - 6, y(f(n)))).toFixed(1)}`).join("");
      if (name !== "n" && name !== "1") {
        // A straight line to the same end, to show how much it bends.
        make("path", { d: `M${x(0)} ${y(b)}L${x(last.size)} ${y(a * at(last.size) + b)}`, class: "straight" }, svg);
        const half = last.size * 0.42;
        make("text", { x: x(half) + (this.found.power < 1 ? 12 : -10), y: y(b + ((a * at(last.size)) * half) / last.size) + (this.found.power < 1 ? 18 : -8), class: `straight-name${this.found.power < 1 ? " is-under" : ""}` }, svg, "straight line");
      }
      const shape = curve((n) => a * at(n) + b);
      make("path", { d: `${shape}V${floor}H${x(points[0].size)}Z`, class: "under" }, svg);
      const line = make("path", { d: shape, class: "curve", pathLength: 1 }, svg);
      if (fresh && !prefersStill()) line.animate({ strokeDasharray: ["0 1", "1 0"] }, { duration: 700, easing: "ease-out" });
    }
    for (const { size, lines } of points) make("circle", { cx: x(size), cy: y(lines), r: 5, class: "dot" }, svg);
    this.mark = make("path", { class: "crosshair" }, svg);
    svg.setAttribute("aria-label", `${count(points[0].size)} to ${count(points.at(-1).size)}: from ${count(points[0].lines)} to ${count(points.at(-1).lines)} lines run`);
  }

  /** Name the point nearest the pointer. */
  point(event) {
    const tip = this.$("tip");
    if (!event || !this.scale || !this.points.length) { tip.hidden = true; this.mark?.removeAttribute("d"); return; }
    const box = this.svg.getBoundingClientRect();
    const at = event.clientX - box.left;
    const { x, y, floor } = this.scale;
    const near = this.points.reduce((best, p) => (Math.abs(x(p.size) - at) < Math.abs(x(best.size) - at) ? p : best));
    this.mark.setAttribute("d", `M${x(near.size)} ${floor}V${y(near.lines)}`);
    const { many } = THINGS[this.choice.kind];
    tip.replaceChildren(el("b", "", `${count(near.lines)} lines`), ` ${many ? `for ${count(near.size)} ${many}` : `when ${this.choice.name} is ${count(near.size)}`}`);
    tip.hidden = false;
    const left = Math.min(box.width - tip.offsetWidth - 4, Math.max(4, x(near.size) - tip.offsetWidth / 2));
    tip.style.transform = `translate(${left}px, ${Math.max(0, y(near.lines) - tip.offsetHeight - 14)}px)`;
  }
}
