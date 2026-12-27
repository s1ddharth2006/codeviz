// The call stack, newest call on top, with each call's variables.

import { functionName } from "../blocks.js";
import { TIME } from "../motion.js";
import { show } from "../value.js";
import { badge, el, plural, setText } from "./dom.js";

export class Stack {
  constructor(list) {
    this.list = list;
    this.frames = new Map();
    this.hidden = el("li", "frame-hidden");
  }

  clear() {
    this.frames.clear();
    this.list.replaceChildren();
  }

  draw(trace, i, step, forward) {
    const now = trace.steps[i];
    const before = forward ? trace.steps[i - 1] : null;
    const wanted = new Set(now.stack.map((f) => f.id));

    const returned = before?.event === "return" && step.animate ? this.frames.get(before.stack.at(-1).id)?.result : null;
    const start = returned?.getBoundingClientRect();

    step.reflow(this.list, () => {
      for (const [id, frame] of this.frames) {
        if (wanted.has(id)) continue;
        this.frames.delete(id);
        if (step.animate) {
          // Hold its place on screen while the others close up.
          const { offsetTop, offsetWidth } = frame.root;
          frame.root.dataset.leaving = "";
          Object.assign(frame.root.style, { position: "absolute", top: `${offsetTop}px`, width: `${offsetWidth}px` });
          frame.root.setAttribute("aria-hidden", "true");
        }
        step.leave(frame.root, TIME.return, { x: 24 });
      }
      [...now.stack].reverse().forEach((data, position) => {
        let frame = this.frames.get(data.id);
        const isNew = !frame;
        if (isNew) frame = this.addFrame(data, trace.slots);
        const settled = [...this.list.children].filter((c) => !("leaving" in c.dataset) && c !== this.hidden);
        if (settled[position] !== frame.root) this.list.insertBefore(frame.root, settled[position] ?? null);
        this.fill(frame, data, now, position === 0, isNew, step);
        if (isNew) step.enter(frame.root, TIME.call, { y: -12 });
      });
      if (now.hidden) {
        setText(this.hidden, `${plural(now.hidden, "earlier call")} not shown`);
        this.list.insertBefore(this.hidden, this.list.lastElementChild);
      } else this.hidden.remove();
    });
    if (start && !wanted.has(before.stack.at(-1).id)) this.sendValue(show(before.value, before.heap), start, now, step);
  }

  addFrame(data, slots) {
    const root = el("li", slots.has(data.func) ? `frame slot-${slots.get(data.func)}` : "frame");
    const head = el("div", "frame-head");
    const line = el("span", "frame-line");
    head.append(badge(slots.get(data.func)), el("span", "frame-name", functionName(data.func)), line);
    const locals = el("div", "locals");
    root.append(head, locals);
    const frame = { root, head, line, locals, rows: new Map() };
    this.frames.set(data.id, frame);
    return frame;
  }

  fill(frame, data, now, isTop, isNew, step) {
    frame.root.classList.toggle("is-top", isTop);
    setText(frame.line, `line ${data.line}`);

    const rows = Object.entries(data.locals).map(([name, v]) => [name, name, show(v, now.heap)]);
    if (isTop && now.event === "await") setText(frame.line, `waiting on line ${data.line}`);
    const leaving = isTop && (now.event === "return" || now.event === "yield") && data.func !== "<module>";
    if (leaving) rows.push(["\0value", now.event === "yield" ? "yields" : "returns", show(now.value, now.heap)]);

    const keys = new Set(rows.map(([key]) => key));
    for (const [key, row] of frame.rows) {
      if (!keys.has(key)) { row.name.remove(); row.value.remove(); frame.rows.delete(key); }
    }
    for (const [i, [key, name, text]] of rows.entries()) {
      let row = frame.rows.get(key);
      const first = !row;
      if (first) {
        row = { name: el("span", "local-name", name), value: el("span", "local-value") };
        if (key === "\0value") row.value.classList.add("local-return");
        frame.rows.set(key, row);
      }
      if (row.text !== text) {
        row.value.textContent = row.text = text;
        row.value.title = text.length > 24 ? text : "";
        if (!isNew && key !== "\0value") step.flash(row.value);
      }
      // Keep Python's order, whichever step a variable was first drawn on.
      const here = frame.locals.children[i * 2];
      if (here !== row.name) {
        frame.locals.insertBefore(row.name, here ?? null);
        frame.locals.insertBefore(row.value, row.name.nextSibling);
      }
    }
    frame.result = leaving ? frame.rows.get("\0value").value : null;
  }

  /** The returned value travels down to the call that asked for it. */
  sendValue(text, start, now, step) {
    const caller = this.frames.get(now.stack.at(-1).id).root;
    const list = this.list.getBoundingClientRect();
    // offsetTop is where the box will end up, even while it's still gliding there.
    const end = { left: list.left, top: list.top + caller.offsetTop };
    const chip = el("span", "value-chip", text);
    chip.setAttribute("aria-hidden", "true");
    document.body.append(chip);
    step.run((p) => {
      const x = start.left + (end.left + 12 - start.left) * p;
      const y = start.top + (end.top + 4 - start.top) * p;
      window.gsap.set(chip, { x, y, opacity: p < 0.7 ? 1 : (1 - p) / 0.3 });
    }, TIME.return, () => chip.remove());
  }
}
