// Marks a prediction of what a program prints, and finds where the difference came
// from. predictview.js shows it. The mix-ups that could explain it are in
// py/mistakes.py, which checks each one by running it.

import { Line } from "./captions.js";
import { checkOutput, stepThatPrinted } from "./check.js";
import { itemsOf, look } from "./recorded.js";
import { isRef, same, scalar } from "./value.js";

const lines = (text) => {
  const all = text.replaceAll("\r\n", "\n").split("\n").map((line) => line.trimEnd());
  while (all.length && all.at(-1) === "") all.pop();
  return all;
};

/**
 * How an answer did. `stop` is the step that settles it: the one that prints the first
 * thing that's different, or the last step of all. `kind` is "right", "wrong" for a
 * line that's different, "extra" for one it didn't have, or "missing".
 */
export function mark(answer, { stdout, steps }) {
  const check = checkOutput(answer, stdout) ?? { ok: false, line: 1, want: undefined, got: lines(stdout)[0], at: 0 };
  const [want, got] = [lines(answer), lines(stdout)];
  const last = steps.length - 1;
  if (check.ok) return { kind: "right", stop: last, want, got };
  const kind = check.got === undefined ? "missing" : check.want === undefined ? "extra" : "wrong";
  const printed = kind === "missing" ? -1 : stepThatPrinted(steps, check.at);
  return { kind, stop: printed === -1 ? last : printed, line: check.line, at: check.at, want, got };
}

/**
 * The answer beside what has been printed so far, line by line. A line is only marked
 * once it's all there, or as soon as it can't come right any more.
 */
export function rowsAt({ want, got }, printed, finished) {
  const now = printed.split("\n");
  const whole = finished ? got.length : now.length - 1; // the last one may still be going
  return Array.from({ length: Math.max(want.length, Math.min(got.length, now.length)) }, (_, i) => {
    const text = i < now.length ? now[i].trimEnd() : undefined;
    const mine = want[i];
    if (i < whole) return { mine, text, state: mine === text ? "right" : "wrong" };
    if (finished) return { mine, text: undefined, state: "wrong" };
    if (!text) return { mine, text: undefined, state: "waiting" };
    return { mine, text, state: mine?.startsWith(text) ? "waiting" : "wrong" };
  }).filter((row) => row.mine !== undefined || row.text !== undefined);
}

/** The place where two lines part, to point it out. */
export function parting(mine = "", text = "") {
  let i = 0;
  while (i < mine.length && mine[i] === text[i]) i++;
  return i;
}

// --- Nearly right ---------------------------------------------------------------------

const strip = (pattern, by = "") => (text) => text.replace(pattern, by);
const has = (pattern, text) => pattern.test(text);

/**
 * What's different if the values are right and only the way they're written isn't.
 * Each gives a text without that, but never joins two values up: 1 2 isn't 12.
 */
