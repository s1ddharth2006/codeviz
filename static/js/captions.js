// Says in plain words what the line at a step does, with the real values.
//
// There are two layers. This file has the general one, for any code: it says what
// happens and never guesses why. purpose.js adds the why, for some of the ready-made
// programs.
//
// A caption must never say something false. So a result is only ever read from what
// was recorded afterwards, and if that doesn't fit what the code says, the caption
// says less. When there's nothing safe to say, it's "About to run line 8".

import { purposeOf } from "./purpose.js";
import { counts, entryOf, equal, holds, itemAt, itemsOf, look, onlyReads, sizeOf } from "./recorded.js";
import { clip, isRef, same, show } from "./value.js";

const LONGEST = 120; // characters in a caption
const ROOMS = [44, 28, 16]; // for one value: a caption that's too long tries again with less

const IS = { "==": "equal to", "!=": "different from", "<": "less than", "<=": "at most", ">": "greater than", ">=": "at least" };
const HEAPS = ["heappush", "heappop"];
const SAFE_WORD = /^[^\n]{1,44}$/;

const list = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const plural = (n, word) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
const alike = (a, b) => a.length === b.length && a.every((v, i) => same(v, b[i]));
const quotable = (text) => Boolean(text) && SAFE_WORD.test(text);

/** `0 <= row` as `row >= 0`, which reads better. */
function turned(e) {
  const op = { "<": ">", "<=": ">=", ">": "<", ">=": "<=", "==": "==", "!=": "!=" }[e.op];
  return e.k === "compare" && op && e.a.k === "const" && e.b.k !== "const" ? { ...e, op, a: e.b, b: e.a } : e;
}

/** Mark the attributes that a class answers for itself: what's stored may not be what you get. */
function hide(e, names) {
  if (!e || typeof e !== "object") return;
  if (e.k === "attr" && names.includes(e.name)) e.hidden = true;
  for (const part of Object.values(e)) hide(part, names);
}

export class Captions {
  /** `code` is the program that `trace` came from. `programs` are the ready-made ones. */
  constructor(trace, code, programs = []) {
    Object.assign(this, { trace, code, programs });
    this.made = [];
    if (trace.shapes?.hidden.length) hide(trace.shapes.shapes, trace.shapes.hidden);
    const { steps } = trace;
    // For each step, the one before and after it in the same call. Another call
    // of the same function has other variables, so the function's name isn't enough.
    this.before = new Array(steps.length);
    this.after = new Array(steps.length);
    const latest = new Map();
    steps.forEach((step, i) => {
      const { id } = step.stack.at(-1);
      const last = latest.get(id);
      // Steps are missing before one that's marked `skipped`.
      if (last !== undefined && !step.skipped) { this.before[i] = last; this.after[last] = i; }
      latest.set(id, i);
    });
  }

  /** What the line at step `i` does, or null if there's nothing safe to say. Made once, when it's first wanted. */
  at(i) {
    if (this.made[i] === undefined) this.made[i] = this.make(i);
    return this.made[i];
  }

  make(i) {
    try {
      const line = this.trace.steps[i].event === "line" ? Line.at(this, i) : null;
      if (!line) return null;
      const why = purposeOf(this, line);
      if (why && why.length <= LONGEST) return why;
      for (const room of ROOMS) {
        line.room = room;
        const text = line.say();
        if (!text) return null;
        if (text.length <= LONGEST) return text;
      }
    } catch (error) {
      console.error(error); // losing a caption is better than losing the step
    }
    return null;
  }
}

/** One line that's about to run, with the values before it and, if it finished, after. */
export class Line {
  static at(captions, i) {
    const { steps, shapes } = captions.trace;
    const step = steps[i];
    const { scope } = step.stack.at(-1);
    const shape = shapes && Object.hasOwn(shapes.at, scope) ? shapes.shapes[shapes.at[scope][step.line]] : null;
    return shape ? new Line(captions, i, step, shape) : null;
  }

  constructor(captions, i, step, shape) {
    Object.assign(this, { captions, i, step, shape, room: ROOMS[0] });
    this.shapes = captions.trace.shapes;
    this.end = this.finish();
    // Whether anything else ran meanwhile, such as a function the line calls.
    this.alone = this.end !== null && captions.trace.steps.slice(i, this.end).every((s) => s.stack.at(-1).id === step.stack.at(-1).id);
    this.then = this.end === null ? null : captions.trace.steps[this.end];
  }

