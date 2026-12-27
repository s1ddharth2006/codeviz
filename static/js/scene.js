// Decides which figures to draw for a step, and what goes in each one.

import { heldNodes, idOf, joinEdges, readGraph } from "./graph.js";
import { graphLayout, reachable } from "./layout.js";
import { pointersAt, resolve } from "./trace.js";
import { isRef, nodeLabel, plain } from "./value.js";

const byRef = (a, b) => Number(a.slice(1)) - Number(b.slice(1));

/** Names for everything a frame can see directly: `nums`, `self.items`. */
function namesIn(frame, heap, kinds) {
  const names = new Map();
  const add = (ref, name) => {
    if (!names.has(ref)) names.set(ref, []);
    names.get(ref).push(name);
  };
  for (const [name, v] of Object.entries(frame.locals)) {
    if (!isRef(v)) continue;
    add(v.ref, name);
    const entry = heap[v.ref];
    if (entry?.type === "object" && !kinds[entry.class]) {
      for (const [attr, inner] of Object.entries(entry.attrs)) if (isRef(inner)) add(inner.ref, `${name}.${attr}`);
    }
  }
  return names;
}

export function isGrid(entry, heap) {
  return (
    ["list", "array"].includes(entry.type) &&
    entry.items.length > 0 &&
    entry.items.every((v) => isRef(v) && ["list", "tuple", "array"].includes(heap[v.ref]?.type)) &&
    entry.items.some((v) => heap[v.ref].items.length > 0)
  );
}

// --- Graphs ------------------------------------------------------------------------

const LINK = 92; // pixels for one link, unless the names need more
const SEEN_NAME = /^(visited|seen|explored|done|finished|closed|marked)$/i;

/** Place every node the graph ever has, so none of them move during the run. */
function graphPlaces(trace, key, read) {
  if (trace.layouts[key]) return trace.layouts[key];
  const names = new Map();
  const edges = new Map();
  let before = null;
  for (const step of trace.steps) {
    if (step.heap === before) continue;
    before = step.heap;
    const graph = read(step);
    for (const [id, name] of graph?.names ?? []) names.set(id, name);
    for (const edge of graph?.edges ?? []) edges.set(`${edge.from}>${edge.to}`, edge);
  }
  const ids = [...names.keys()];
  const longest = Math.max(1, ...[...names.values()].map((name) => Math.min(12, name.length)));
  const nodeWidth = Math.max(40, Math.ceil(longest * 8.5) + 16);
  const { spots, closest } = graphLayout(ids, [...edges.values()]);
  const between = [...edges.values()].some((edge) => edge.weight !== null) ? 56 : 28;
  const scale = Math.min(240, Math.max(LINK, nodeWidth + 44, (nodeWidth + between) / closest));
  const points = [...spots.values()];
  const left = Math.min(...points.map((p) => p.x));
  const top = Math.min(...points.map((p) => p.y));
  const sides = labelSides(ids, [...edges.values()], spots);
  // Room at the top for links back to the same node, and for labels up there.
  const loops = [...edges.values()].some((edge) => edge.from === edge.to) ? 26 : 0;
  const above = ids.filter((id) => sides.get(id) === "above").map((id) => 32 - (spots.get(id).y - top) * scale);
  const head = Math.round(Math.max(loops, 0, ...above));
  const placed = new Map(
    [...spots].map(([id, p]) => [id, { x: Math.round((p.x - left) * scale), y: Math.round((p.y - top) * scale) + head }]),
  );
  const ends = [...placed.values()];
  return (trace.layouts[key] = {
    spots: placed,
    sides,
    nodeWidth,
    width: Math.max(...ends.map((p) => p.x)) + nodeWidth + ([...sides.values()].includes("right") ? 56 : 0),
    height: Math.max(...ends.map((p) => p.y)) + 40 + 34,
  });
}

