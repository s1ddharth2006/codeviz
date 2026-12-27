// Recognises graphs: dictionaries and lists of neighbours, and node objects that
// hold their neighbours. Nothing here draws.

import { isRef, plain, show } from "./value.js";

export const MAX_NODES = 60;

const HOLDERS = new Set(["list", "tuple", "set", "frozenset", "deque", "dict"]);
const GRAPH_NAME =
  /^(g|(\w*_)?graph(_\w+)?|adj\w*|neighbou?rs?|network|connections?|roads?|routes?|flights?|friends|links|dep(endencie)?s|pre_?req(uisite)?s?)$/i;

export const soundsLikeGraph = (name) => GRAPH_NAME.test(name);

/** Equal values get equal ids, so a tuple used as a key matches a copy of it. */
export const idOf = (v, heap) => show(v, heap, 2, 12);
const nameOf = (v, heap) => (isRef(v) ? show(v, heap, 1, 4) : plain(v));

/** [key, entry holding its neighbours] for each node, or null where there's none. */
function rowsOf(entry, heap) {
  const rows = entry.type === "dict" ? entry.items : entry.items.map((v, i) => [i, v]);
  return rows.map(([key, v]) => [key, isRef(v) && HOLDERS.has(heap[v.ref]?.type) ? heap[v.ref] : null]);
}

/**
 * One neighbour from a node's list. `mode` says how it's written: "whole" for
 * `B`, 0 for `(B, 5)` and 1 for `(5, B)`. `{B: 5}` counts as "whole".
 */
function pick(item, holder, mode, heap) {
  if (holder.type === "dict") return mode === "whole" ? { value: item[0], weight: item[1] } : null;
  if (mode === "whole") return { value: item };
  const pair = isRef(item) ? heap[item.ref] : null;
  if (!pair || !["tuple", "list"].includes(pair.type) || pair.items.length < 2 || pair.items.length > 3) return null;
  return { value: pair.items[mode], weight: pair.items[1 - mode] };
}

/**
 * How this dictionary or list writes its neighbours, or null if it isn't a graph.
 * Plenty of ordinary data is lists inside a dictionary, so every neighbour must
 * also be a key, unless the variable's name says it's a graph.
 */
export function graphMode(ref, heap, named) {
  const entry = heap[ref];
  const isDict = entry?.type === "dict";
  if (!isDict && !(named && entry?.type === "list")) return null;
  if (entry.more || entry.items.length > MAX_NODES) return null;
  const rows = rowsOf(entry, heap);
  if (rows.some(([, holder]) => !holder || holder.more)) return null;
  const items = rows.flatMap(([, holder]) => holder.items.map((item) => [item, holder]));
  if (!items.length) return null;
  if (!isDict && looksLikeMatrix(rows)) return null;

  const kindOf = (v) => (v === null ? "None" : typeof v === "number" ? "int" : isRef(v) ? heap[v.ref]?.type : v.type);
  const keys = new Set(rows.map(([key]) => idOf(key, heap)));
  const keyKind = kindOf(rows[0][0]);
  const read = (mode) => {
    const found = items.map(([item, holder]) => pick(item, holder, mode, heap));
    return found.every(Boolean) ? found.map((p) => p.value) : null;
  };
  const joined = (mode) =>
    rows.some(([key, holder]) => holder.items.some((item) => idOf(pick(item, holder, mode, heap).value, heap) !== idOf(key, heap)));

  for (const strict of [true, false]) {
    if (!strict && !(named && isDict)) break;
    for (const mode of ["whole", 0, 1]) {
      const values = read(mode);
      if (!values || !joined(mode)) continue;
      const fits = strict ? (v) => keys.has(idOf(v, heap)) : (v) => kindOf(v) === keyKind;
      if (values.every(fits)) return mode;
    }
  }
  return null;
}

/** [[0, 1], [1, 0]] is a table of links and is drawn as a grid already. */
function looksLikeMatrix(rows) {
  return (
    rows.every(([, holder]) => holder.items.length === rows.length) ||
    rows.some(([, holder]) => {
      const numbers = holder.items.filter((v) => typeof v === "number");
      return new Set(numbers).size !== numbers.length;
    })
  );
}

/** The nodes and links of a graph as they stand in one step. */
export function readGraph(ref, heap, mode) {
  const rows = rowsOf(heap[ref], heap);
  const names = new Map(rows.map(([key]) => [idOf(key, heap), nameOf(key, heap)]));
  const order = [...names.keys()];
  const edges = [];
  rows.forEach(([, holder], i) => {
    for (const item of holder?.items ?? []) {
      const found = pick(item, holder, mode, heap);
      if (!found) continue;
      const to = idOf(found.value, heap);
      if (!names.has(to)) names.set(to, nameOf(found.value, heap));
      edges.push({ from: order[i], to, weight: found.weight === undefined ? null : nameOf(found.weight, heap) });
    }
  });
  return { names, order, edges };
}

/** A link each way becomes one plain line. A link one way gets an arrow. */
export function joinEdges(edges) {
  const byKey = new Map();
  for (const edge of edges) {
    const key = `${edge.from}>${edge.to}`;
    if (!byKey.has(key)) byKey.set(key, edge);
  }
  const drawn = [];
  for (const [key, { from, to, weight }] of byKey) {
    const back = from === to ? null : byKey.get(`${to}>${from}`);
    const text = weight ?? null;
    if (from === to) drawn.push({ key, from, to, text, arrow: true, loop: true });
    else if (!back) drawn.push({ key, from, to, text, arrow: true });
    else if (back.weight !== weight) drawn.push({ key, from, to, text, arrow: true, bend: true });
    else if (from < to) drawn.push({ key: `${from}-${to}`, from, to, text, arrow: false });
  }
  return drawn;
}

/**
 * Nodes that one node object leads to through a list, set or dictionary it holds,
 * or null if something else is in there. Allows `(node, 5)`, `{"a": node}` and
 * `{node: 5}`, and skips None.
 */
export function heldNodes(holder, heap, className) {
  if (!holder || !HOLDERS.has(holder.type)) return null;
  const isNode = (v) => isRef(v) && heap[v.ref]?.type === "object" && heap[v.ref].class === className;
  const found = [];
  const gaps = holder.type !== "dict" && holder.items.includes(null);
  for (const [i, item] of holder.items.entries()) {
    if (item === null) continue;
    const pair = holder.type === "dict" ? item : isRef(item) && heap[item.ref]?.type === "tuple" ? heap[item.ref].items : null;
    if (isNode(item)) found.push({ to: item.ref, text: gaps ? String(i) : null });
    else if (pair?.length === 2 && isNode(pair[0])) found.push({ to: pair[0].ref, text: nameOf(pair[1], heap) });
    else if (pair?.length === 2 && isNode(pair[1])) found.push({ to: pair[1].ref, text: nameOf(pair[0], heap) });
    else if (pair && holder.type === "dict" && pair[1] === null) continue;
    else return null;
  }
  return found;
}
