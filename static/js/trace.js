// Rebuilds full snapshots from the tracer's compact form, and works out facts
// about the whole run that keep the drawing steady from step to step.

import { graphMode, heldNodes, soundsLikeGraph } from "./graph.js";
import { listLanes } from "./layout.js";
import { functionSlots } from "./blocks.js";
import { isRef, nodeLabel, scalar, show } from "./value.js";

const NEXT_NAMES = ["next", "nxt", "next_node", "nextNode"];
const TREE_PAIRS = [["left", "right"], ["l", "r"], ["left_child", "right_child"]];
const BACK_NAMES = ["prev", "previous", "parent", "random"];
const CHILD_NAMES = ["children", "childs", "kids", "branches", "subtrees", "nodes"];
const HEAP_NAME = /(^|_)(heap|pq)$|^(heap|priority_queue)/i;

/**
 * An object to look names up in. An ordinary one already has a `constructor` and a
 * `toString`, which a program can use as names for things of its own.
 */
const bare = (from) => Object.assign(Object.create(null), from);

export function buildTrace(result) {
  let heap = {};
  const steps = result.steps.map((step) => {
    if (Object.keys(step.heap).length) heap = { ...heap, ...step.heap };
    return { ...step, heap };
  });
  const kinds = nodeKinds(result.steps);
  const trace = {
    ...result, steps, kinds, slots: functionSlots(steps),
    lanes: bare(), arrays: bare(), nodeText: bare(), labelRows: bare(), layouts: bare(),
    pointers: bare(result.pointers), members: bare(result.members), heaps: bare(result.heaps),
  };

  for (const [name, kind] of Object.entries(kinds)) {
    if (kind.shape === "list") trace.lanes[name] = listLanes(steps, name, kind.links[0]);
  }
  measure(trace, result.steps);
  findGraphsAndHeaps(trace);
  return trace;
}

/** Decide which classes are linked-list nodes or tree nodes. */
export function nodeKinds(steps) {
  const seen = bare(); // class -> attribute -> { self: points to the same class, only: nothing but nodes or None }
  for (const step of steps) {
    for (const entry of Object.values(step.heap)) {
      if (entry.type !== "object") continue;
      const attrs = (seen[entry.class] ??= bare());
      for (const [name, v] of Object.entries(entry.attrs)) {
        const info = (attrs[name] ??= { targets: new Set(), only: true });
        if (isRef(v)) info.targets.add(v.ref);
        else if (v !== null) info.only = false;
      }
    }
  }
  const last = {};
  const fullest = {}; // each collection when it held the most
  for (const step of steps) {
    for (const [ref, entry] of Object.entries(step.heap)) {
      last[ref] = entry;
      if (entry.items && entry.items.length >= (fullest[ref]?.items.length ?? 0)) fullest[ref] = entry;
    }
  }
  const classOf = Object.fromEntries(Object.entries(last).map(([ref, entry]) => [ref, entry.class]));

  const kinds = bare();
  for (const [name, attrs] of Object.entries(seen)) {
    const links = Object.keys(attrs).filter(
      (a) => attrs[a].only && [...attrs[a].targets].every((ref) => classOf[ref] === name),
    );
    const pair = TREE_PAIRS.find((p) => p.every((a) => links.includes(a)));
    const next = NEXT_NAMES.find((a) => links.includes(a));
    const own = links.filter((a) => attrs[a].targets.size && !BACK_NAMES.includes(a));
    const many = manyNodes(name, attrs, fullest, last);
    if (pair) kinds[name] = { shape: "tree", links: pair };
    else if (next) kinds[name] = { shape: "list", links: [next], back: ["prev", "previous"].find((a) => links.includes(a)) };
    else if (many) kinds[name] = { shape: isShared(name, many, last) ? "graph" : "tree", links: [], many };
    else if (own.length === 2) kinds[name] = { shape: "tree", links: own };
    else if (own.length === 1) kinds[name] = { shape: "list", links: own };
  }
  return kinds;
}

/** The attribute that holds a collection of nodes of the same class, if any. */
function manyNodes(name, attrs, fullest, last) {
  const nodesIn = (ref) => heldNodes(fullest[ref], last, name);
  const holders = Object.keys(attrs).filter(
    (a) => attrs[a].only && attrs[a].targets.size && !/parent|prev|ancestor/i.test(a) && [...attrs[a].targets].every(nodesIn),
  );
  const known = (a) => CHILD_NAMES.includes(a) || soundsLikeGraph(a);
  const filled = holders.filter((a) => [...attrs[a].targets].some((ref) => nodesIn(ref).length));
  return filled.find(known) ?? filled[0] ?? holders.find(known);
}

/** A tree's nodes have one parent each and no way round in a circle. */
function isShared(name, many, last) {
  if (soundsLikeGraph(many)) return true;
  if (CHILD_NAMES.includes(many)) return false;
  const parent = new Map();
  for (const [ref, entry] of Object.entries(last)) {
    if (entry.type !== "object" || entry.class !== name || !isRef(entry.attrs[many] ?? null)) continue;
    for (const { to } of heldNodes(last[entry.attrs[many].ref], last, name) ?? []) {
      if (parent.has(to)) return true;
      parent.set(to, ref);
    }
  }
  return [...parent.keys()].some((start) => {
    let at = parent.get(start);
    for (let i = 0; i < parent.size && at && at !== start; i++) at = parent.get(at);
    return at === start;
  });
}

