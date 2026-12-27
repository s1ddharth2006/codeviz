// Trees. In a binary tree every left child sits left of its parent; with more
// children, a parent sits above the middle of them.

import { spreadLayout, treeLayout } from "../layout.js";
import { isRef } from "../value.js";
import { el, plural, setText } from "./dom.js";
import { NodeFigure } from "./nodes.js";

const SIZE = 40;
const LEVEL = 64;

export class TreeFigure extends NodeFigure {
  constructor() {
    super("fig-tree");
    this.nodeHeight = SIZE;
  }

  update(figure, step) {
    const { refs, heap, links, textLength, labels, children } = figure;
    this.boxedLabels = Boolean(children);
    // Letters and numbers on the lines need room below a node's label.
    const written = children && [...children.values()].flat().some(({ text }) => text !== null);
    const level = written ? 92 : children ? 76 : LEVEL;
    this.midway = written ? 0.68 : 0.5;
    this.nodeWidth = Math.max(SIZE, Math.ceil(Math.min(textLength, 12) * 8.5) + 16);
    // In a binary tree, nodes on one level are never in neighbouring columns.
    const pitch = children ? this.nodeWidth + 14 : Math.max(48, this.nodeWidth * 0.7 + 16);
    const layout = children ? spreadLayout(refs, (ref) => children.get(ref).map(({ to }) => to)) : treeLayout(refs, heap, links);
    const spots = new Map();
    for (const [ref, { column, depth }] of layout.spots) spots.set(ref, { x: column * pitch, y: depth * level });

    const edges = children ? refs.flatMap((ref) => children.get(ref).map(({ to, text }) => ({ key: `${ref}>${to}`, from: ref, to, text }))) : refs.flatMap((ref) =>
      links.flatMap((link) => {
        const v = heap[ref].attrs[link];
        return isRef(v) && spots.has(v.ref) && v.ref !== ref ? [{ key: `${ref}.${link}>${v.ref}`, from: ref, to: v.ref }] : [];
      }),
    );
    const longest = Math.max(0, ...labels.map((label) => label.name.length)) * 7.3 + 8;
    this.draw(figure, spots, edges, {
      width: (layout.columns - 1) * pitch + this.nodeWidth + longest,
      height: (layout.depth - 1) * level + SIZE + (children ? 20 : 4),
    }, step);
    setText(this.type, `${children ? "tree" : "binary tree"}, ${plural(refs.length, "node")}`);
  }

  buildNode() {
    const root = el("div", "node node-round");
    const label = el("span", "node-text");
    root.append(label);
    return { root, label, text: "" };
  }

  labelSpot(spot, nth, name) {
    if (this.boxedLabels) return this.spotBelow(spot, nth, name);
    const { x, y } = spot;
    return { x: x + this.nodeWidth + 5, y: y + 4 + nth * 15 };
  }

  path(_, a, b) {
    const half = this.nodeWidth / 2;
    const start = { x: a.x + half, y: a.y + SIZE };
    const end = { x: b.x + half, y: b.y };
    return { d: `M${start.x} ${start.y}L${end.x} ${end.y}`, end, angle: 0, mid: { x: start.x + (end.x - start.x) * this.midway, y: start.y + (end.y - start.y) * this.midway } };
  }
}
