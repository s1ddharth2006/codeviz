// Lists, tuples and deques as a row of cells with index pointers under them,
// and lists of lists as a grid.

import { isSwap, matchItems } from "../diff.js";
import { CROSS, TIME } from "../motion.js";
import { clip, show } from "../value.js";
import { SQUARE, el, frame, plural, setText, squares } from "./dom.js";

const CHAR = 7.8; // width of a 13 px letter
const SIDE = 7; // room either side of a name in its label

const cellText = (v, heap) => clip(show(v, heap, 1, 3), 14);

function pointerLabel(name, side = false) {
  return el("span", `pointer${side ? " pointer-side" : ""}`, name);
}

export class ArrayFigure {
  constructor() {
    Object.assign(this, frame("fig-wide fig-array"));
    this.cells = [];
    this.items = [];
    this.indexes = [];
    this.pointers = new Map();
    this.trays = [];
    this.none = el("p", "fig-none", "Empty");
    this.body.append(this.none);
  }

  /** Sizes come from the whole run, so cells keep their width as values change. */
  measure({ info, entry }, width) {
    const small = info.length > 24;
    const text = Math.min(info.text, 14);
    const between = small ? 2 : 4;
    this.pitch = small ? Math.max(SQUARE, squares(text * 6.6 + 9)) : Math.max(2 * SQUARE, squares(text * 9.6 + 18));
    this.cellWidth = this.pitch - between;
    this.cellHeight = (small ? 1 : 2) * SQUARE - between;
    this.edge = between / 2;
    this.inset = info.before ? this.pitch : 0;
    const room = width - this.inset - (info.after ? this.pitch : 0);
    this.columns = Math.max(1, Math.floor(room / this.pitch));
    this.rowHeight = (small ? 1 : 2) * SQUARE + SQUARE * (2 + info.pointers);
    this.root.classList.toggle("is-small", small);
    const rows = Math.max(1, Math.ceil(entry.items.length / this.columns));
    this.body.style.height = `${rows * this.rowHeight - SQUARE}px`;
  }

  place(i, length) {
    // One before the start and one past the end sit beside the row, not on a new one.
    const row = i < 0 ? 0 : Math.floor((i === length && i > 0 ? i - 1 : i) / this.columns);
    return { x: this.inset + (i - row * this.columns) * this.pitch + this.edge, y: row * this.rowHeight + this.edge, row };
  }

  update(figure, step, width) {
    const { entry, heap, active, name } = figure;
    this.measure(figure, width);
    const items = entry.items;
    const from = matchItems(this.items, items);
    const swap = isSwap(from);
    const old = this.cells;
    const kept = new Set(from);

    old.forEach((cell, i) => { if (!kept.has(i)) step.leave(cell.root, TIME.call); });
    this.cells = items.map((item, i) => {
      const { x, y } = this.place(i, items.length);
      const text = cellText(item, heap);
      const cell = from[i] === -1 ? this.addCell() : old[from[i]];
      const isNew = from[i] === -1;
      if (cell.width !== this.cellWidth || cell.height !== this.cellHeight) {
        cell.root.style.width = `${(cell.width = this.cellWidth)}px`;
        cell.root.style.height = `${(cell.height = this.cellHeight)}px`;
      }
      if (cell.text !== text) {
        cell.label.textContent = cell.text = text;
        cell.root.title = text.endsWith("…") ? show(item, heap, 2, 20) : "";
        if (!isNew) step.flash(cell.root, cell.label);
      }
      if (isNew) {
        step.move(cell.root, x, y);
        step.enter(cell.root, TIME.call, { scale: 0.6 });
      } else if (swap && from[i] !== i) {
        this.arc(cell.root, x, y, step, from[i] < i ? -1 : 1);
      } else {
        step.move(cell.root, x, y, TIME.swap);
      }
      cell.root.classList.toggle("is-active", active.has(i));
      return cell;
    });
    this.items = items;
    this.none.hidden = items.length > 0;

    this.drawTrays(items.length);
    this.drawIndexes(items.length);
    this.drawPointers(figure, step);

    const size = items.length + (entry.more ?? 0);
    setText(this.name, name);
    setText(this.type, `${entry.type}, ${plural(size, "item")}${entry.more ? ` (first ${items.length} shown)` : ""}`);
    const where = figure.pointers.map((p) => `${p.name} at ${p.index}`).join(", ");
    this.body.setAttribute("role", "img");
    this.body.setAttribute("aria-label", `${name} = ${show({ ref: figure.ref }, heap, 1, 100)}${where && `. ${where}`}`);
  }