/**
 * Pick out the lists used as heaps, and the dictionaries and lists that hold a
 * graph. Decided once for the whole run, so a picture never changes kind.
 */
function findGraphsAndHeaps(trace) {
  trace.heapRefs = new Set();
  trace.graphs = new Map(); // ref -> how it writes its neighbours
  const { steps } = trace;
  if (!steps.length) return;

  const names = new Map();
  const note = (v, name, step) => {
    if (!isRef(v)) return;
    const type = step.heap[v.ref]?.type;
    if (type !== "list" && type !== "dict") return;
    if (!names.has(v.ref)) names.set(v.ref, new Set());
    names.get(v.ref).add(name);
  };
  for (const step of steps) {
    for (const frame of step.stack) {
      for (const [name, v] of Object.entries(frame.locals)) {
        note(v, name, step);
        const entry = isRef(v) ? step.heap[v.ref] : null;
        if (entry?.type === "object" && !trace.kinds[entry.class]) {
          for (const [attr, inner] of Object.entries(entry.attrs)) note(inner, attr, step);
        }
      }
      for (const path of trace.heaps?.[frame.scope] ?? []) {
        const ref = path.endsWith("[]") ? null : resolve(path, frame, step);
        if (ref) trace.heapRefs.add(ref);
      }
    }
  }

  // The end of the run is the best place to look, but an algorithm may take its
  // graph apart, so try some earlier steps too.
  const spread = Array.from({ length: 24 }, (_, i) => steps[Math.floor((i / 24) * steps.length)]).reverse();
  for (const [ref, given] of names) {
    if (steps.at(-1).heap[ref].type === "list" && [...given].some((name) => HEAP_NAME.test(name))) trace.heapRefs.add(ref);
    const named = [...given].some(soundsLikeGraph);
    for (const { heap } of [steps.at(-1), ...spread]) {
      const mode = heap[ref] ? graphMode(ref, heap, named) : null;
      if (mode !== null) { trace.graphs.set(ref, mode); break; }
    }
  }
}

/** A variable of a function, or else one of the main program. */
function localOf(name, frame, step) {
  const locals = [frame.locals, step.stack[0].locals].find((l) => Object.hasOwn(l, name));
  return locals?.[name];
}

/** Find `nums`, `self.items` or `grid[]` starting from one stack frame. */
export function resolve(path, frame, step) {
  const plain = path.replaceAll("[]", "");
  const [name, attr] = plain.split(".");
  let v = localOf(name, frame, step);
  if (attr !== undefined) {
    const { attrs } = (isRef(v) && step.heap[v.ref]) || {};
    v = attrs && Object.hasOwn(attrs, attr) ? attrs[attr] : undefined;
  }
  return isRef(v) ? v.ref : null;
}

/** Index variables pointing into collections: ref -> { rows: [], columns: [] }. */
export function pointersAt(trace, step) {
  const found = {};
  for (let f = step.stack.length - 1; f >= 0; f--) {
    const frame = step.stack[f];
    const here = {};
    for (const [path, names] of Object.entries(trace.pointers[frame.scope] ?? {})) {
      const ref = resolve(path, frame, step);
      if (!ref || found[ref]) continue;
      const list = path.endsWith("[]") ? "columns" : "rows";
      for (const name of names) {
        const index = localOf(name, frame, step);
        if (typeof index !== "number") continue;
        const into = (here[ref] ??= { rows: [], columns: [] })[list];
        if (!into.some((p) => p.name === name)) into.push({ name, index });
      }
    }
    Object.assign(found, here);
  }
  return found;
}

/** The largest sizes each figure reaches, so it doesn't resize while playing. */
function measure(trace, compactSteps) {
  const arrayOf = (ref) => (trace.arrays[ref] ??= { length: 0, text: 1, pointers: 0, before: false, after: false });

  trace.steps.forEach((step, i) => {
    for (const [ref, entry] of Object.entries(compactSteps[i].heap)) {
      if (entry.type === "object") {
        const kind = trace.kinds[entry.class];
        if (kind) {
          trace.nodeText[entry.class] = Math.max(trace.nodeText[entry.class] ?? 1, nodeLabel(entry, kind.many).length);
        }
      } else if (entry.type !== "dict") {
        const info = arrayOf(ref);
        info.length = Math.max(info.length, entry.items.length);
        for (const item of entry.items) {
          info.text = Math.max(info.text, isRef(item) ? show(item, step.heap, 1, 3).length : scalar(item).length);
        }
      }
    }
    for (const [ref, { rows }] of Object.entries(pointersAt(trace, step))) {
      const info = arrayOf(ref);
      const length = step.heap[ref]?.items?.length ?? 0;
      const shown = rows.filter((p) => p.index >= -1 && p.index <= length);
      // Labels only stack up when they point at the same cell or the next one.
      for (const p of shown) {
        const near = shown.filter((q) => Math.abs(q.index - p.index) <= 1).length;
        info.pointers = Math.max(info.pointers, Math.min(4, near));
      }
      info.before ||= shown.some((p) => p.index === -1);
      info.after ||= shown.some((p) => p.index === length);
    }
    const counts = {};
    for (const v of Object.values(step.stack.at(-1).locals)) {
      if (isRef(v)) counts[v.ref] = (counts[v.ref] ?? 0) + 1;
    }
    for (const [ref, count] of Object.entries(counts)) {
      const name = step.heap[ref]?.class;
      if (trace.kinds[name]) trace.labelRows[name] = Math.min(3, Math.max(trace.labelRows[name] ?? 1, count));
    }
  });
}