  /** The step where this statement is over, or null if it was cut short or we can't tell. */
  finish() {
    const { steps } = this.captions.trace;
    const { first, last, silent } = this.shape;
    let at = this.i;
    for (;;) {
      at = this.captions.after[at];
      if (at === undefined || steps[at].raised || steps[at].event === "exception") return null;
      const { event, line } = steps[at];
      // `x = yield 1` only pauses there, and x gets its value later.
      const paused = ["yield", "await"].includes(event) && this.shape.k !== "yield";
      // A statement can have several steps: one for each line it's written on, and one for
      // each turn of an all(...) or any(...). Doing it all again always takes another line
      // in between, if only a loop's own.
      const partway = !silent && event === "line" && line >= first && line <= last;
      if (!paused && !partway) return at;
    }
  }

  holds(e) { return holds(e, this.step, this.shapes.solid); }

  // --- Putting values into words ---

  /** A value in a sentence. With `code`, for after an equals sign, as in `out = []`. */
  value(v, step = this.step, code = false) {
    if (v === undefined) return null;
    if (v?.type === "function" && v.repr.startsWith("<lambda>")) return "a small function";
    if (v?.type === "function") return `the function ${v.repr.replace(/\(\)$/, "")}`;
    if (v?.type === "class") return `the ${v.repr}`;
    if (v?.type === "generator" || v?.type === "coroutine") return `a ${v.type}`;
    if (v?.type === "module") return `the module ${v.repr.match(/'(.+?)'/)?.[1] ?? ""}`.trim();
    // <list_iterator object at 0x7f3c...> means nothing to a reader
    if (v?.repr?.startsWith("<") && v.type !== "str") return `${/^[aeiou]/i.test(v.type) ? "an" : "a"} ${v.type}`;
    const entry = entryOf(v, step);
    const size = entry?.items ? sizeOf(v, step) : undefined;
    const name = { list: "list", tuple: "tuple", dict: "dictionary", set: "set", deque: "deque", array: "array" }[entry?.type];
    if (size === 0 && name && !code) return `${name === "array" ? "an" : "a"}${name === "array" ? "" : "n empty"} ${name}`.replace("an array", "an empty array");
    const text = show(v, step.heap);
    if (text.length <= this.room) return text;
    return name ? `a ${name} of ${plural(size, "item")}`.replace("a array", "an array") : clip(text, this.room);
  }

  /** What to call an expression: `nums[mid]` is nums[5]. */
  label(e, step = this.step) {
    switch (e.k) {
      case "const": return this.value(e.v, step);
      case "name": return e.id;
      case "attr": return `${this.label(e.of, step)}.${e.name}`;
      case "item": {
        const key = look(e.key, step);
        const plain = key !== undefined && !isRef(key) ? show(key, step.heap) : this.label(e.key, step);
        return `${this.label(e.of, step)}[${clip(plain, 24)}]`;
      }
      case "len": return `len(${this.label(e.a, step)})`;
      case "neg": return `-${this.label(e.a, step)}`;
      case "op": return `${this.side(e.a, e, step)} ${e.op} ${this.side(e.b, e, step, true)}`;
      default: return e.t || "…";
    }
  }

  /** An expression as it's written, without its values. */
  words(e) {
    switch (e.k) {
      case "attr": return `${this.words(e.of)}.${e.name}`;
      case "item": return `${this.words(e.of)}[${this.words(e.key)}]`;
      case "op": return `${this.words(e.a)} ${e.op} ${this.words(e.b)}`;
      default: return this.label(e);
    }
  }

  side(e, parent, step, right = false) {
    const rank = (x) => (x.k !== "op" ? 9 : "+-".includes(x.op) ? 1 : ["*", "/", "//", "%", "@"].includes(x.op) ? 2 : 0);
    const text = this.label(e, step);
    return rank(e) < rank(parent) || rank(e) === 0 || (right && rank(e) === rank(parent)) ? `(${text})` : text;
  }

  /** A sum with its numbers filled in: (0 + 10) // 2. Null if they don't come to `total`. */
  worked(e, total) {
    if (e.k !== "op" || !same(look(e, this.step), total)) return null;
    const fill = (x) => {
      if (x.k === "op") return { ...x, a: fill(x.a), b: fill(x.b) };
      return { k: "const", v: look(x, this.step) };
    };
    return this.label(fill(e));
  }

