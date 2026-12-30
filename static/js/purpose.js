// Adds the "why" to captions, for functions we wrote and know the purpose of.
//
// A ready-made program can have a `why`: for each function, what to say at some of
// its lines. The lines are found by their text, never by number:
//
//     why: { search: { "mid = (left + right) // 2": (at) => `mid = ${at.then("mid")}` } }
//
// Such a caption is only used if the function is still exactly as we wrote it, apart
// from comments and blank lines. That goes for a copy of it in the visitor's own code
// too. And as the data can be anything, each one reads its facts from the recorded
// values, and calls at.sure(...) with whatever has to be true for it to hold. If that
// isn't so, it's dropped for the general caption.

import { itemsOf, look, numberOf, textOf } from "./recorded.js";
import { mainValue, isRef, scalar, show } from "./value.js";

/** Thrown by a caption that can't be sure of its facts. */
class Unsure extends Error {}

export function purposeOf(captions, line) {
  const { scope } = line.step.stack.at(-1);
  if (!line.shapes.once.includes(scope)) return null; // two functions by one name, or something else took the name
  captions.known ??= knownFunctions(captions, line.shapes.rebound);
  const known = captions.known.get(scope);
  const say = known?.why[known.lines.get(line.step.line)];
  if (!say) return null;
  try {
    return say(new Facts(line));
  } catch (error) {
    if (error instanceof Unsure) return null;
    throw error;
  }
}

/** The functions in this program that are the same as one of ours, and mean the same by `len` and the like. */
function knownFunctions({ code, programs }, rebound) {
  const known = new Map();
  for (const program of programs) {
    for (const [name, why] of Object.entries(program.why ?? {})) {
      const mine = linesOf(code, name);
      const ours = linesOf(program.code, name);
      const text = mine.map(([, line]) => line).join("\n");
      const words = new Set(text.match(/(?<![.\w])\w+/g)); // the `next` in `curr.next` isn't Python's
      if (text && text === ours.map(([, line]) => line).join("\n") && !rebound.some((word) => words.has(word))) {
        known.set(name, { why, lines: new Map(mine.map(([line, text]) => [line, text.trim()])) });
      }
    }
  }
  return known;
}

/** A function's lines with their numbers, without comments and blank lines. */
export function linesOf(code, name) {
  const all = code.split("\n").map((text, i) => [i + 1, text.trimEnd()]).filter(([, text]) => text && !text.trimStart().startsWith("#"));
  const start = all.findIndex(([, text]) => text.startsWith(`def ${name}(`));
  if (start === -1) return [];
  const length = all.slice(start + 1).findIndex(([, text]) => !/^\s/.test(text));
  return all.slice(start, length === -1 ? undefined : start + 1 + length);
}

/** What a caption can ask about its step. Each of these throws Unsure if it isn't known. */
class Facts {
  constructor(line) { this.line = line; }

  sure(is) { if (!is) throw new Unsure(); return true; }

  /** The recorded value of a name such as "mid", or "nums[mid]" and "node.left", before the line or after it. */
  raw(path, after = false) {
    const step = after ? this.line.then : this.line.step;
    this.sure(step);
    const v = look(parse(path), step);
    this.sure(v !== undefined);
    return v;
  }

  /** A whole number. */
  n(path, after) { const v = this.raw(path, after); this.sure(typeof v === "number"); return v; }

  /** The same, once the line is done. */
  then(path) { return this.n(path, true); }

  /** A value in words. */
  say(path, after) { return this.line.value(this.raw(path, after), after ? this.line.then : this.line.step, true); }

  /** Everything in a list, as it was recorded. */
  items(path, after) {
    const items = itemsOf(this.raw(path, after), after ? this.line.then : this.line.step);
    this.sure(items);
    return items;
  }

  /** The same as numbers to compare. To write one down, use `name`, as 2.0 isn't written 2. */
  numbers(path, after) {
    const numbers = this.items(path, after).map(numberOf);
    this.sure(numbers.every((n) => n !== undefined));
    return numbers;
  }

  /** The type of a collection, such as "deque". */
  type(path) { const v = this.raw(path); return isRef(v) ? this.line.step.heap[v.ref]?.type : null; }

  /** Some items as a list, if there are few enough to read. */
  list(items) {
    const text = `[${items.map((v) => show(v, this.line.step.heap)).join(", ")}]`;
    return text.length <= this.line.room ? text : `a list of ${items.length} items`;
  }

  /** What's written on a node, or null for None. */
  node(path, after) {
    const v = this.raw(path, after);
    if (v === null) return null;
    const entry = (after ? this.line.then : this.line.step).heap[v.ref];
    this.sure(entry?.type === "object" && mainValue(entry) !== undefined);
    return this.name(mainValue(entry));
  }

  /** Whether following `link` from the node at `path` leads to the node at `to`. */
  leads(path, link, to) {
    const { heap } = this.line.step;
    const goal = this.raw(to)?.ref;
    const met = new Set();
    for (let v = this.raw(path); isRef(v) && !met.has(v.ref); v = heap[v.ref]?.attrs?.[link] ?? null) {
      if (v.ref === goal) return true;
      met.add(v.ref);
    }
    return false;
  }

  /** A value as a name: strings lose their quotes. */
  name(v) { this.sure(!isRef(v)); return textOf(v) ?? scalar(v); }

  /** Which way a condition went. */
  went() { const is = this.line.went(); this.sure(is !== undefined); return is; }

  /** How a loop's line went: "start", "next" or "end". */
  turn() {
    this.sure(this.line.then);
    if (!this.went()) return "end";
    return this.line.starting() ? "start" : "next";
  }

  /** What a function returned. */
  returned() { this.sure(this.line.then?.event === "return" && this.line.then.value !== undefined); return this.line.then.value; }

  /** The step's caller, if it's the same function. */
  caller() {
    const [up, here] = this.line.step.stack.slice(-2);
    return here && up.scope === here.scope ? up : null;
  }
}

const paths = new Map();

/** "nums[mid]" or "node.left" as the kind of tree that recorded.js reads. */
function parse(path) {
  if (!paths.has(path)) {
    const [, first, rest] = path.match(/^(\w+)(.*)$/);
    let tree = { k: "name", id: first };
    for (const [, attr, key] of rest.matchAll(/\.(\w+)|\[(\w+)\]/g)) {
      tree = attr ? { k: "attr", of: tree, name: attr } : { k: "item", of: tree, key: /^\d+$/.test(key) ? { k: "const", v: Number(key) } : { k: "name", id: key } };
    }
    paths.set(path, tree);
  }
  return paths.get(path);
}

export const sorted = (numbers) => numbers.every((n, i) => i === 0 || numbers[i - 1] <= n);