/** The side of each node where a label is furthest from any link. */
function labelSides(ids, edges, spots) {
  const angles = new Map(ids.map((id) => [id, []]));
  for (const { from, to } of edges) {
    if (from === to) { angles.get(from).push(-Math.PI / 2); continue; }
    const a = spots.get(from);
    const b = spots.get(to);
    angles.get(from).push(Math.atan2(b.y - a.y, b.x - a.x));
    angles.get(to).push(Math.atan2(a.y - b.y, a.x - b.x));
  }
  const choices = [["below", Math.PI / 2, 0.2], ["above", -Math.PI / 2, 0.1], ["right", 0, 0]];
  return new Map(ids.map((id) => {
    const room = ([, angle, liking]) =>
      liking + Math.min(Math.PI, ...angles.get(id).map((a) => Math.abs(Math.atan2(Math.sin(a - angle), Math.cos(a - angle)))));
    return [id, choices.reduce((best, choice) => (room(choice) > room(best) ? choice : best))[0]];
  }));
}

/** Which nodes the program has marked, going by a variable such as `visited`. */
function seenNodes(step, toId) {
  const { heap } = step;
  for (const frame of [...step.stack].reverse()) {
    for (const [name, v] of Object.entries(frame.locals)) {
      const entry = isRef(v) ? heap[v.ref] : null;
      const inside = entry?.type === "object" ? Object.entries(entry.attrs).map(([attr, x]) => [attr, x, `${name}.${attr}`]) : [];
      for (const [last, value, full] of [[name, v, name], ...inside]) {
        const marks = SEEN_NAME.test(last) && isRef(value) ? heap[value.ref] : null;
        if (!marks?.items) continue;
        const on = (x) => x?.type !== "bool" || x.repr === "True";
        const flags = marks.type === "list" && marks.items.length && marks.items.every((x) => x?.type === "bool");
        const values = flags
          ? marks.items.flatMap((x, i) => (on(x) ? [i] : []))
          : marks.type === "dict" ? marks.items.filter(([, x]) => on(x)).map(([key]) => key) : marks.items;
        const ids = new Set(values.map(toId).filter((id) => id !== undefined));
        if (ids.size) return { name: full, ids };
      }
    }
  }
  return null;
}

/** Variables naming a node: the `node` in `graph[node]`, or the `nb` looped over. */
function graphLabels(trace, step, ref, names) {
  const mode = trace.graphs.get(ref);
  for (const frame of [...step.stack].reverse()) {
    const wanted = new Set();
    for (const [path, list] of Object.entries(trace.pointers[frame.scope] ?? {})) {
      if (!path.endsWith("[]") && resolve(path, frame, step) === ref) list.forEach((name) => wanted.add(name));
    }
    for (const [path, list] of Object.entries(trace.members?.[frame.scope] ?? {})) {
      if (path.endsWith("[][]") || resolve(path, frame, step) !== ref) continue;
      const place = path.endsWith("[]") && mode === 1 ? 1 : 0;
      for (const [name, at] of list) if (at === null || at === place) wanted.add(name);
    }
    const labels = [];
    for (const [name, v] of Object.entries(frame.locals)) {
      if (!wanted.has(name) && v?.type !== "str") continue;
      const id = idOf(v, step.heap);
      if (names.has(id)) labels.push({ name, ref: id });
    }
    if (labels.length) return labels;
  }
  return [];
}

function dataGraph(trace, step, base, active) {
  const { ref } = base;
  const mode = trace.graphs.get(ref);
  const read = ({ heap }) => (heap[ref] ? readGraph(ref, heap, mode) : null);
  const { names, order, edges } = read(step);
  const toId = (v) => { const id = idOf(v, step.heap); return names.has(id) ? id : undefined; };
  return {
    ...base,
    kind: "graph",
    texts: names,
    edges: joinEdges(edges),
    layout: graphPlaces(trace, ref, read),
    labels: graphLabels(trace, step, ref, names),
    active: new Set([...active].map((i) => order[i])),
    seen: seenNodes(step, toId),
  };
}

function objectGraph(trace, step, figure, many) {
  const read = (at) => {
    const refs = reachable(at, figure.name);
    const names = new Map(refs.map((ref) => [ref, nodeLabel(at.heap[ref], many)]));
    const edges = refs.flatMap((ref) =>
      childrenOf(ref, at.heap, many).filter(({ to }) => names.has(to)).map(({ to, text }) => ({ from: ref, to, weight: text })),
    );
    return { names, edges };
  };
  const { names, edges } = read(step);
  const byLabel = new Map([...names].map(([ref, text]) => [text, ref]));
  const toId = (v) => (isRef(v) ? (names.has(v.ref) ? v.ref : undefined) : byLabel.get(plain(v)));
  return { ...figure, texts: names, edges: joinEdges(edges), layout: graphPlaces(trace, figure.key, read), seen: seenNodes(step, toId) };
}

