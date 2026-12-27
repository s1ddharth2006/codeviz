// Dictionaries, sets and plain objects as a run of entries.

import { TIME } from "../motion.js";
import { show } from "../value.js";
import { el, frame, plural, setText, squares } from "./dom.js";

export class MapFigure {
  constructor() {
    Object.assign(this, frame("fig-map"));
    this.list = el("div", "entries");
    this.none = el("p", "fig-none", "Empty");
    this.body.append(this.list, this.none);
    this.entries = new Map();
  }

  rows({ entry, heap }) {
    const text = (v) => show(v, heap, 1, 8);
    if (entry.type === "object") return Object.entries(entry.attrs).map(([k, v]) => [k, k, text(v)]);
    if (entry.type === "dict") return entry.items.map(([k, v]) => [JSON.stringify(k), text(k), text(v)]);
    return entry.items.map((v) => [JSON.stringify(v), null, text(v)]);
  }

  update(figure, step) {
    const { entry, name, active } = figure;
    const rows = this.rows(figure);
    const keys = new Set(rows.map(([key]) => key));
    for (const [key, item] of this.entries) if (!keys.has(key)) { item.root.remove(); this.entries.delete(key); }

    rows.forEach(([key, label, value], i) => {
      let item = this.entries.get(key);
      const isNew = !item;
      if (isNew) {
        item = { root: el("div", "entry"), value: el("span", "entry-value") };
        if (label !== null) item.root.append(el("span", "entry-key", label));
        item.root.append(item.value);
        this.entries.set(key, item);
      }
      if (this.list.children[i] !== item.root) this.list.insertBefore(item.root, this.list.children[i] ?? null);
      if (item.text !== value) {
        item.value.textContent = item.text = value;
        item.root.title = value.length > 28 ? value : "";
        item.root.style.width = `${squares(Math.min(28, Math.max(value.length, String(label ?? "").length)) * 8.4 + 20) - 4}px`;
        if (!isNew) step.flash(item.root, item.value);
      }
      item.root.classList.toggle("is-active", active.has(i));
      if (isNew) step.enter(item.root, TIME.call, { scale: 0.8 });
    });

    this.none.hidden = rows.length > 0;
    setText(this.name, name);
    const size = rows.length + (entry.more ?? 0);
    setText(this.type, entry.type === "object" ? entry.class : `${entry.type}, ${plural(size, entry.type === "dict" ? "key" : "item")}`);
  }
}