  /** `text` as code, if it's short enough to read. */
  quote(text, most = 44) { return text && text.length <= most ? text : null; }

  // --- Calls to the visitor's own functions ---

  /** The first step inside the only call this line makes. Null if there are more, or none. */
  inside() {
    const { calls = [] } = this.shape;
    if (calls.length !== 1) return null;
    const { steps } = this.captions.trace;
    const { id } = this.step.stack.at(-1);
    for (let k = this.i + 1; k < (this.end ?? steps.length); k++) {
      const { stack } = steps[k];
      if (stack.at(-1).id === id || steps[k].skipped) return null;
      if (stack.at(-2)?.id === id) return stack.at(-1).func === calls[0][0] ? steps[k] : null;
    }
    return null;
  }

  /** "Call merge_sort with nums = [6, 2, 9]" */
  calling() {
    const first = this.inside();
    if (!first || first.event !== "line") return null;
    const { scope, locals } = first.stack.at(-1);
    const given = (Object.hasOwn(this.shapes.params, scope) ? this.shapes.params[scope] : []).filter((name) => Object.hasOwn(locals, name));
    const shown = given.slice(0, 3).map((name) => `${name} = ${this.value(locals[name], first, true)}`);
    if (given.length > 3) shown.push("more");
    return `Call ${this.quote(this.shape.calls[0][1], 30) ?? this.shape.calls[0][0]}${shown.length ? ` with ${list(shown)}` : ""}`;
  }

  // --- One caption for each kind of statement ---

  say() {
    const { shape } = this;
    if (shape.inline) return this.inline();
    return this[`say_${shape.k}`]?.() ?? null;
  }

  /** `if x: y = 1` is one step, so it can't tell us how it went. */
  inline() {
    const { k, t } = this.shape;
    if (!this.quote(t)) return null;
    if (k === "if") return `If ${t}, do the rest of this line.`;
    return k === "for" ? `Do the rest of this line for each item in ${t}.` : `Do the rest of this line for as long as ${t}.`;
  }

  say_if() { return this.condition("run the lines inside", "skip the lines inside"); }

  say_while() {
    if (this.shape.test.k === "const" && counts(this.shape.test.v, this.step)) return "Keep going round this loop until something inside stops it.";
    return this.condition("go round the loop", "the loop ends");
  }

  /** Which way a condition went: the next line in the same call shows it. */
  went() {
    const { silent } = this.shape;
    if (!this.then) return undefined;
    if (this.then.event !== "line") return this.then.event === "return" && !silent ? false : undefined;
    const inside = this.within(this.then.line);
    return !inside && silent ? undefined : inside;
  }

  condition(yes, no) {
    const { test, t, k } = this.shape;
    const call = !this.alone && this.calling();
    if (call) return this.then ? `${call}, then check the answer.` : `${call}.`;
    const went = this.went();
    if (went === undefined) return null;
    const next = went ? yes : no;
    if (test.k === "const") return `This is ${went ? "always" : "never"} true, so ${next}.`;
    const known = onlyReads(test) ? this.holds(test) : undefined;
    if (known === undefined || known === went) {
      const asked = known === went && this.asked(test, went, k === "if" ? null : next);
      if (asked) return asked;
      const fact = this.alone && this.fact(test, went);
      if (fact && fact.length <= LONGEST - next.length - 6) return `${fact}, so ${next}.`;
    }
    const sure = ["compare", "not", "and", "or"].includes(test.k) ? "is" : "counts as";
    return `${this.quote(t) ?? "The condition"} ${sure} ${went ? "true" : "false"}, so ${next}.`;
  }

  /** "Is nums[5] equal to 56? It's 23, so no." */
  asked(asked, went, next) {
    const e = turned(asked);
    if (e.k !== "compare" || !IS[e.op] || e.a.k === "const") return null;
    const [a, b] = [look(e.a, this.step), look(e.b, this.step)];
    if (isRef(a) || isRef(b)) return null;
    const answer = next ?? (went ? "yes" : "no");
    const plain = e.b.k === "const" || e.b.k === "name";
    const question = `Is ${this.label(e.a)} ${IS[e.op]} ${plain ? this.value(b) : this.label(e.b)}?`;
    if (plain) return `${question} It's ${this.value(a)}, so ${answer}.`;
    if (went === (e.op === "==") && ["==", "!="].includes(e.op) && same(a, b)) return `${question} They're both ${this.value(a)}, so ${answer}.`;
    return `${question} ${this.value(a)} is ${went ? "" : "not "}${IS[e.op]} ${this.value(b)}, so ${answer}.`;
  }

