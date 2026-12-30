// Keeps one figure on the canvas for each thing worth drawing.

import { sceneAt } from "../scene.js";
import { ArrayFigure, GridFigure } from "./array.js";
import { el, topIn } from "./dom.js";
import { GraphFigure } from "./graph.js";
import { HeapFigure } from "./heap.js";
import { ListFigure } from "./list.js";
import { MapFigure } from "./map.js";
import { TreeFigure } from "./tree.js";

const KINDS = { array: ArrayFigure, grid: GridFigure, map: MapFigure, list: ListFigure, tree: TreeFigure, graph: GraphFigure, heap: HeapFigure };

export class Canvas {
  constructor(host) {
    this.covered = 0; // pixels at the bottom with something floating over them
    this.host = host;
    this.empty = el("p", "canvas-empty");
    this.figures = new Map();
  }

  get width() {
    const style = getComputedStyle(this.host);
    return this.host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  }

  clear(message = "") {
    this.figures.clear();
    this.host.replaceChildren();
    if (message) {
      this.empty.textContent = message;
      this.host.append(this.empty);
    }
  }

  draw(trace, i, step) {
    const scene = sceneAt(trace, i);
    const width = this.width;
    if (!scene.length) {
      this.clear("Lists, dictionaries, linked lists, trees and graphs appear here as your code makes them.");
      return;
    }
    this.empty.remove();
    step.reflow(this.host, () => {
      const wanted = new Set(scene.map((figure) => `${figure.kind}:${figure.key}`));
      for (const [key, figure] of this.figures) if (!wanted.has(key)) { figure.root.remove(); this.figures.delete(key); }
      scene.forEach((data, position) => {
        const key = `${data.kind}:${data.key}`;
        let figure = this.figures.get(key);
        const isNew = !figure;
        if (isNew) {
          figure = new KINDS[data.kind]();
          this.figures.set(key, figure);
        }
        if (this.host.children[position] !== figure.root) this.host.insertBefore(figure.root, this.host.children[position] ?? null);
        figure.update(data, step, width);
        if (isNew) step.enter(figure.root);
      });
    });
    // A picture that's still growing can be too short to scroll all the way.
    if (!this.follow(step)) step.settled(() => this.follow(step));
  }

  /** Scroll to what the current line touches, if it's out of sight. False if it can't get there yet. */
  follow(step) {
    const { host } = this;
    if (host.scrollHeight <= host.clientHeight || getComputedStyle(host).overflowY === "visible") return true;
    const active = [...host.querySelectorAll(".is-active:not([data-leaving])")];
    if (!active.length) return true;
    const tops = active.map((box) => topIn(box.closest(".fig-body"), host) + (box._y ?? box.offsetTop));
    const top = Math.min(...tops);
    const bottom = Math.max(...active.map((box, i) => tops[i] + box.offsetHeight)) + 40; // and the labels under it
    const seen = host.clientHeight - this.covered;
    let target = host.scrollTop;
    if (top - 32 < target || bottom - top + 32 > seen) target = top - 32;
    else if (bottom > target + seen) target = bottom - seen;
    if (target !== host.scrollTop) host.scrollTo({ top: target, behavior: step.animate ? "smooth" : "auto" });
    return target <= host.scrollHeight - host.clientHeight;
  }
}
