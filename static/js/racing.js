// What a race is made of: the numbers, the programs with those numbers put in,
// and what to show of each at every line. No drawing here.

import { isRef } from "./value.js";

export const KINDS = {
  sort: {
    title: "Sorting",
    ids: ["bubble-sort", "insertion-sort", "selection-sort", "merge-sort", "quick-sort", "heap-sort", "counting-sort"],
    sizes: [8, 12, 16, 24, 32],
    size: 32,
    shapes: { shuffled: "Shuffled", nearly: "Nearly sorted", backwards: "Backwards", repeats: "Lots of repeats" },
  },
  search: {
    title: "Searching",
    ids: ["linear-search", "binary-search"],
    sizes: [8, 16, 32, 64],
    size: 32,
    shapes: { end: "Near the end", middle: "In the middle", start: "Near the start", missing: "Not there" },
  },
};
export const kindOf = (id) => (KINDS.search.ids.includes(id) ? "search" : "sort");

/** A repeatable stream of numbers from 0 up to 1. */
function dice(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** The numbers for a race, and what to look for in a search. */
export function makeNumbers(shape, size, seed) {
  const roll = dice(seed);
  const pick = (n) => Math.floor(roll() * n);
  const shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) { const j = pick(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  };
  const upTo = Array.from({ length: size }, (_, i) => i + 1);
  if (shape in KINDS.search.shapes) {
    let last = 0;
    const numbers = upTo.map(() => (last += 1 + pick(3)));
    const near = (share) => numbers[Math.min(size - 1, Math.max(0, Math.round(share * (size - 1)) + pick(3) - 1))];
    const target = shape === "missing" ? last + 1 : near({ start: 0.06, middle: 0.5, end: 0.94 }[shape]);
    return { numbers, target };
  }
  if (shape === "backwards") return { numbers: upTo.reverse() };
  if (shape === "repeats") return { numbers: shuffle(upTo.map((n) => Math.ceil((n / size) * 4) * Math.round(size / 4))) };
  if (shape === "nearly") {
    for (let k = 0; k < Math.max(1, Math.round(size / 8)); k++) { const i = pick(size - 2); [upTo[i], upTo[i + 2]] = [upTo[i + 2], upTo[i]]; }
    return { numbers: upTo };
  }
  return { numbers: shuffle(upTo) };
}

const LIST = /\[\s*-?\d+(?:\s*,\s*-?\d+)+\s*,?\s*\]/g;

/** `code` with its longest list of numbers replaced, or null if it hasn't got one. */
export function withNumbers(code, numbers, target) {
  const lines = code.split("\n");
  let best = null;
  lines.forEach((line, i) => {
    if (line.trim().startsWith("#")) return;
    for (const found of line.matchAll(LIST)) {
      const items = found[0].split(",").length;
      if (!best || items > best.items) best = { i, items, from: found.index, to: found.index + found[0].length };
    }
  });
  if (!best) return null;
  const line = lines[best.i];
  lines[best.i] = `${line.slice(0, best.from)}[${numbers.join(", ")}]${line.slice(best.to)}`;
  const text = lines.join("\n");
  // In the ready-made searches, what to look for is the last thing given to search().
  return target === undefined ? text : text.replace(/(search\((?:\[[^\]]*\]|\w+), )-?\d+/, `$1${target}`);
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const numbersIn = (entry) => (entry?.items && entry.type !== "dict" && entry.items.every((x) => typeof x === "number") ? entry.items : null);

/**
 * What to show before each line of a run, and at the end: the numbers being raced (`main`), which of
 * them are in use (`at`), and the program's other lists (`others`).
 *
 * A merge sort never changes the list it was given. It returns new, sorted pieces
 * of it, so each piece is put back over the part it was made from.
 */
export function laneFrames(trace, numbers) {
  const start = trace.steps.map(({ heap }) => Object.entries(heap).find(([, entry]) => { const items = numbersIn(entry); return items && same(items, numbers); })?.[0]).find(Boolean);
  let main = numbers;
  let written = null;
  const frames = [];
  for (const step of trace.steps) {
    const own = numbersIn(step.heap[start]);
    if (own && own.length === numbers.length && !same(own, main) && !written?.stay) main = own;
    if (step.event === "return" && isRef(step.value ?? null) && step.value.ref !== start) {
      const piece = numbersIn(step.heap[step.value.ref]);
      const from = piece?.length > 1 ? placeOf(piece, main) : -1;
      if (from >= 0) {
        main = [...main.slice(0, from), ...piece, ...main.slice(from + piece.length)];
        written = { from, to: from + piece.length, stay: true };
      }
    }
    if (step.event !== "line") continue;
    const locals = step.stack.at(-1).locals;
    const others = [];
    for (const [name, v] of Object.entries(locals)) {
      if (!isRef(v) || v.ref === start) continue;
      const items = numbersIn(step.heap[v.ref]);
      if (items && !others.some((other) => other.ref === v.ref)) others.push({ ref: v.ref, name, items });
    }
    frames.push({ step, main, start, wrote: written?.fresh === false ? null : written, others });
    if (written) written = { ...written, fresh: false };
  }
  // The last piece can come back after the last line, so end on how things ended up.
  if (frames.length) frames.push({ ...frames.at(-1), main, wrote: null, others: [], done: true });
  return frames;
}

/** Where a run of `main` holds the same numbers as `piece` in some order, or -1. */
function placeOf(piece, main) {
  const sorted = [...piece].sort((a, b) => a - b);
  for (let from = 0; from + piece.length <= main.length; from++) {
    if (same([...main.slice(from, from + piece.length)].sort((a, b) => a - b), sorted)) return from;
  }
  return -1;
}

/** "2.4 times as many" and so on, for a sentence comparing two counts. */
export function timesAs(more, less) {
  const ratio = more / Math.max(1, less);
  if (ratio < 1.05) return "almost the same";
  if (ratio < 1.95) return `${Math.round((ratio - 1) * 100)}% more`;
  return `${ratio < 10 ? ratio.toFixed(1).replace(/\.0$/, "") : Math.round(ratio)} times as many`;
}

/** How a race came out, from two {title, total, cut}. `cut` means the recording
    stopped there, and it really ran for longer. */
export function verdict(one, two) {
  const n = (total) => total.toLocaleString("en-GB");
  if (one.cut && two.cut) return `Both run for more than ${n(Math.min(one.total, two.total))} lines, so there's no telling. Try fewer numbers.`;
  const [first, second] = [one, two].sort((a, b) => a.total - b.total || Number(a.cut) - Number(b.cut));
  if (first.cut) return `${first.title} runs for more than ${n(first.total)} lines, so there's no telling. Try fewer numbers.`;
  if (first.total === second.total && !second.cut) return `A tie: both took ${n(first.total)} lines.`;
  if (second.cut) return `${first.title} finished first, after ${n(first.total)} lines. ${second.title} was still going after ${n(second.total)}.`;
  return `${first.title} finished first, after ${n(first.total)} lines. ${second.title} took ${n(second.total)}, ${timesAs(second.total, first.total)}.`;
}