  /** Why `e` came out as it did, using only what decided it. Null if we can't be sure. */
  fact(e, truth) {
    if (e.k === "not") return this.fact(e.a, !truth);
    if (e.k === "and" || e.k === "or") return this.decided(e, truth);
    const reads = onlyReads(e);
    if (!reads) {
      const text = this.quote(e.t);
      return text && `${text} ${e.k === "compare" ? "is" : "counts as"} ${truth ? "true" : "false"}`;
    }
    const known = this.holds(e);
    if (known !== undefined && known !== truth) return null;
    if (e.k === "compare") return this.compared(e, truth);
    const v = look(e, this.step);
    if (v === undefined || e.k === "const") return null;
    const entry = entryOf(v, this.step);
    const label = this.label(e);
    if (entry?.items) {
      const n = sizeOf(v, this.step);
      return n ? `${label} has ${plural(n, entry.type === "dict" ? "key" : "item")}` : `${label} is empty`;
    }
    if (sizeOf(v, this.step) === 0) return `${label} is an empty string`;
    return `${label} is ${this.value(v)}`;
  }

  compared(written, truth) {
    const e = turned(written);
    const [a, b] = [look(e.a, this.step), look(e.b, this.step)];
    const tag = (x, v) => (x.k === "const" ? this.value(v) : `${this.label(x)} (${this.value(v)})`);
    if (e.op === "is" || e.op === "is not") {
      if (isRef(a) && isRef(b)) return `${this.label(e.a)} and ${this.label(e.b)} are ${same(a, b) ? "" : "not "}the same object`;
      if (a === undefined || e.b.k !== "const" || this.holds(e) === undefined) return null;
      return same(a, b) ? `${this.label(e.a)} is ${this.value(b)}` : `${this.label(e.a)} is ${this.value(a)}, not ${this.value(b)}`;
    }
    if (e.op === "in" || e.op === "not in") {
      const there = truth === (e.op === "in");
      const what = a === undefined || isRef(a) ? this.label(e.a) : typeof a === "number" ? tag(e.a, a) : this.value(a);
      return quotable(what) && quotable(this.label(e.b)) ? `${what} is ${there ? "" : "not "}in ${this.label(e.b)}` : null;
    }
    if (a === undefined || b === undefined || this.holds(e) === undefined || isRef(a) || isRef(b)) {
      return quotable(e.t) ? `${e.t} is ${truth ? "true" : "false"}` : null;
    }
    return `${tag(e.a, a)} is ${truth ? "" : "not "}${IS[e.op]} ${e.b.k === "name" ? this.value(b) : tag(e.b, b)}`;
  }

  /** Python stops at the first part that settles an `and` or an `or`. */
  decided(e, truth) {
    const settles = e.k === "or";
    if (truth !== settles) { // so every part was looked at, and none of them settled it
      if (e.parts.slice(0, -1).some((part) => !onlyReads(part))) return null;
      const facts = e.parts.map((part) => this.fact(part, truth));
      return facts.every(Boolean) ? facts.join(" and ") : null;
    }
    for (const [n, part] of e.parts.entries()) {
      if (n === e.parts.length - 1) return this.fact(part, truth);
      const is = onlyReads(part) ? this.holds(part) : undefined;
      if (is === undefined) return null;
      if (is === settles) return this.fact(part, truth);
    }
    return null;
  }

  /** Whether a line is inside this statement's block. */
  within(line) { const { body } = this.shape; return line >= body[0] && line <= body[1]; }

  /** Whether a loop is only now being reached, and not going round again. */
  starting() {
    const last = this.captions.before[this.i];
    const { first, body } = this.shape;
    const line = last === undefined ? -1 : this.captions.trace.steps[last].line;
    return line < first || line > body[1];
  }

