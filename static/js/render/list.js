// Linked lists: a value beside a link compartment, the way textbooks draw them.

import { isRef } from "../value.js";
import { SQUARE, el, plural, setText, squares } from "./dom.js";
import { NodeFigure } from "./nodes.js";

const LINK = SQUARE;
const GAP = 2 * SQUARE;
const HEIGHT = 2 * SQUARE;
const LABEL = SQUARE;
const BELOW = 2 * SQUARE; // room under a row for links that go backwards
const BELOW_DOUBLE = 3 * SQUARE;

export class ListFigure extends NodeFigure {
  constructor() {
    super("fig-list");
    this.arrows = true;
    this.nodeHeight = HEIGHT;
  }

  update(figure, step, width) {
    const { lanes, heap, links, back, labelRows, textLength, refs } = figure;
    this.back = back;
    this.valueWidth = Math.max(2 * SQUARE, squares(Math.min(textLength, 12) * 9.6 + 18));
    this.nodeWidth = this.valueWidth + LINK * (back ? 2 : 1);
    const pitch = this.nodeWidth + GAP;
    const columns = Math.max(1, Math.floor((width + GAP) / pitch));
    const top = labelRows * LABEL;
    const rowHeight = top + HEIGHT + (back ? BELOW_DOUBLE : BELOW);

    const spots = new Map();
    let row = 0;
    let widest = 0;
    for (const lane of lanes) {
      lane.forEach((ref, i) => {
        const column = i % columns;
        widest = Math.max(widest, column + 1);
        spots.set(ref, { x: column * pitch, y: (row + Math.floor(i / columns)) * rowHeight + top });
      });
      row += Math.ceil(lane.length / columns);
    }
    this.link = links[0];
    this.pitch = pitch;
    this.spots = spots;
    const edgesBy = (attr, sign) => refs.flatMap((ref) => {
      const v = heap[ref].attrs[attr];
      return isRef(v ?? null) && spots.has(v.ref) ? [{ key: `${ref}${sign}${v.ref}`, from: ref, to: v.ref, back: sign === "<" }] : [];
    });
    const edges = [...edgesBy(this.link, ">"), ...(back ? edgesBy(back, "<") : [])];
    this.draw(figure, spots, edges, { width: widest * pitch, height: row * rowHeight }, step);
    setText(this.type, `${back ? "doubly linked list" : "linked list"}, ${plural(refs.length, "node")}${back ? `. Dashed: ${back}` : ""}`);
  }

  buildNode() {
    const root = el("div", "node");
    const label = el("span", "node-text");
    const link = el("span", "node-link");
    const backLink = this.back ? el("span", "node-link node-back") : null;
    root.append(...[backLink, label, link].filter(Boolean));
    return { root, label, link, backLink, text: "" };
  }

  dressNode(node, entry) {
    for (const [element, attr] of [[node.link, this.link], [node.backLink, this.back]]) {
      if (!element) continue;
      const v = entry.attrs[attr];
      element.classList.toggle("is-none", v === null);
      element.classList.toggle("is-unset", v === undefined);
    }
  }

  /** The middle of a node's value, across. */
  middle(x) { return x + (this.back ? LINK : 0) + this.valueWidth / 2; }

  labelSpot({ x, y }, nth, name) {
    return { x: this.middle(x) - Math.min(name.length * 3.9 + 7, this.middle(0)), y: y - LABEL * (nth + 1) + 1 };
  }

  path({ from, to, back }, a, b) {
    const w = this.nodeWidth;
    const target = this.spots.get(to);
    const origin = this.spots.get(from);
    const sameRow = target.y === origin.y;
    // Between neighbours, next runs along the top and prev comes back below it.
    const out = back ? a.x + LINK / 2 : a.x + w - LINK / 2;
    const lane = !this.back ? HEIGHT / 2 : back ? HEIGHT - 13 : 13;
    if (sameRow && target.x - origin.x === (back ? -this.pitch : this.pitch)) {
      const end = { x: back ? b.x + w + 1 : b.x - 1, y: b.y + lane };
      return { d: `M${out} ${a.y + lane}L${end.x} ${end.y}`, end, angle: back ? 180 : 0 };
    }
    const into = this.middle(b.x) + (this.back ? (back ? -8 : 8) : 0);
    if (sameRow) {
      const start = { x: out, y: a.y + HEIGHT };
      const end = { x: into, y: b.y + HEIGHT + 1 };
      const drop = Math.min(BELOW - 6, 20 + (Math.abs(end.x - start.x) / this.pitch) * 5) * (back ? 2 : 1.3);
      return { d: `M${start.x} ${start.y}C${start.x} ${start.y + drop} ${end.x} ${end.y + drop} ${end.x} ${end.y}`, end, angle: -90 };
    }
    const down = target.y > origin.y;
    const start = { x: out, y: down ? a.y + HEIGHT : a.y };
    const end = { x: into, y: down ? b.y - 1 : b.y + HEIGHT + 1 };
    const bend = (end.y - start.y) / 2;
    return { d: `M${start.x} ${start.y}C${start.x} ${start.y + bend} ${end.x} ${end.y - bend} ${end.x} ${end.y}`, end, angle: down ? 90 : -90 };
  }
}