const LOOKS = [
  [strip(/['"]/g), (mine) => (has(/['"]/, mine) ? "print shows text without its quotes." : "Text inside a list or a dictionary keeps its quotes.")],
  [(text) => text.toLowerCase(), (mine, real) => (has(/\b(True|False|None)\b/, real) ? "Python writes True, False and None with a capital letter." : "Capital letters count.")],
  [strip(/(\d)\.0\b/g, "$1"), (mine, real) => (has(/\d\.0\b/, real) ? "The number is a float, so it's printed with its .0." : "The number is an int, so it's printed without a point.")],
  [(text) => text.replace(/[ \t]*([,:])[ \t]*/g, "$1").replace(/[ \t]+/g, " "), (mine, real) => (has(/, /, real) && !has(/, /, mine) ? "Python puts a space after each comma." : "Only the spaces are different.")],
  [strip(/\s+/g, " "), () => "The values are right, but the lines break in other places."],
  [strip(/[[\](){},\s'"]+/g, " "), (mine, real) => (has(/[[({]/, real) && !has(/[[({]/, mine) ? "print shows a whole list with its brackets and commas." : "The values are right, but the brackets and commas aren't printed like that.")],
];

export function nearly({ want, got }) {
  const [mine, real] = [want.join("\n"), got.join("\n")];
  if (!mine || !real) return null;
  const [, say] = LOOKS.find(([plain]) => plain(mine).trim() === plain(real).trim()) ?? [];
  return say ? say(mine, real) : null;
}

/** All the right lines, but not where they belong. */
export function shuffled({ want, got }) {
  return want.length > 1 && want.length === got.length && [...want].sort().join("\n") === [...got].sort().join("\n");
}

// --- Where a value came from --------------------------------------------------------------

/**
 * A value as print() writes it, with the place of every item in it, or null if the
 * record doesn't have all of it. An object can print itself in any way it likes.
 */
function written(v, step, inside = false, within = []) {
  if (v === undefined || within.length > 20 || (isRef(v) && within.includes(v.ref))) return null; // a list can hold itself
  if (!isRef(v)) {
    if (v?.type !== "str") return ["function", "class", "object"].includes(v?.type) || scalar(v).includes("…") ? null : { text: scalar(v), items: [] };
    if (!/['"]$/.test(v.repr)) return null; // it was cut
    if (inside) return { text: v.repr, items: [] };
    return v.repr.includes("\\") ? null : { text: v.repr.slice(1, -1), items: [] };
  }
  const entry = step.heap[v.ref];
  const wrap = { list: ["[", "]"], tuple: ["(", ")"], dict: ["{", "}"], set: ["{", "}"] }[entry?.type];
  if (!wrap || entry.more || (entry.type === "set" && !entry.items.length)) return null;
  let text = wrap[0];
  const items = [];
  for (const [i, item] of entry.items.entries()) {
    if (i) text += ", ";
    if (entry.type === "dict") {
      const key = written(item[0], step, true, [...within, v.ref]);
      if (!key) return null;
      text += `${key.text}: `;
    }
    const value = entry.type === "dict" ? item[1] : item;
    const part = written(value, step, true, [...within, v.ref]);
    if (!part) return null;
    items.push({ from: text.length, to: text.length + part.text.length, ref: v.ref, i, value }, ...part.items.map((p) => ({ ...p, from: p.from + text.length, to: p.to + text.length })));
    text += part.text;
  }
  if (entry.type === "tuple" && entry.items.length === 1) text += ",";
  return { text: text + wrap[1], items };
}

const itemOf = (step, ref, i) => {
  const entry = step.heap[ref];
  const item = entry?.items?.[i];
  return entry?.type === "dict" ? item?.[1] : item;
};

class Search {
  constructor(captions) {
    this.captions = captions;
    this.steps = captions.trace.steps;
  }

  /** The line that made the change first seen at step `k`. */
  cause(k) {
    if (k <= 0) return null;
    if (this.steps[k - 1].event === "line") return k - 1;
    const before = this.captions.before[k];
    return before !== undefined && this.steps[before].event === "line" ? before : null;
  }

  /** The line that made `read(step)` what it was at step `at`. */
  since(at, value, read) {
    let k = at;
    while (k > 0 && !this.steps[k].skipped) {
      const earlier = read(this.steps[k - 1]);
      if (earlier === undefined || !same(earlier, value)) break;
      k--;
    }
    return k === 0 || this.steps[k].skipped ? null : this.cause(k);
  }

  /** The line that gave the expression `e` its value `v`, seen at step `at`. */
  source(e, v, at) {
    const step = this.steps[at];
    const frame = step.stack.at(-1);
    if (e?.k === "name") {
      const holder = Object.hasOwn(frame.locals, e.id) ? frame : step.stack[0];
      return this.since(at, v, (s) => {
        const locals = s.stack.find((f) => f.id === holder.id)?.locals;
        return locals && Object.hasOwn(locals, e.id) ? locals[e.id] : undefined;
      });
    }
    if (e?.k === "attr" || e?.k === "item") {
      const from = look(e.of, step);
      if (!isRef(from)) return null;
      if (e.k === "attr") {
        const set = this.since(at, v, (s) => s.heap[from.ref]?.attrs?.[e.name]);
        // A node's value is there from the start. What matters is how we got to that node.
        return set !== null && this.steps[set].stack.at(-1).func === "__init__" ? this.source(e.of, from, at) ?? set : set;
      }
      const size = itemsOf(from, step)?.length;
      const key = look(e.key, step);
      if (size === undefined || typeof key !== "number") return null;
      return this.since(at, v, (s) => itemOf(s, from.ref, key < 0 ? key + size : key));
    }
    return null;
  }
}

/** What the visitor's own functions gave back to one line, in order: [{ name, value, line }]. */
function answers(captions, line) {
  const { steps } = captions.trace;
  const { id } = line.step.stack.at(-1);
  const found = [];
  for (let k = line.i + 1; k < (line.end ?? steps.length); k++) {
    const { stack, event, value } = steps[k];
    if (event === "return" && stack.at(-2)?.id === id) found.push({ name: stack.at(-1).func, value, at: k });
  }
  return found;
}

/**
 * Where the printed text at `at` came from: the step whose line put that value there,
 * with the value as text. Null if it's written in the print itself, or can't be told.
 */
export function origin(captions, { stop, at, kind, line: row, want }) {
  const { trace } = captions;
  if (kind === "right") return null;
  if (kind !== "wrong") return loopThat(captions, kind, stop);
  // If the print waited for a call, the last step before it is in there, and not the print's own.
  const own = captions.before[stop + 1] ?? stop;
  const line = Line.at(captions, own);
  const call = line?.shape.k === "do" ? line.shape.value : null;
  if (!call?.shown?.length || !line.then) return null;

  const given = answers(captions, line);
  const search = new Search(captions);
  const start = trace.steps[stop].out; // a function called on the line may have printed too
  let text = "";
  let hit = null;
  const add = (part, about, value) => {
    const place = at - start - text.length;
    // The last item that covers the place is the innermost.
    if (place >= 0 && place <= part.text.length) hit ??= { ...about, value, from: text.length, to: text.length + part.text.length, items: part.items, item: part.items.findLast((p) => place >= p.from && place < p.to) };
    text += part.text;
  };
  for (const [n, arg] of call.shown.entries()) {
    const back = arg.k === "call" && !arg.builtin ? given.find((g) => g.name === arg.name && !g.used) : null;
    if (back) back.used = true;
    const value = back ? back.value : look(arg, line.step);
    const step = back ? trace.steps[back.at] : line.step;
    if (n) text += call.sep;
    if (!arg.spread) {
      const part = written(value, step);
      if (!part) return null;
      add(part, { arg, back }, value);
      continue;
    }
    const all = itemsOf(value, step);
    if (!all) return null;
    for (const [i, each] of all.entries()) {
      const part = written(each, step);
      if (!part) return null;
      if (i) text += call.sep;
      add({ text: part.text, items: [{ from: 0, to: part.text.length, ref: value.ref, i, value: each }, ...part.items] }, { arg, back }, value);
    }
  }
  // If this isn't what was really printed, we've misread the line.
  if (!hit || trace.stdout.slice(start, line.then.out) !== text + call.end) return null;

  const seen = hit.back ? hit.back.at : own;
  let step = null;
  if (hit.item) step = search.since(seen, hit.item.value, (s) => itemOf(s, hit.item.ref, hit.item.i));
  else if (isRef(hit.value)) {
    // The difference is in no one item, so find when anything in it last changed.
    const refs = [...new Set([hit.value.ref, ...hit.items.map((item) => item.ref)])];
    const now = trace.steps[seen].heap;
    let k = seen;
    while (k > 0 && !trace.steps[k].skipped && refs.every((ref) => trace.steps[k - 1].heap[ref] === now[ref])) k--;
    step = k === 0 || trace.steps[k].skipped ? null : search.cause(k);
  } else if (hit.back) {
    const from = captions.before[hit.back.at];
    const shape = from === undefined ? null : Line.at(captions, from)?.shape;
    step = (shape?.k === "return" ? search.source(shape.value, hit.value, from) : null) ?? from ?? null;
  } else step = search.source(hit.arg, hit.value, own);
  if (step === null || step === undefined || step >= seen) return null;
  const value = hit.item ? hit.item.value : hit.value;
  const shown = isRef(value) ? null : written(value, trace.steps[seen], Boolean(hit.item))?.text ?? null;
  // What the answer had in that place, if the rest of the line is right.
  const [head, tail] = [text.slice(0, hit.from), text.slice(hit.to)];
  const mine = want[row - 1];
  const fits = !hit.arg.spread && (start === 0 || trace.stdout[start - 1] === "\n") && mine.length > head.length + tail.length && mine.startsWith(head) && mine.endsWith(tail);
  const was = fits ? earlier(captions, hit, mine.slice(head.length, mine.length - tail.length), seen) : null;
  return { step, line: trace.steps[step].line, value: shown, says: captions.at(step), was, made: isRef(value) && !Object.hasOwn(trace.steps[step].heap, value.ref) };
}

/** Whether what was predicted is what the value used to be. In words, or null. */
function earlier(captions, { arg, back, value }, mine, seen) {
  const { steps } = captions.trace;
  const said = (v, step) => (v === undefined ? null : written(v, step)?.text);
  if (isRef(value)) {
    for (let k = seen - 1; k >= 0 && steps[k].heap[value.ref]; k--) if (said(value, steps[k]) === mine) return `It was ${mine} earlier, at step ${k + 1}.`;
    // A function can build its answer from a list it was given.
    const first = back && steps.findIndex((s, i) => i > 0 && s.stack.at(-1).id === steps[back.at].stack.at(-1).id);
    const given = first > 0 ? Object.entries(steps[first].stack.at(-1).locals).find(([, v]) => isRef(v) && said(v, steps[first]) === mine) : null;
    return given ? `That's what ${given[0]} was to start with.` : null;
  }
  // The same name, in the same call.
  const at = back ? captions.before[back.at] : seen;
  const shape = back && at !== undefined ? Line.at(captions, at)?.shape : null;
  const e = back ? (shape?.k === "return" ? shape.value : null) : arg;
  if (e?.k !== "name") return null;
  const holder = [steps[at].stack.at(-1), steps[at].stack[0]].find((f) => Object.hasOwn(f.locals, e.id));
  for (let k = at - 1; holder && k >= 0; k--) {
    const locals = steps[k].stack.find((f) => f.id === holder.id)?.locals;
    if (locals && Object.hasOwn(locals, e.id) && said(locals[e.id], steps[k]) === mine) return `${e.id} was ${mine} earlier, at step ${k + 1}.`;
  }
  return null;
}

/** What a line that printed something had to work with: its sum, or the values of its names. */
export function facts(captions, { stop, kind }) {
  if (kind !== "wrong") return "";
  const line = Line.at(captions, captions.before[stop + 1] ?? stop);
  const shown = line?.shape.k === "do" ? line.shape.value?.shown : null;
  if (!shown?.length) return "";
  const { step } = line;
  if (shown.length === 1 && shown[0].k === "op") {
    const value = look(shown[0], step);
    const sum = value === undefined ? null : line.worked(shown[0], value);
    if (sum) return `Line ${step.line} works out ${sum}, which is ${line.value(value)}.`;
  }
  const names = new Map();
  const collect = (e) => {
    if (!e || typeof e !== "object") return;
    if (e.k === "name") {
      const v = look(e, step);
      if (v !== undefined && !["function", "class", "module"].includes(v?.type)) names.set(e.id, line.value(v, step, true));
    } else Object.values(e).forEach(collect);
  };
  shown.forEach(collect);
  const all = [...names].filter(([, text]) => text.length <= 44).slice(0, 3).map(([name, text]) => `${name} is ${text}`);
  return all.length ? `On line ${step.line}, ${all.length < 2 ? all[0] : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`}.` : "";
}

/** Why there was one more line, or one less: the turn of the loop that decided it. */
function loopThat(captions, kind, stop) {
  const { steps } = captions.trace;
  const wanted = kind === "extra";
  // Without one more line to look at, start from the last thing that was printed.
  let from = stop;
  if (!wanted) from = steps.findLastIndex((s, i) => steps[i + 1] && steps[i + 1].out > s.out);
  if (from === -1 || steps[from].skipped) return null;
  const { line } = steps[from];
  const { id } = steps[from].stack.at(-1);
  const holds = (i) => {
    const shape = steps[i].event === "line" && steps[i].stack.at(-1).id === id ? Line.at(captions, i) : null;
    return shape && ["for", "while"].includes(shape.shape.k) && !shape.shape.inline && shape.within(line) ? shape : null;
  };
  const found = wanted
    ? Array.from({ length: from }, (_, n) => from - 1 - n).find(holds)
    : Array.from({ length: steps.length - from }, (_, n) => from + n).find((i) => holds(i)?.went() === false);
  return found === undefined ? null : { step: found, line: steps[found].line, value: null, says: captions.at(found) };
}

// --- In words -----------------------------------------------------------------------------

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const short = (text) => text !== undefined && text.length > 0 && text.length <= 22;
const saying = (from) => (from.says && !from.says.startsWith("Work out") ? `: “${from.says}”` : ".");
const quote = (text) => (text.includes(" ") && !/^[[({]/.test(text) ? `“${text}”` : text);

/** The one line that says how it went. */
export function headline(marked, near) {
  const { kind, line, want, got } = marked;
  if (kind === "right") return "You got it.";
  if (near) return "So close.";
  const [mine, real] = [want[line - 1], got[line - 1]];
  if (kind === "missing") return want.length - got.length === 1 ? "It stopped one line before you did." : `It stopped ${count(want.length - got.length, "line")} before you did.`;
  if (kind === "extra") return short(real) ? `It went on, and printed ${quote(real)}.` : "It went on, and printed one more line.";
  return short(mine) && short(real) ? `It printed ${quote(real)}. You said ${quote(mine)}.` : got.length > 1 ? `Line ${line} came out different.` : "It came out different.";
}

/**
 * Why, as sentences. The best is a mix-up that gives exactly this answer. Then
 * something about how it's written, and then what the program did.
 */
export function because(marked, { mix, near, from, error, known = "" }) {
  const { kind, got } = marked;
  if (kind === "right") {
    const all = got.length === 1 ? "That's exactly what it prints." : `All ${got.length} lines are right.`;
    return error ? `${all} Then it stops with an error.` : all;
  }
  const last = () => (from.value !== null && from.value.length <= 30 ? `The ${from.value} comes from line ${from.line}${saying(from)}` : `The one it printed was ${from.made ? "made" : "last changed"} on line ${from.line}${saying(from)}`);
  if (from?.was && (!mix || mix.loose || mix.as_far_as) && !near) return `${from.was} ${last()}`;
  if (mix && !mix.as_far_as) return `Your answer is what you'd get if ${mix.belief}. ${mix.truth}`;
  if (near) return near;
  if (shuffled(marked)) return "You have all the right lines, but they're printed in another order.";
  if (kind === "missing" && error) return `It stopped there with an error on line ${error.line}: ${error.title}.`;
  if (mix) return `Up to line ${mix.as_far_as}, your answer is what you'd get if ${mix.belief}. ${mix.truth}`;
  if (!from) return known || { missing: "Nothing else is printed after that.", extra: "There's a print you left out." }[kind] || "";
  if (kind === "extra") return `Line ${from.line} went round once more${saying(from)}`;
  if (kind === "missing") return `The loop ended on line ${from.line}${saying(from)}`;
  return last();
}

/** Turns a mix-up's line into a step to look at: its last time before the difference. */
export function stepAt({ steps }, line, stop) {
  const times = steps.flatMap((s, i) => (s.event === "line" && s.line === line ? [i] : []));
  return times.findLast((i) => i <= stop) ?? times[0] ?? null;
}