  say_for() {
    const { to, t } = this.shape;
    // An iterator written in Python says it's done by raising StopIteration.
    const next = this.captions.trace.steps[this.captions.after[this.i]];
    if (next?.raised === "StopIteration" && !this.starting() && (next.event === "return" || (next.event === "line" && !this.within(next.line)))) return "There are none left, so the loop ends.";
    if (!this.then) return null;
    const starts = this.starting();
    const went = this.went();
    if (went === undefined) return null;
    if (!went) {
      return starts ? "There's nothing to go through, so skip the loop." : "There are none left, so the loop ends.";
    }
    const names = to.k === "tuple" ? to.parts : [to];
    const now = names.map((name) => [name, look(name, this.then)]);
    if (now.some(([name, v]) => name.k !== "name" || v === undefined)) return starts ? "Start the loop." : "Go round the loop again.";
    const set = list(now.map(([name, v]) => `${name.id} = ${this.value(v, this.then, true)}`));
    if (this.shape.over.builtin && this.shape.over.name === "range") return starts ? `Start the loop with ${set}.` : `Go round the loop again with ${set}.`;
    if (!starts) return `Take the next one: ${set}.`;
    const over = this.shape.over.k === "call" || this.shape.over.k === "code" ? this.quote(t, 34) : this.label(this.shape.over);
    return over ? `Start going through ${over}: ${set}.` : `Start the loop with ${set}.`;
  }

  say_set() {
    const { to, value, t } = this.shape;
    if (to.length === 1 && to[0].k === "tuple") return this.unpack(to[0]);
    const names = to.map((target) => this.label(target));
    if (names.some((name) => !quotable(name)) || new Set(names).size < names.length) return null;
    const into = list(names);
    if (value.lambda) return this.then && `Make a small function and call it ${into}.`;
    if (value.yields) return this.yielded(` What's sent back goes in ${into}.`);
    if (value.k === "call" && this.then && this.makes(value.name, to[0])) return `Make a new ${value.name} and put it in ${into}.`;
    if (!this.alone) return this.waits(`put the answer in ${into}`, `use the answer to set ${into}`);
    const made = to.map((target) => this.became(target));
    const v = made[0];
    if (made.some((m) => m === undefined || !same(m, v))) return null;
    if (onlyReads(value)) {
      const read = look(value, this.step);
      if (read !== undefined && !same(read, v)) return null;
    }
    const taken = value.k === "call" && this.taken(value, into, v);
    if (taken) return taken;
    const text = this.value(v, this.then);
    if (to.length === 1 && to[0].k === "item") return this.put(to[0], v, text);
    const from = this.source(value, v, t);
    const start = `Set ${into} to`;
    if (from && value.k === "op") return `${start} ${text}, which is ${from}.`;
    if (value.k === "len") return `${start} ${text}, the length of ${this.label(value.a)}.`;
    return from && from !== text ? `${start} ${from}, which is ${text}.` : `${start} ${text}.`;
  }

  /** Whether `target` got a new object of this class. A class can also hand back an old one. */
  makes(name, target) {
    const v = this.shapes.classes.includes(name) ? this.became(target) : undefined;
    return isRef(v) && !Object.hasOwn(this.step.heap, v.ref) && entryOf(v, this.then)?.class === name;
  }

  /** How to describe where a value came from, if that adds anything. */
  source(value, v, t) {
    if (value.k === "const" || value.k === "code") return null;
    if (value.k === "op") return this.worked(value, v);
    if (["name", "attr", "item"].includes(value.k)) return this.quote(this.label(value));
    return ["call", "slice"].includes(value.k) ? this.quote(t) : null;
  }

  /** The value that `target` had once the line was done. */
  became(target) {
    if (target.k === "name") return look(target, this.then);
    // Find the list or object first: the line may have changed the names that lead to it.
    const holder = look(target.of, this.step);
    const entry = entryOf(holder, this.then);
    if (!entry || !onlyReads(target)) return undefined;
    if (target.k === "attr") return entry.type === "object" && !target.hidden && Object.hasOwn(entry.attrs, target.name) ? entry.attrs[target.name] : undefined;
    const key = look(target.key, this.step);
    if (key !== undefined && !isRef(key)) return itemAt(holder, key, this.then);
    // A key such as `(row, column)`: nothing else ran, so the one entry that changed is it.
    const was = entryOf(holder, this.step);
    if (entry.type !== "dict" || was?.type !== "dict" || entry.more || was.more) return undefined;
    const changed = entry.items.filter(([k, v]) => !was.items.some(([l, w]) => same(k, l) && same(v, w)));
    return changed.length === 1 ? changed[0][1] : undefined;
  }