  addCell() {
    const root = el("div", "cell");
    const label = el("span");
    root.append(label);
    this.body.append(root);
    return { root, label };
  }

  /** Swapped cells cross in two arcs, one over and one under. */
  arc(element, x, y, step, side) {
    const fromX = element._x;
    const fromY = element._y;
    element._x = x;
    element._y = y;
    const lift = side * Math.min(30, 12 + Math.abs(x - fromX) * 0.12);
    step.run((p) => {
      const top = fromY + (y - fromY) * p + Math.sin(Math.PI * p) * lift;
      window.gsap.set(element, { x: fromX + (x - fromX) * p, y: top });
    }, TIME.swap, undefined, CROSS);
  }

  /** The tray each row of pads sits in. It stretches as the list grows. */
  drawTrays(length) {
    const rows = Math.ceil(length / this.columns);
    while (this.trays.length > rows) this.trays.pop().remove();
    while (this.trays.length < rows) {
      const tray = el("div", "tray");
      this.trays.push(tray);
      this.body.prepend(tray);
    }
    this.trays.forEach((tray, row) => {
      const many = Math.min(this.columns, length - row * this.columns);
      tray.style.transform = `translate(${this.inset - 3}px, ${row * this.rowHeight - 3}px)`;
      tray.style.width = `${many * this.pitch + 6}px`;
      tray.style.height = `${this.cellHeight + 2 * this.edge + 6}px`;
    });
  }

  drawIndexes(length) {
    while (this.indexes.length > length) this.indexes.pop().remove();
    while (this.indexes.length < length) {
      const index = el("span", "index", String(this.indexes.length));
      this.indexes.push(index);
      this.body.append(index);
    }
    this.indexes.forEach((index, i) => {
      const { x, y } = this.place(i, length);
      const at = `translate(${x}px, ${y + this.cellHeight + 6}px)`;
      if (index._at === at && index._w === this.cellWidth) return;
      index.style.transform = index._at = at;
      index.style.width = `${(index._w = this.cellWidth)}px`;
    });
  }

  drawPointers({ pointers, entry }, step) {
    const length = entry.items.length;
    const shown = pointers.filter((p) => p.index >= -1 && p.index <= length);
    const names = new Set(shown.map((p) => p.name));
    for (const [name, element] of this.pointers) {
      if (!names.has(name)) { this.pointers.delete(name); step.leave(element, TIME.line); }
    }
    // Labels that would overlap drop to the next row down.
    const taken = [];
    for (const { name, index } of [...shown].sort((a, b) => a.index - b.index)) {
      const { x, y, row } = this.place(index, length);
      const half = (name.length * CHAR) / 2 + SIDE + 2;
      const centre = x + this.cellWidth / 2;
      let level = 0;
      while (taken.some((t) => t.row === row && t.level === level && Math.abs(t.centre - centre) < t.half + half)) level++;
      taken.push({ row, level, centre, half });

      let element = this.pointers.get(name);
      const isNew = !element;
      if (isNew) {
        element = pointerLabel(name);
        this.pointers.set(name, element);
        this.body.append(element);
      }
      step.move(element, centre - (name.length * CHAR) / 2 - SIDE, y + this.cellHeight + SQUARE + 8 + level * SQUARE);
      if (isNew) step.enter(element, TIME.pointer);
    }
  }
}

export class GridFigure {
  constructor() {
    Object.assign(this, frame("fig-grid"));
    this.cells = new Map();
    this.pointers = new Map();
    this.tray = el("div", "tray");
    this.body.append(this.tray);
  }

