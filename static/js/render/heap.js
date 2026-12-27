// A heap drawn as the tree it stands for, under its usual list. The item at
// position i has its children at 2i + 1 and 2i + 2.

import { matchByValue } from "../diff.js";
import { heapSpot } from "../layout.js";
import { show } from "../value.js";
import { el, plural, setText } from "./dom.js";
import { NodeFigure } from "./nodes.js";

const SHOWN = 31;
const SIZE = 48;
const LEVEL = 76;

export class HeapFigure extends NodeFigure {
  constructor() {
    super("fig-heap");
    this.nodeHeight = SIZE;
    this.boxedLabels = true;
    this.items = [];
    this.ids = [];
    this.nextId = 1;
  }

  update(figure, step) {
    const { entry, heap, info, pointers, active, name } = figure;
    const items = entry.items.slice(0, SHOWN);
    const ids = matchByValue(this.items, items).map((from) => (from === -1 ? `n${this.nextId++}` : this.ids[from]));
    this.items = items;
    this.ids = ids;

    this.nodeWidth = Math.max(SIZE, Math.ceil(Math.min(info.text, 12) * 9.6) + 16);
    const levels = Math.floor(Math.log2(Math.min(info.length, SHOWN))) + 1;
    const unit = (this.nodeWidth + 12) / 2;
    this.slots = items.map((_, i) => {
      const { column, depth } = heapSpot(i, levels);
      return { x: column * unit, y: depth * LEVEL };
    });

    // Lines join positions and stay put. The items move between them.
    const edges = items.slice(1).map((_, i) => ({ key: `slot ${i + 1}`, from: (i - (i % 2)) / 2, to: i + 1 }));
    this.draw({
      ...figure,
      texts: new Map(ids.map((id, i) => [id, show(items[i], heap, 1, 3)])),
      labels: pointers.filter((p) => p.index >= 0 && p.index < ids.length).map((p) => ({ name: p.name, ref: ids[p.index] })),
      active: new Set([...active].map((i) => ids[i])),
    }, new Map(ids.map((id, i) => [id, this.slots[i]])), edges, {
      width: (2 ** levels - 2) * unit + this.nodeWidth,
      height: (levels - 1) * LEVEL + SIZE + 18,
    }, step);

    const size = entry.items.length + (entry.more ?? 0);
    setText(this.name, name);
    setText(this.type, `heap, ${plural(size, "item")}${size > SHOWN ? ` (first ${SHOWN} shown)` : ""}`);
  }

  buildNode() {
    const root = el("div", "node node-round");
    const label = el("span", "node-text");
    root.append(label);
    return { root, label, text: "" };
  }

  labelSpot(spot, nth, name) {
    return this.spotBelow(spot, nth, name);
  }

  path({ from, to }) {
    const start = { x: this.slots[from].x + this.nodeWidth / 2, y: this.slots[from].y + SIZE };
    const end = { x: this.slots[to].x + this.nodeWidth / 2, y: this.slots[to].y };
    return { d: `M${start.x} ${start.y}L${end.x} ${end.y}`, end, angle: 0 };
  }

  describe({ texts }) {
    const text = [...texts.values()];
    return text.map((item, i) => {
      const kids = [2 * i + 1, 2 * i + 2].filter((k) => k < text.length).map((k) => text[k]);
      return `${item}: ${kids.length ? `above ${kids.join(" and ")}` : "at the bottom"}`;
    }).join(". ");
  }
}