  /** `nums[2] = 5` and `best["A"] = 0` */
  put(target, v, text) {
    const holder = look(target.of, this.step);
    const old = itemAt(holder, look(target.key, this.step), this.step);
    const label = this.label(target);
    const entry = entryOf(holder, this.step);
    if (entry?.type === "dict" && !entry.more && old === undefined && entryOf(holder, this.then).items.length === entry.items.length + 1) {
      const key = look(target.key, this.step);
      if (key !== undefined && !isRef(key)) return `Add ${this.value(key)} to ${this.label(target.of)}, with the value ${text}.`;
    }
    if (old !== undefined && !isRef(old) && !isRef(v) && !same(old, v)) return `Change ${label} from ${this.value(old)} to ${text}.`;
    return `Set ${label} to ${text}.`;
  }

  unpack(target) {
    return this.unpacked(target) ?? (this.then && this.quote(target.t) ? `Work out the right side first, then set ${target.t}.` : null);
  }

  unpacked({ parts }) {
    const names = parts.map((part) => (["name", "attr", "item"].includes(part.k) ? this.label(part) : null));
    if (names.some((name) => !quotable(name)) || new Set(names).size < names.length) return null;
    if (!this.alone) return this.waits(`put the answers in ${list(names)}`, `use the answer to set ${list(names)}`);
    // `a.next, a = b, a.next` moves `a` along the way, so where it led is no longer sure.
    const moved = parts.filter((part) => part.k === "name").map((part) => part.id);
    if (moved.length && moved.length < parts.length) return null;
    const made = parts.map((part) => this.became(part));
    if (made.some((v) => v === undefined)) return null;
    const { value } = this.shape;
    const gone = value.k === "call" && this.removed(value);
    const inside = gone && itemsOf(gone.v, this.step);
    if (inside && alike(inside, made)) {
      return `Take the ${gone.at === 0 ? "first" : "last"} item off ${gone.label}: ${list(names.map((n, i) => `${n} = ${this.value(made[i], this.then, true)}`))}.`;
    }
    return `Set ${list(names.map((n, i) => `${n} to ${this.value(made[i], this.then)}`))}.`;
  }

  say_swap() {
    const { a, b } = this.shape;
    // `n.next, n = n, n.next` moves n along the way, so it isn't a plain swap.
    const leads = (e, name) => e && (e.k === "name" ? e.id === name : leads(e.of, name) || leads(e.key, name) || leads(e.a, name) || leads(e.b, name));
    if ((a.k === "name" && b.k !== "name" && leads(b, a.id)) || (b.k === "name" && a.k !== "name" && leads(a, b.id))) {
      return this.then && `Work out the right side first, then set ${this.words(a)} and ${this.words(b)}.`;
    }
    const [x, y] = [look(a, this.step), look(b, this.step)];
    if (x === undefined || y === undefined || !this.alone) return null;
    if (!same(this.became(a), y) || !same(this.became(b), x)) return null;
    const names = [this.label(a), this.label(b)];
    if (names[0] === names[1]) return `Swap ${names[0]} with itself, so nothing changes.`;
    return `Swap ${names[0]} and ${names[1]}, which are ${this.value(x)} and ${this.value(y)}.`;
  }

  say_change() {
    const { to, op, value, t } = this.shape;
    const label = this.label(to);
    if (!quotable(label)) return null;
    if (!this.alone) return this.quote(t) && this.then && op === "+" ? `Work out ${t} and add it to ${label}.` : this.waits(`update ${label}`);
    const [old, by, now] = [look(to, this.step), look(value, this.step), this.became(to)];
    if (now === undefined) return null;
    const text = this.value(now, this.then);
    if (typeof old === "number" && typeof by === "number" && by > 0 && typeof now === "number") {
      const n = this.value(by);
      if (op === "+" && now === old + by) return `Add ${n} to ${label}, making it ${text}.`;
      if (op === "-" && now === old - by) return `Take ${n} away from ${label}, making it ${text}.`;
      if (op === "*" && now === old * by) return `Multiply ${label} by ${n}, making it ${text}.`;
      if (op === "//" && now === Math.floor(old / by)) return `Divide ${label} by ${n} and round down, making it ${text}.`;
    }
    if (old === undefined || isRef(now)) return `Update ${label} to ${text}.`;
    return `Change ${label} from ${this.value(old)} to ${text}.`;
  }

