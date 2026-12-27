// Graphs. A link both ways is a plain line, a link one way has an arrow, and
// nodes the program has marked as visited are shaded.

import { el, plural, setText } from "./dom.js";
import { NodeFigure } from "./nodes.js";

const RADIUS = 20;

export class GraphFigure extends NodeFigure {
  constructor() {
    super("fig-network");
    this.nodeHeight = RADIUS * 2;
    this.boxedLabels = true;
  }

  update(figure, step) {
    const { texts, edges, layout, seen } = figure;
    this.nodeWidth = layout.nodeWidth;
    this.seen = seen?.ids ?? new Set();
    this.sides = layout.sides;
    const spots = new Map([...texts.keys()].map((id) => [id, layout.spots.get(id) ?? { x: 0, y: 0 }]));
    this.draw(figure, spots, edges, layout, step);
    const marked = seen ? `. Shaded: in ${seen.name}` : "";
    setText(this.type, `graph, ${plural(texts.size, "node")}, ${plural(edges.length, "link")}${marked}`);
  }

  buildNode() {
    const root = el("div", "node node-round");
    const label = el("span", "node-text");
    root.append(label);
    return { root, label, text: "" };
  }

  dressNode(node, _, id) {
    node.root.classList.toggle("is-seen", this.seen.has(id));
  }

  labelSpot(spot, nth, name, id) {
    const side = this.sides.get(id);
    if (side === "right") return { x: spot.x + this.nodeWidth + 2, y: spot.y + 13 + nth * 15 };
    const below = this.spotBelow(spot, nth, name);
    return side === "above" ? { x: below.x, y: spot.y - 16 - nth * 15 } : below;
  }

  /** How far a node's outline is from its centre, in the direction (ux, uy). */
  reach(ux, uy) {
    const flat = this.nodeWidth / 2 - RADIUS; // half the straight part of a long node
    const up = uy ? RADIUS / Math.abs(uy) : Infinity;
    if (Math.abs(ux) * up <= flat) return up;
    return flat * Math.abs(ux) + Math.sqrt(Math.max(0, RADIUS ** 2 - (flat * uy) ** 2));
  }

  path({ loop, bend }, a, b) {
    const from = { x: a.x + this.nodeWidth / 2, y: a.y + RADIUS };
    const to = { x: b.x + this.nodeWidth / 2, y: b.y + RADIUS };
    if (loop) {
      const y = from.y - RADIUS + 2;
      const end = { x: from.x + 9, y };
      return { d: `M${from.x - 9} ${y}C${from.x - 26} ${y - 30} ${from.x + 26} ${y - 30} ${end.x} ${end.y}`, end, angle: 118, mid: { x: from.x, y: y - 22 } };
    }
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const ux = (to.x - from.x) / length;
    const uy = (to.y - from.y) / length;
    // Two links with different weights bow apart, one each side.
    const side = bend ? 26 : 0;
    const middle = { x: (from.x + to.x) / 2 - uy * side, y: (from.y + to.y) / 2 + ux * side };
    const trim = (centre) => {
      const far = Math.hypot(middle.x - centre.x, middle.y - centre.y) || 1;
      const x = (middle.x - centre.x) / far;
      const y = (middle.y - centre.y) / far;
      const r = this.reach(x, y);
      return { x: centre.x + x * r, y: centre.y + y * r };
    };
    const start = trim(from);
    const end = trim(to);
    return {
      d: `M${start.x} ${start.y}Q${middle.x} ${middle.y} ${end.x} ${end.y}`,
      end,
      angle: (Math.atan2(end.y - middle.y, end.x - middle.x) * 180) / Math.PI,
      mid: { x: (from.x + to.x) / 2 - uy * side * 0.55, y: (from.y + to.y) / 2 + ux * side * 0.55 },
    };
  }

  describe({ texts, edges, labels }) {
    return [...texts].map(([id, text]) => {
      const names = labels.filter((label) => label.ref === id).map((label) => label.name);
      const near = edges.flatMap((e) => (e.from === id ? [texts.get(e.to)] : e.to === id && !e.arrow ? [texts.get(e.from)] : []));
      const notes = [...names, ...(this.seen.has(id) ? ["visited"] : [])];
      return `${text}${notes.length ? ` (${notes.join(", ")})` : ""}: links to ${near.join(", ") || "nothing"}`;
    }).join(". ");
  }
}
