// Works out the value of an expression from what was recorded at one step. The
// visitor's code is never run again: anything that can't be told from the record
// is `undefined`, and the caller has to say less. Expressions are described in
// py/explain.py, and values in py/tracer.py.

import { isRef, same } from "./value.js";

const BIG = 1e9; // sums stay exact well below this
const ORDERED = ["list", "tuple", "deque", "array"];

export const entryOf = (v, step) => (isRef(v) ? step.heap[v.ref] : undefined);

/** How many things are in a collection, or undefined for anything else. */
export function sizeOf(v, step) {
  const entry = entryOf(v, step);
  if (entry?.items) return entry.items.length + (entry.more ?? 0);
  const text = textOf(v);
  return text === undefined ? undefined : [...text].length;
}

/** A recorded string as it really is. Long ones were cut, and escapes aren't worth undoing. */
export function textOf(v) {
  if (v?.type !== "str" || !/^(['"]).*\1$/s.test(v.repr) || v.repr.length < 2 || v.repr.includes("\\")) return undefined;
  return v.repr.slice(1, -1);
}

export function numberOf(v) {
  if (typeof v === "number") return v;
  if (v?.type === "bool") return v.repr === "True" ? 1 : 0;
  const n = v?.type === "float" ? Number(v.repr) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** Whether two values are equal, or undefined if the record can't say. */
export function equal(a, b) {
  if (a === undefined || b === undefined || isRef(a) || isRef(b)) return undefined;
  if (a === null || b === null) return a === b;
  const [m, n] = [numberOf(a), numberOf(b)];
  if (m !== undefined && n !== undefined) return m === n;
  const [s, t] = [textOf(a), textOf(b)];
  if (s !== undefined && t !== undefined) return s === t;
  return (m !== undefined && t !== undefined) || (n !== undefined && s !== undefined) ? false : undefined;
}

/** The items of a list or tuple, if all of them were recorded. */
export function itemsOf(v, step) {
  const entry = entryOf(v, step);
  return entry && ORDERED.includes(entry.type) && !entry.more ? entry.items : undefined;
}

export function look(e, step) {
  const frame = step.stack.at(-1);
  switch (e?.k) {
    case "const": return e.v;
    case "name": {
      if (Object.hasOwn(frame.locals, e.id)) return frame.locals[e.id];
      const main = step.stack[0];
      return !e.own && main.func === "<module>" && Object.hasOwn(main.locals, e.id) ? main.locals[e.id] : undefined;
    }
    case "attr": {
      if (e.hidden) return undefined;
      const entry = entryOf(look(e.of, step), step);
      return entry?.type === "object" && Object.hasOwn(entry.attrs, e.name) ? entry.attrs[e.name] : undefined;
    }
    case "item": return itemAt(look(e.of, step), look(e.key, step), step);
    case "len": return sizeOf(look(e.a, step), step);
    case "neg": {
      const n = look(e.a, step);
      return typeof n === "number" ? -n : undefined;
    }
    case "op": return sum(e.op, look(e.a, step), look(e.b, step));
    default: return undefined;
  }
}

export function itemAt(from, key, step) {
  if (from === undefined || key === undefined) return undefined;
  const entry = entryOf(from, step);
  if (entry?.type === "dict") return entry.items.find(([k]) => same(k, key) && !isCut(k))?.[1];
  if (typeof key !== "number") return undefined;
  const at = key < 0 ? key + (sizeOf(from, step) ?? NaN) : key;
  if (entry && ORDERED.includes(entry.type)) return entry.items[at];
  const text = textOf(from);
  if (text === undefined || !([...text][at] >= " ")) return undefined;
  const letter = [...text][at];
  return { type: "str", repr: letter === "'" ? `"'"` : `'${letter}'` };
}

/** Two different long strings can look the same once they're cut. */
const isCut = (v) => v?.type === "str" && textOf(v) === undefined;

function sum(op, a, b) {
  if (typeof a !== "number" || typeof b !== "number" || Math.abs(a) > BIG || Math.abs(b) > BIG) return undefined;
  const made = { "+": () => a + b, "-": () => a - b, "*": () => a * b, "//": () => (b ? Math.floor(a / b) : NaN), "%": () => (b ? a - b * Math.floor(a / b) : NaN) }[op]?.();
  return Number.isSafeInteger(made) ? made + 0 : undefined;
}

/** Whether working `e` out only reads things, so what was recorded before it still holds during it. */
export function onlyReads(e) {
  if (!e) return true;
  if (e.k === "call" || e.k === "code") return false;
  return [e.of, e.key, e.a, e.b, e.low, e.high, ...(e.parts ?? [])].every(onlyReads);
}

/**
 * Whether Python counts a value as true. An object can decide for itself, so that's
 * only known for the classes in `solid`, which don't.
 */
export function counts(v, step, solid = []) {
  if (v === undefined) return undefined;
  if (v === null) return false;
  const n = numberOf(v);
  if (n !== undefined) return n !== 0;
  if (entryOf(v, step)?.type === "object") return solid.includes(entryOf(v, step).class) || undefined;
  const size = sizeOf(v, step);
  if (size !== undefined && entryOf(v, step)?.type !== "array") return size > 0;
  return v.type === "str" ? true : undefined;
}

/** Whether a condition holds, or undefined if the record can't say. */
export function holds(e, step, solid) {
  if (e.k === "not") { const inner = holds(e.a, step, solid); return inner === undefined ? undefined : !inner; }
  if (e.k === "and" || e.k === "or") {
    for (const part of e.parts) {
      const is = holds(part, step, solid);
      if (is === undefined) return undefined;
      if (is === (e.k === "or")) return is;
    }
    return e.k === "and";
  }
  if (e.k !== "compare") return counts(look(e, step), step, solid);
  const a = look(e.a, step);
  const b = look(e.b, step);
  if (a === undefined || b === undefined) return undefined;
  switch (e.op) {
    case "==": return equal(a, b);
    case "!=": { const is = equal(a, b); return is === undefined ? undefined : !is; }
    case "is": case "is not":
      // There's only one None, one True and one False. Equal numbers can be two objects.
      if (![a, b].some((v) => v === null || v.type === "bool") && !(isRef(a) && isRef(b))) return undefined;
      return same(a, b) === (e.op === "is");
    case "in": case "not in": {
      const entry = entryOf(b, step);
      if (!entry?.items) return undefined;
      const each = entry.items.map((item) => equal(a, entry.type === "dict" ? item[0] : item));
      const found = each.includes(true) ? true : each.includes(undefined) || entry.more ? undefined : false;
      return found === undefined ? undefined : found === (e.op === "in");
    }
    default: {
      const [m, n] = [numberOf(a), numberOf(b)];
      const pair = m !== undefined && n !== undefined ? [m, n] : [textOf(a), textOf(b)];
      // Python and JavaScript only agree on the order of plain letters.
      if (pair.some((p) => p === undefined || (typeof p === "string" && !/^[ -~]*$/.test(p)))) return undefined;
      const [x, y] = pair;
      return { "<": x < y, "<=": x <= y, ">": x > y, ">=": x >= y }[e.op];
    }
  }
}