  say_return() {
    const { value, t } = this.shape;
    if (this.then && this.then.event !== "return") return null; // a `finally` runs first, and could change it
    if (!value) return this.then && `Stop here, and leave ${this.quote(this.step.stack.at(-1).func, 30) ?? "the function"}.`;
    if (!this.alone) return this.waits("return the answer", "use the answer to work out what to return");
    const v = this.then.value;
    const text = this.value(v, this.then);
    const from = this.source(value, v, t) ?? (value.k === "code" || value.k === "len" ? this.quote(t) : null);
    if (value.k === "op" && from) return `Return ${text}, which is ${from}.`;
    return from && from !== text ? `Return ${from}, which is ${text}.` : `Return ${text}.`;
  }

  /**
   * A line that has to wait for a call. The answer isn't given away before it's
   * worked out. `next` is what's done with it, and `uses` is for a line that does
   * more to it first, such as `1 + depth(node)`.
   */
  waits(next, uses = next) {
    const call = this.calling();
    const { value, calls } = this.shape;
    const whole = value?.k === "call" && value.name === calls[0]?.[0];
    if (call) return this.then ? `${call}, then ${whole ? next : uses}.` : `${call}.`;
    const t = this.quote(this.shape.t, 50);
    return this.then ? `Work out ${t ?? "the value"}, then ${next}.` : null;
  }

  say_do() {
    const { value } = this.shape;
    if (value.name === "print" && value.builtin) return this.printed();
    if (!this.alone) { const call = this.calling(); return call ? `${call}.` : this.runs(); }
    return this.taken(value) || this.added(value) || this.runs();
  }

  /** The last resort for a call: what it's called, and what it changed. */
  runs() {
    const { value } = this.shape;
    if (!this.then) return null;
    const t = this.quote(value.t, 60) ?? value.name;
    const holder = this.alone && value.on && look(value.on, this.step);
    const [was, is] = [entryOf(holder, this.step), entryOf(holder, this.then)];
    return was?.items && is !== was && !was.more && !is.more ? `Run ${t}, which makes ${this.label(value.on)} ${this.value(holder, this.then)}.` : `Run ${t}.`;
  }

  printed() {
    if (!this.then) return this.alone === false ? this.calling() && `${this.calling()}.` : null;
    if (!this.alone) return this.waits("print the result") ?? "Work out what to print, then print it.";
    const text = this.captions.trace.stdout.slice(this.step.out, this.then.out);
    if (!text || text.includes("[Output cut here")) return null; // nothing is kept once there's too much
    const lines = text.replace(/\n$/, "").split("\n");
    if (lines.length > 1) return `Print ${plural(lines.length, "line")}.`;
    return lines[0].trim() ? `Print “${clip(lines[0], this.room + 24)}”.` : "Print a blank line.";
  }

  /** Where a call works on, before and after: the list in `nums.append(1)` or `heappush(heap, 1)`. */
  holder(call) {
    const heap = HEAPS.includes(call.name);
    const e = heap ? call.args?.[0] : call.on;
    if (!e || !this.alone || !onlyReads(e)) return null;
    const v = look(e, this.step);
    const [was, is] = [entryOf(v, this.step), entryOf(v, this.then)];
    if (!was?.items || !is?.items || was.more || is.more) return null;
    return { type: was.type, label: this.label(e), was: was.items, is: is.items, args: heap ? call.args.slice(1) : call.args, now: v };
  }

  /** What pop() or one of its relations took off an end, checked against what was left. */
  removed(call) {
    const on = this.holder(call);
    const first = ["popleft", "heappop"].includes(call.name);
    if (!on?.args || !["list", "deque"].includes(on.type) || (!first && call.name !== "pop") || on.is.length !== on.was.length - 1) return null;
    const index = first ? 0 : on.args.length ? look(on.args[0], this.step) : -1;
    if (typeof index !== "number") return null;
    const at = index < 0 ? index + on.was.length : index;
    // A heap rearranges itself, but it always gives its first item.
    if (on.was[at] === undefined || (call.name !== "heappop" && !alike(on.is, on.was.toSpliced(at, 1)))) return null;
    const last = at === on.was.length - 1;
    if (!first && !last && at !== 0) return { v: on.was[at], label: on.label, place: `out of ${on.label} at index ${at}` };
    const front = first || !last;
    return { v: on.was[at], at: front ? 0 : at, label: on.label, place: `off the ${front ? "front" : "end"} of ${on.label}` };
  }

