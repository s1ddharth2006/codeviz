// Where the nodes of lists, trees, graphs and heaps go. No drawing here, only positions.

import { isRef } from "./value.js";

/** Every node of one class that the program can still reach, in a steady order. */
export function reachable(step, className) {
  const { heap, stack } = step;
  const seen = new Set();
  const found = [];
  const queue = [];
  const add = (v) => {
    if (isRef(v) && !seen.has(v.ref) && heap[v.ref]) {
      seen.add(v.ref);
      queue.push(v.ref);
    }
  };
  for (const frame of stack) Object.values(frame.locals).forEach(add);
  add(step.value ?? null);
  for (let i = 0; i < queue.length; i++) {
    const entry = heap[queue[i]];
    if (entry.type === "object") {
      if (entry.class === className) found.push(queue[i]);
      Object.values(entry.attrs).forEach(add);
    } else if (entry.type === "dict") {
      for (const [k, v] of entry.items) { add(k); add(v); }
    } else {
      entry.items.forEach(add);
    }
  }
  return found;
}

/**
 * Lanes for linked lists, one set per step.
 *
 * A node keeps its place once it's part of a list, so relinking shows up as
 * arrows changing and not as boxes jumping around. Only a node that has never
 * been linked moves, to sit beside the first node it's linked with. This walks
 * the whole run in order, so a step looks the same however you reach it.
 */
export function listLanes(steps, className, link) {
  let lanes = [];
  const linked = new Set();

  return steps.map((step) => {
    const nodes = reachable(step, className);
    const present = new Set(nodes);
    for (const ref of [...linked]) if (!present.has(ref)) linked.delete(ref);
    lanes = lanes.map((lane) => lane.filter((ref) => present.has(ref))).filter((lane) => lane.length);

    const placed = new Set(lanes.flat());
    for (const ref of nodes) if (!placed.has(ref)) lanes.push([ref]);

    const laneOf = (ref) => lanes.find((lane) => lane.includes(ref));
    const nextOf = (ref) => {
      const v = step.heap[ref].attrs[link];
      return isRef(v) && present.has(v.ref) ? v.ref : null;
    };
    const touched = [];
    for (const a of nodes) {
      const b = nextOf(a);
      if (!b || a === b) continue;
      touched.push(a, b);
      if (linked.has(a) && linked.has(b)) continue;
      const laneA = laneOf(a);
      const laneB = laneOf(b);
      if (laneA === laneB) continue;
      if (!linked.has(a) && laneA.length === 1) {
        laneB.splice(laneB.indexOf(b), 0, a);
        lanes = lanes.filter((lane) => lane !== laneA);
      } else if (!linked.has(b) && laneB.length === 1) {
        laneA.splice(laneA.indexOf(a) + 1, 0, b);
        lanes = lanes.filter((lane) => lane !== laneB);
      } else if (laneA.at(-1) === a && laneB[0] === b) {
        laneA.push(...laneB);
        lanes = lanes.filter((lane) => lane !== laneB);
      }
    }
    for (const ref of touched) linked.add(ref);
    return lanes.map((lane) => [...lane]);
  });
}

/** Column and row for each tree node: columns follow in-order, rows are depth. */
export function treeLayout(refs, heap, links) {
  const inTree = new Set(refs);
  const childrenOf = (ref) =>
    links.map((name) => {
      const v = heap[ref].attrs[name];
      return isRef(v) && inTree.has(v.ref) ? v.ref : null;
    });
  const hasParent = new Set(refs.flatMap(childrenOf).filter(Boolean));
  const spots = new Map();
  const visited = new Set();
  let column = 0;
  let depthMax = 0;

  const place = (ref, depth) => {
    if (!ref || visited.has(ref)) return;
    visited.add(ref);
    const [left, right] = childrenOf(ref);
    place(left, depth + 1);
    spots.set(ref, { column: column++, depth });
    depthMax = Math.max(depthMax, depth);
    place(right, depth + 1);
  };
  const order = (a, b) => Number(a.slice(1)) - Number(b.slice(1));
  refs.filter((ref) => !hasParent.has(ref)).sort(order).forEach((ref) => place(ref, 0));
  // Anything left is in a loop with no way in from the top.
  [...refs].sort(order).forEach((ref) => place(ref, 0));
  return { spots, columns: column, depth: depthMax + 1 };
}

