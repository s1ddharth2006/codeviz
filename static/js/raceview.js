// The Race view: two programs on the same numbers, a line of each at a time.

import { pretty } from "./cost.js";
import { EXAMPLES } from "./examples.js";
import { KINDS, kindOf, laneFrames, makeNumbers, verdict, withNumbers } from "./racing.js";
import { el } from "./render/dom.js";
import { sceneAt } from "./scene.js";
import { Strip } from "./strip.js";
import { buildTrace } from "./trace.js";

const MINE = "mine";
const SECONDS = 12; // how long the slower one takes, at 1x
const example = (id) => EXAMPLES.find((e) => e.id === id);
const count = (n) => n.toLocaleString("en-GB");

class Lane {
  constructor(root, onPick) {
    const get = (name) => root.querySelector(`.${name}`);
    Object.assign(this, { root, pick: get("lane-pick"), cost: get("lane-cost"), count: get("lane-count"), state: get("lane-state"), bars: get("bars"), rest: get("bars-rest"), needle: get("needle") });
    this.strip = new Strip(get("strip-run"), this.needle, { first: 0 });
    this.pick.addEventListener("change", onPick);
  }

  get title() { return this.pick.value === MINE ? "Your code" : example(this.pick.value).title; }

  /** Get ready to run from the start, or say why it can't. */
  load({ frames, trace, problem }, numbers, longest) {
    Object.assign(this, { frames, trace, problem, numbers, index: -1, seen: new Set() });
    this.total = Math.max(0, frames.length - 1); // lines. The last frame is how it ends.
    this.cut = trace.skipped > 0;
    this.root.classList.remove("is-first");
    this.bars.replaceChildren(...numbers.map(() => el("div", "bar")));
    this.bars.classList.toggle("is-tight", numbers.length > 24);
    this.highest = Math.max(...numbers, 1);
    this.rest.replaceChildren();
    if (this.total > 1) this.strip.load({ ...trace, steps: frames.map((frame) => frame.step) }, { longest: longest + 1 });
    else this.strip.clear();
    this.show(0);
    if (problem) this.state.textContent = problem;
  }

  show(index) {
    if (!this.total) { this.paint(this.numbers, new Set(), []); this.count.textContent = "0"; return; }
    const at = Math.min(index, this.total);
    if (at === this.index) return;
    this.index = at;
    const { step, main, start, wrote, others, done } = this.frames[at];
    const figure = sceneAt({ ...this.trace, steps: [step] }, 0).find((f) => f.kind === "array" && f.ref === start);
    const active = new Set(done ? [] : figure?.active ?? []);
    if (wrote) for (let i = wrote.from; i < wrote.to; i++) active.add(i);
    active.forEach((i) => this.seen.add(i));
    this.paint(main, active, others);
    this.count.textContent = `${count(at)}${done && this.cut ? "+" : ""}`;
    this.state.textContent = done ? (this.cut ? "Still going" : "Finished") : `Line ${step.line}`;
    this.strip.setIndex(at);
  }

  paint(main, active, others) {
    const searching = kindOf(this.pick.value) === "search";
    [...this.bars.children].forEach((bar, i) => {
      bar.style.height = `${(main[i] / this.highest) * 100}%`;
      bar.dataset.value = main[i];
      bar.className = `bar${active.has(i) ? " is-active" : searching && this.seen.has(i) ? " is-seen" : ""}`;
    });
    const wanted = others.slice(0, 4);
    while (this.rest.children.length > wanted.length) this.rest.lastChild.remove();
    wanted.forEach(({ name, items }, k) => {
      const group = this.rest.children[k] ?? this.rest.appendChild(el("div", "bar-group"));
      if (!group.children.length) group.append(el("div", "bar-row"), el("span", "bar-name"));
      const [row, label] = group.children;
      while (row.children.length > items.length) row.lastChild.remove();
      while (row.children.length < items.length) row.append(el("div", "bar"));
      const top = Math.max(this.highest, ...items);
      items.forEach((value, i) => { row.children[i].style.height = `${Math.max(4, (value / top) * 100)}%`; });
      if (label.textContent !== name) label.textContent = name;
    });
  }
}

export class Race {
  /** `trace(code)` runs a program. `mine()` gives the visitor's own code. */
  constructor(root, { trace, mine }) {
    Object.assign(this, { root, trace, mine, seed: 7, speed: 1, playing: false, clock: 0 });
    this.$ = (name) => root.querySelector(`#race-${name}`);
    this.lanes = [...root.querySelectorAll(".lane")].map((lane, i) => new Lane(lane, () => this.changed(i)));
    this.$("shape").addEventListener("change", () => this.prepare());
    this.$("size").addEventListener("change", () => this.prepare());
    this.$("speed").addEventListener("change", ({ target }) => {
      this.speed = Number(target.value);
      if (!target.matches(":focus-visible")) this.$("go").focus({ preventScroll: true });
    });
    this.$("new").addEventListener("click", () => { this.seed = Math.floor(Math.random() * 2 ** 31); this.prepare(); });
    this.$("go").addEventListener("click", () => this.toggle());
  }