  update(figure, step) {
    const { rows, heap, name, entry, rowPointers, columnPointers } = figure;
    const columns = Math.max(...rows.map((row) => row.items.length));
    const longest = Math.max(...rows.flatMap((row) => row.items.map((v) => cellText(v, heap).length)), 1);
    const small = rows.length > 7 || columns > 12;
    const between = small ? 2 : 4;
    const width = small ? Math.max(SQUARE, squares(longest * 6.6 + 9)) : Math.max(2 * SQUARE, squares(longest * 9.6 + 18));
    const height = (small ? 1 : 2) * SQUARE;
    const left = SQUARE + squares(Math.max(0, ...rowPointers.map((p) => p.name.length)) * CHAR);
    const labelRows = Math.min(3, columnPointers.length); // in case they all point at one column
    const top = SQUARE * (1 + labelRows);
    this.root.classList.toggle("is-small", small);

    const wanted = new Set();
    const put = (key, className, text, x, y, w, h) => {
      wanted.add(key);
      let cell = this.cells.get(key);
      const isNew = !cell;
      if (isNew) {
        cell = el("div", className);
        cell.append(el("span"));
        this.cells.set(key, cell);
        this.body.append(cell);
      }
      if (cell.firstChild.textContent !== text) {
        cell.firstChild.textContent = text;
        if (!isNew && className === "cell") step.flash(cell, cell.firstChild);
      }
      cell.style.width = `${w}px`;
      cell.style.height = `${h}px`;
      step.move(cell, x, y, TIME.line);
      return cell;
    };
    rows.forEach((row, r) => {
      const y = top + r * height;
      put(`r${r}`, "index", String(r), left - SQUARE - 4, y + (height - SQUARE) / 2, SQUARE, SQUARE);
      row.items.forEach((v, c) => {
        const cell = put(`${r},${c}`, "cell", cellText(v, heap), left + c * width + between / 2, y + between / 2, width - between, height - between);
        cell.classList.toggle("is-active", row.active.has(c));
      });
    });
    for (let c = 0; c < columns; c++) put(`c${c}`, "index", String(c), left + c * width, top - SQUARE - 4, width, SQUARE);
    for (const [key, cell] of this.cells) if (!wanted.has(key)) { cell.remove(); this.cells.delete(key); }

    const labels = new Set();
    const point = (p, key, x, y) => {
      labels.add(key);
      let label = this.pointers.get(key);
      if (!label) {
        label = pointerLabel(p.name, true);
        this.pointers.set(key, label);
        this.body.append(label);
      }
      step.move(label, x, y);
    };
    const group = (list, limit) => list.filter((p) => p.index >= 0 && p.index < limit);
    const crowd = {};
    for (const p of group(rowPointers, rows.length)) {
      const nth = (crowd[p.index] = (crowd[p.index] ?? -1) + 1);
      point(p, `r:${p.name}`, 0, top + p.index * height + (height - 16) / 2 + nth * 14);
    }
    const stacked = {};
    for (const p of group(columnPointers, columns)) {
      const nth = (stacked[p.index] = (stacked[p.index] ?? -1) + 1);
      point(p, `c:${p.name}`, left + p.index * width + width / 2 - (p.name.length * CHAR) / 2, (labelRows - 1 - Math.min(nth, labelRows - 1)) * SQUARE + 5);
    }
    for (const [key, label] of this.pointers) if (!labels.has(key)) { label.remove(); this.pointers.delete(key); }

    Object.assign(this.tray.style, { transform: `translate(${left - 3}px, ${top - 3}px)`, width: `${columns * width + 6}px`, height: `${rows.length * height + 6}px` });
    this.body.style.width = `${left + columns * width + 4}px`;
    this.body.style.height = `${top + rows.length * height + 4}px`;
    setText(this.name, name);
    setText(this.type, `${entry.type}, ${plural(rows.length + (entry.more ?? 0), "row")} of ${columns}`);
    this.body.setAttribute("role", "img");
    this.body.setAttribute("aria-label", `${name} = ${show({ ref: figure.ref }, heap, 2, 30)}`);
  }
}

