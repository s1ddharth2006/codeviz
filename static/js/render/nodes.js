// Shared by linked lists, trees, graphs and heaps: boxes joined by lines, with name labels.
// Nodes are keyed by object, so the same node is always the same element.

import { TIME } from "../motion.js";
import { clip, isRef, nodeLabel, show } from "../value.js";
import { el, frame, setText } from "./dom.js";

const NS = "http://www.w3.org/2000/svg";
const svg = (name) => document.createElementNS(NS, name);

export class NodeFigure {
  constructor(className) {
    Object.assign(this, frame(`fig-graph ${className}`));
    this.svg = svg("svg");
    this.svg.setAttribute("class", "edges");
    this.body.append(this.svg);
    this.nodes = new Map();
    this.edges = new Map();
    this.labels = new Map();
  }

  /**
   * Draw `spots` (ref -> {x, y}) and `edges` ({key, from, to}).
   * Subclasses supply `path(edge, a, b)`, `buildNode` and `labelSpot`.
   */
  draw(figure, spots, edges, size, step) {
    const { heap, active, labels } = figure;
    this.body.style.width = `${size.width}px`;
    this.body.style.height = `${size.height}px`;
    this.svg.setAttribute("width", size.width);
    this.svg.setAttribute("height", size.height);

    for (const [ref, node] of this.nodes) {
      if (!spots.has(ref)) { this.nodes.delete(ref); step.leave(node.root, TIME.line); }
    }
    const moving = [];
    for (const [ref, spot] of spots) {
      let node = this.nodes.get(ref);
      const text = clip(figure.texts?.get(ref) ?? nodeLabel(heap[ref], figure.many), 12);
      if (!node) {
        node = { ...this.buildNode(), at: { ...spot } };
        this.nodes.set(ref, node);
        this.body.append(node.root);
        window.gsap.set(node.root, spot);
        step.enter(node.root, TIME.link, { scale: 0.5 });
      } else {
        if (node.text !== text && node.text !== "") step.flash(node.root, node.label);
        if (node.at.x !== spot.x || node.at.y !== spot.y) moving.push({ node, from: { ...node.at }, to: spot });
      }
      if (node.text !== text) node.label.textContent = node.text = text;
      node.root.style.width = `${this.nodeWidth}px`;
      node.root.style.height = `${this.nodeHeight}px`;
      node.root.classList.toggle("is-active", active.has(ref));
      node.root._y = spot.y; // where it's going, for the canvas to scroll to
      this.dressNode?.(node, heap[ref], ref);
    }

    const wanted = new Set(edges.map((edge) => edge.key));
    for (const [key, edge] of this.edges) if (!wanted.has(key)) { this.edges.delete(key); step.leave(edge.group, TIME.line); }
    const added = [];
    for (const edge of edges) {
      if (this.edges.has(edge.key)) {
        const item = this.edges.get(edge.key);
        item.edge = edge;
        if (item.label) setText(item.label, clip(edge.text ?? "", 10));
        continue;
      }
      const group = svg("g");
      const line = svg("path");
      if (edge.back) group.setAttribute("class", "is-back");
      else line.setAttribute("pathLength", "1");
      group.append(line);
      this.svg.append(group);
      const item = { edge, group, line };
      if (edge.arrow ?? this.arrows) {
        item.arrow = svg("path");
        item.arrow.setAttribute("class", "arrow");
        item.arrow.setAttribute("d", "M0 0L-9.5 -5.2Q-7.4 0 -9.5 5.2Z");
        group.append(item.arrow);
      }
      if (edge.text !== undefined && edge.text !== null) {
        item.label = svg("text");
        setText(item.label, clip(edge.text, 10));
        group.append(item.label);
      }
      this.edges.set(edge.key, item);
      added.push(item);
    }

    const route = () => {
      for (const { edge, line, arrow, label } of this.edges.values()) {
        const { d, end, angle, mid } = this.path(edge, this.nodes.get(edge.from)?.at, this.nodes.get(edge.to)?.at);
        label?.setAttribute("x", mid.x);
        label?.setAttribute("y", mid.y);
        line.setAttribute("d", d);
        arrow?.setAttribute("transform", `translate(${end.x} ${end.y}) rotate(${angle})`);
      }
    };
    if (moving.length) {
      step.run((p) => {
        for (const { node, from, to } of moving) {
          node.at = { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p };
          window.gsap.set(node.root, node.at);
        }
        route();
      }, TIME.swap);
    } else {
      route();
    }

    // A new link draws itself, and gets its arrowhead when it arrives.
    for (const { edge, group, line, arrow } of added) {
      if (!step.animate) continue;
      step.run((p) => {
        if (edge.back) { group.style.opacity = p < 1 ? p : ""; return; } // already dashed, so it fades in
        line.style.strokeDasharray = p < 1 ? `${p} 1` : "";
        if (arrow) arrow.style.opacity = p < 1 ? 0 : 1;
      }, TIME.link);
    }

    this.drawLabels(labels, spots, step);
    setText(this.name, figure.name);
    this.body.setAttribute("role", "img");
    this.body.setAttribute("aria-label", this.describe(figure));
  }

  drawLabels(labels, spots, step) {
    const names = new Set(labels.map((label) => label.name));
    for (const [name, element] of this.labels) {
      if (!names.has(name)) { this.labels.delete(name); step.leave(element, TIME.line); }
    }
    const counts = {};
    for (const { name, ref } of labels) {
      const nth = (counts[ref] = (counts[ref] ?? -1) + 1);
      let element = this.labels.get(name);
      const isNew = !element;
      if (isNew) {
        element = el("span", `pointer pointer-node${this.boxedLabels ? " pointer-boxed" : ""}`, name);
        this.labels.set(name, element);
        this.body.append(element);
      }
      const { x, y } = this.labelSpot(spots.get(ref), nth, name, ref);
      step.move(element, x, y);
      if (isNew) step.enter(element, TIME.pointer);
    }
  }

  /** Under the node, for pictures with no clear space beside one. */
  spotBelow({ x, y }, nth, name) {
    return { x: x + this.nodeWidth / 2 - name.length * 3.9 - 7, y: y + this.nodeHeight + 3 + nth * 20 };
  }

  /** One line of text per node, for screen readers. */
  describe({ refs, heap, links, back, labels, children }) {
    return refs.map((ref) => {
      const names = labels.filter((label) => label.ref === ref).map((label) => label.name);
      const joined = children ? [`children ${children.get(ref).map(({ to }) => show({ ref: to }, heap)).join(", ") || "none"}`] : [...links, back].filter(Boolean).map((link) => {
        const v = heap[ref].attrs[link];
        return v === undefined ? null : `${link} ${isRef(v) ? show(v, heap) : "None"}`;
      }).filter(Boolean);
      return `${show({ ref }, heap)}${names.length ? ` (${names.join(", ")})` : ""}: ${joined.join(", ")}`;
    }).join(". ");
  }
}