function childrenOf(ref, heap, many) {
  const holder = heap[ref].attrs[many];
  return isRef(holder ?? null) ? heldNodes(heap[holder.ref], heap, heap[ref].class) ?? [] : [];
}

// --- The whole scene ------------------------------------------------------------------

export function sceneAt(trace, i) {
  const step = trace.steps[i];
  const { heap, stack, active } = step;
  const { kinds } = trace;
  const pointers = pointersAt(trace, step);

  // The innermost frame that can see something gets to name it.
  const names = new Map();
  const perFrame = stack.map((frame) => namesIn(frame, heap, kinds)).reverse();
  for (const frameNames of perFrame) {
    for (const [ref, list] of frameNames) if (!names.has(ref)) names.set(ref, list);
  }

  const cells = new Map();
  for (const [ref, index] of active.cells) {
    if (!cells.has(ref)) cells.set(ref, new Set());
    cells.get(ref).add(index);
  }
  const activeCells = (ref) => cells.get(ref) ?? new Set();

  const grids = [...names.keys()].filter((ref) => heap[ref] && !trace.graphs.has(ref) && isGrid(heap[ref], heap));
  const gridRows = new Set(grids.flatMap((ref) => heap[ref].items.map((v) => v.ref)));

  const figures = [];
  for (const ref of [...names.keys()].sort(byRef)) {
    const entry = heap[ref];
    if (!entry || gridRows.has(ref)) continue;
    const base = { key: ref, ref, entry, name: names.get(ref).join(", "), heap };
    if (entry.type === "object") {
      if (!kinds[entry.class]) figures.push({ ...base, kind: "map", active: new Set() });
    } else if (trace.graphs.has(ref) && entry.items.length) {
      figures.push(dataGraph(trace, step, base, activeCells(ref)));
    } else if (entry.type === "dict") {
      figures.push({ ...base, kind: "map", active: activeCells(ref) });
    } else if (entry.type === "set" || entry.type === "frozenset") {
      figures.push({ ...base, kind: "map", active: new Set() });
    } else if (grids.includes(ref)) {
      const columns = entry.items.map((v) => pointers[v.ref]?.columns).find(Boolean) ?? pointers[ref]?.columns ?? [];
      figures.push({
        ...base,
        kind: "grid",
        rows: entry.items.map((v) => ({ ref: v.ref, items: heap[v.ref].items, active: activeCells(v.ref) })),
        rowPointers: pointers[ref]?.rows ?? [],
        columnPointers: columns,
      });
    } else {
      figures.push({
        ...base,
        kind: "array",
        info: trace.arrays[ref],
        pointers: pointers[ref]?.rows ?? [],
        active: activeCells(ref),
      });
    }
    if (trace.heapRefs.has(ref) && entry.type === "list" && entry.items.length) {
      figures.push({ ...base, kind: "heap", info: trace.arrays[ref], pointers: pointers[ref]?.rows ?? [], active: activeCells(ref) });
    }
  }

  for (const [className, kind] of Object.entries(kinds)) {
    const refs = reachable(step, className);
    if (!refs.length) continue;
    const inFigure = new Set(refs);
    const labelled = perFrame.find((frameNames) => refs.some((ref) => frameNames.has(ref)));
    const labels = [];
    for (const ref of refs) for (const name of labelled?.get(ref) ?? []) labels.push({ name, ref });
    const figure = {
      key: `class:${className}`,
      kind: kind.shape,
      name: className,
      refs,
      heap,
      links: kind.links,
      back: kind.back,
      many: kind.many,
      children: kind.many ? new Map(refs.map((ref) => [ref, childrenOf(ref, heap, kind.many)])) : null,
      lanes: trace.lanes[className]?.[i],
      labels,
      labelRows: trace.labelRows[className] ?? 1,
      textLength: trace.nodeText[className] ?? 1,
      active: new Set(active.objs.filter((ref) => inFigure.has(ref))),
    };
    figures.push(kind.shape === "graph" ? objectGraph(trace, step, figure, kind.many) : figure);
  }
  return figures;
}