  /** A caption for pop() and its relations. `into` and `got` say where it went. */
  taken(call, into = null, got = undefined) {
    const gone = this.removed(call);
    if (gone) return into && !same(gone.v, got) ? null : `Take ${this.value(gone.v)} ${gone.place}${into ? `, and put it in ${into}` : ""}.`;
    const on = this.holder(call);
    if (on?.type !== "dict" || call.name !== "pop" || !on.args?.length) return null;
    const key = look(on.args[0], this.step);
    const pair = key !== undefined && on.was.find(([k]) => same(k, key));
    if (!pair || on.is.some(([k]) => same(k, key)) || (into && !same(pair[1], got))) return null;
    return `Take ${this.value(key)} out of ${on.label}${into ? `, and put its value, ${this.value(got, this.then)}, in ${into}` : ""}.`;
  }

  /** append() and its relations, checked against what the collection held afterwards. */
  added(call) {
    const on = this.holder(call);
    if (!on || on.args?.length !== 1) return null;
    const { was, is, label } = on;
    const given = look(on.args[0], this.step);
    const more = is.length - was.length;
    if (call.name === "append" && more === 1 && alike(is.slice(0, -1), was)) {
      return `Add ${this.value(is.at(-1), this.then)} to the end of ${label}.`;
    }
    if (call.name === "appendleft" && more === 1 && alike(is.slice(1), was)) return `Add ${this.value(is[0], this.then)} to the front of ${label}.`;
    if (call.name === "extend" && more > 0 && alike(is.slice(0, was.length), was)) return `Add ${plural(more, "item")} to the end of ${label}.`;
    if (call.name === "heappush" && more === 1) {
      const made = is.find((v) => !was.some((w) => same(v, w)));
      return made === undefined ? null : `Add ${this.value(made, this.then)} to ${label}.`;
    }
    if (call.name === "add" && on.type === "set") {
      if (more === 1) {
        const made = is.find((v) => !was.some((w) => same(v, w)));
        return made === undefined ? null : `Add ${this.value(made, this.then)} to ${label}.`;
      }
      return given !== undefined && !isRef(given) && was.some((v) => equal(v, given)) ? `${this.value(given)} is already in ${label}, so nothing changes.` : null;
    }
    if (call.name === "remove" && more === -1 && given !== undefined && !isRef(given)) return `Take ${this.value(given)} out of ${label}.`;
    return null;
  }

  say_def() { return this.shape.dressed ? this.then && `Define the function ${this.shape.name}.` : `Define the function ${this.shape.name}. It doesn't run until something calls it.`; }
  say_class() { return this.then && `Define ${this.shape.name}, a new kind of object.`; }
  say_break() { return "Leave the loop now."; }
  say_continue() { return "Skip the rest of this turn, and go back to the top of the loop."; }
  say_pass() { return "Do nothing, and move on."; }
  say_try() { return "Try the lines inside, and be ready if one of them raises an error."; }
  say_del() { return this.then && this.quote(this.shape.t) ? `Delete ${this.shape.t}.` : null; }
  say_assert() { return this.alone && this.quote(this.shape.t) ? `Check that ${this.shape.t}. It holds, so carry on.` : null; }

  say_yield() {
    return this.yielded();
  }

  yielded(more = "") {
    const step = this.captions.trace.steps[this.captions.after[this.i]];
    if (step?.event !== "yield" || step.raised || this.captions.after[this.i] !== this.i + 1) return null;
    return `Hand back ${this.value(step.value, step)}, then pause${more ? "" : " until the next one is asked for"}.${more}`;
  }

  say_import() {
    const { names, source } = this.shape;
    if (!this.then) return null;
    if (names.includes("*")) return source ? `Load everything from ${source}.` : null;
    return source ? `Load ${list(names)} from ${source}.` : `Load ${list(names)}, ready to use.`;
  }
}