/** Trees with any number of children: leaves side by side, parents centred. */
export function spreadLayout(refs, childrenOf) {
  const inTree = new Set(refs);
  const kids = new Map(refs.map((ref) => [ref, childrenOf(ref).filter((child) => inTree.has(child))]));
  const hasParent = new Set([...kids.values()].flat());
  const spots = new Map();
  const visited = new Set();
  let leaves = 0;
  let depthMax = 0;

  const place = (ref, depth) => {
    visited.add(ref);
    depthMax = Math.max(depthMax, depth);
    const columns = [];
    for (const child of kids.get(ref)) if (!visited.has(child)) columns.push(place(child, depth + 1));
    const column = columns.length ? (columns[0] + columns.at(-1)) / 2 : leaves++;
    spots.set(ref, { column, depth });
    return column;
  };
  const order = [...refs].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  for (const ref of order) if (!hasParent.has(ref)) place(ref, 0);
  for (const ref of order) if (!visited.has(ref)) place(ref, 0); // loops with no way in
  return { spots, columns: leaves, depth: depthMax + 1 };
}

/** Column and row of a heap's item: a full binary tree with `levels` rows. */
export function heapSpot(i, levels) {
  const depth = Math.floor(Math.log2(i + 1));
  const across = i + 1 - 2 ** depth;
  return { column: (2 * across + 1) * 2 ** (levels - 1 - depth) - 1, depth };
}

/**
 * Centres for a graph's nodes, in units of one link. Each pair is pulled towards
 * being as far apart as the number of links between them (stress majorisation).
 * There's nothing random in it, so the same graph always looks the same.
 */
export function graphLayout(ids, edges) {
  const n = ids.length;
  const at = new Map(ids.map((id, i) => [id, i]));
  const near = ids.map(() => new Set());
  for (const { from, to } of edges) {
    if (from === to) continue;
    near[at.get(from)].add(at.get(to));
    near[at.get(to)].add(at.get(from));
  }

  const steps = ids.map((_, start) => {
    const far = new Array(n).fill(0);
    const queue = [start];
    const seen = new Set(queue);
    for (const i of queue) for (const j of near[i]) if (!seen.has(j)) { seen.add(j); far[j] = far[i] + 1; queue.push(j); }
    return far;
  });
  const longest = Math.max(1, ...steps.flat());
  const apart = (i, j) => steps[i][j] || Math.min(longest, 3) + 1; // no path between them

  // Start on a circle, very slightly uneven so nothing gets stuck in balance.
  let points = ids.map((_, i) => {
    const angle = (2 * Math.PI * i) / n;
    const radius = (n / 6) * (1 + ((i * 7) % 5) * 0.03);
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  for (let round = 0; round < 250 && n > 1; round++) {
    points = points.map((p, i) => {
      let x = 0;
      let y = 0;
      let total = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const q = points[j];
        const want = apart(i, j);
        const weight = 1 / (want * want);
        const now = Math.hypot(p.x - q.x, p.y - q.y) || 0.01;
        x += weight * (q.x + (want * (p.x - q.x)) / now);
        y += weight * (q.y + (want * (p.y - q.y)) / now);
        total += weight;
      }
      return { x: x / total, y: y / total };
    });
  }

  // The canvas is wider than it is tall, so turn the long side to lie flat, with
  // the first node towards the left.
  const mean = (key) => points.reduce((sum, p) => sum + p[key], 0) / n;
  const cx = mean("x");
  const cy = mean("y");
  let xx = 0, yy = 0, xy = 0;
  for (const p of points) { xx += (p.x - cx) ** 2; yy += (p.y - cy) ** 2; xy += (p.x - cx) * (p.y - cy); }
  const turn = -0.5 * Math.atan2(2 * xy, xx - yy);
  points = points.map((p) => ({
    x: (p.x - cx) * Math.cos(turn) - (p.y - cy) * Math.sin(turn),
    y: (p.x - cx) * Math.sin(turn) + (p.y - cy) * Math.cos(turn),
  }));
  if (points[0].x > 0) points = points.map((p) => ({ x: -p.x, y: p.y }));

  let closest = Infinity;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) closest = Math.min(closest, Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y));
  return { spots: new Map(ids.map((id, i) => [id, points[i]])), closest };
}