  /** Show the view. The first time, line up bubble sort and merge sort. */
  open() {
    const chosen = this.lanes.map((lane) => lane.pick.value);
    this.list();
    this.lanes.forEach(({ pick }, i) => {
      pick.value = chosen[i];
      // The visitor's code may have lost its list since it was picked.
      if (!pick.value || pick.selectedOptions[0].disabled) pick.value = ["bubble-sort", "merge-sort"][i];
    });
    this.setKind();
    return this.prepare();
  }

  close() { this.pause(); }

  list() {
    for (const { pick } of this.lanes) {
      const groups = Object.values(KINDS).map(({ title, ids }) => {
        const group = Object.assign(document.createElement("optgroup"), { label: title });
        group.append(...ids.map((id) => new Option(example(id).title, id)));
        return group;
      });
      const own = Object.assign(document.createElement("optgroup"), { label: "Custom code" });
      const code = this.mine();
      const fits = Boolean(code && withNumbers(code, [1, 2]));
      own.append(Object.assign(new Option(fits ? "Your code" : "Your code (it needs a list of numbers to sort)", MINE), { disabled: !fits }));
      pick.replaceChildren(own, ...groups);
    }
  }

  changed(i) {
    const [one, other] = [this.lanes[i], this.lanes[1 - i]];
    // A search can't race a sort.
    if (kindOf(one.pick.value) !== kindOf(other.pick.value)) {
      other.pick.value = KINDS[kindOf(one.pick.value)].ids.find((id) => id !== one.pick.value);
    }
    this.setKind();
    this.prepare();
  }

  setKind() {
    const name = kindOf(this.lanes[0].pick.value);
    if (name === this.kind) return;
    this.kind = name;
    const { shapes, sizes, size } = KINDS[name];
    this.$("shape").replaceChildren(...Object.entries(shapes).map(([value, text]) => new Option(text, value)));
    this.$("shape-label").textContent = name === "search" ? "The number is" : "Numbers";
    this.$("size").replaceChildren(...sizes.map((n) => new Option(String(n), n, n === size, n === size)));
  }

  /** Run both programs, out of sight, and line them up at the start. */
  async prepare() {
    this.pause();
    const turn = (this.turn = (this.turn ?? 0) + 1);
    const { numbers, target } = makeNumbers(this.$("shape").value, Number(this.$("size").value), this.seed);
    this.$("result").textContent = target === undefined ? "" : `Looking for ${target}.`;
    this.$("go").disabled = true;
    const runs = [];
    for (const lane of this.lanes) {
      const own = lane.pick.value === MINE;
      const code = withNumbers(own ? this.mine() : example(lane.pick.value).code, numbers, own ? undefined : target);
      const result = await this.trace(code);
      if (turn !== this.turn) return; // something else was picked meanwhile
      const trace = buildTrace(result);
      const problem = result.needs ? "It asks for input, so it can't race" : result.error ? result.error.title : null;
      lane.cost.textContent = pretty(own ? result.cost?.time ?? "" : example(lane.pick.value).time);
      runs.push({ trace, problem, frames: laneFrames(trace, numbers) });
    }
    const longest = Math.max(1, ...runs.map((run) => run.frames.length - 1));
    this.lanes.forEach((lane, i) => lane.load(runs[i], numbers, longest));
    Object.assign(this, { clock: 0, longest, ready: runs.every((run) => !run.problem && run.frames.length > 1) });
    this.$("go").disabled = !this.ready;
    this.label();
  }

  label() {
    this.$("go").textContent = this.playing ? "Pause" : this.clock >= this.longest ? "Again" : this.clock ? "Carry on" : "Start";
    this.$("go").classList.toggle("is-going", this.playing);
  }

  toggle() { this.playing ? this.pause() : this.start(); }

  start() {
    if (!this.ready) return;
    if (this.clock >= this.longest) {
      this.clock = 0;
      for (const lane of this.lanes) { lane.seen.clear(); lane.root.classList.remove("is-first"); lane.index = -1; }
    }
    this.playing = true;
    this.label();
    let last = performance.now();
    const tick = (now) => {
      if (!this.playing) return;
      this.clock += (Math.min(100, Math.max(0, now - last)) / 1000) * (Math.max(20, this.longest) / SECONDS) * this.speed;
      last = now;
      const at = Math.floor(this.clock);
      for (const lane of this.lanes) lane.show(at);
      const first = this.lanes.filter((lane) => at >= lane.total && !lane.cut);
      if (first.length === 1) first[0].root.classList.add("is-first");
      if (at >= this.longest) this.finish();
      else this.timer = requestAnimationFrame(tick);
    };
    this.timer = requestAnimationFrame(tick);
  }

  pause() {
    cancelAnimationFrame(this.timer);
    this.playing = false;
    if (this.longest) this.label();
  }

  finish() {
    this.clock = this.longest;
    this.pause();
    this.$("result").textContent = verdict(...this.lanes);
  }
}
