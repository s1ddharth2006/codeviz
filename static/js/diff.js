// Matches a list's items between two steps, so cells can move and not be redrawn.

import { same } from "./value.js";

/**
 * For each new position, the old position its cell came from, or -1 for a new
 * cell. Where a position keeps its cell but the value differs, it changed.
 */
export function matchItems(before, after) {
  const from = new Array(after.length).fill(-1);
  let start = 0;
  while (start < before.length && start < after.length && same(before[start], after[start])) {
    from[start] = start++;
  }
  let endOld = before.length;
  let endNew = after.length;
  while (endOld > start && endNew > start && same(before[endOld - 1], after[endNew - 1])) {
    from[--endNew] = --endOld;
  }
  if (endOld - start !== endNew - start) {
    // Different lengths: line up what we can, and the rest came or went.
    for (let i = start; i < Math.min(endOld, endNew); i++) from[i] = i;
    return from;
  }

  // Same length: if it's a rearrangement, follow each value to its new place.
  const moved = new Array(after.length).fill(-1);
  const free = new Set();
  for (let i = start; i < endOld; i++) free.add(i);
  for (let i = start; i < endNew; i++) {
    if (same(before[i], after[i])) { moved[i] = i; free.delete(i); }
  }
  let rearranged = true;
  for (let i = start; i < endNew && rearranged; i++) {
    if (moved[i] !== -1) continue;
    const source = [...free].find((j) => same(before[j], after[i]));
    if (source === undefined) rearranged = false;
    else { moved[i] = source; free.delete(source); }
  }
  for (let i = start; i < endNew; i++) from[i] = rearranged ? moved[i] : i;
  return from;
}

/** Like matchItems, but follows each value wherever it goes. Used for heaps,
    where one push or pop moves several items at once. */
export function matchByValue(before, after) {
  const free = new Set(before.keys());
  const from = after.map((v, i) => {
    if (i >= before.length || !same(before[i], v)) return -1;
    free.delete(i);
    return i;
  });
  return from.map((source, i) => {
    if (source !== -1) return source;
    const found = [...free].find((j) => same(before[j], after[i]));
    if (found === undefined) return -1;
    free.delete(found);
    return found;
  });
}

/** True when exactly two cells traded places. */
export function isSwap(from) {
  const moved = from.flatMap((source, i) => (source !== i ? [i] : []));
  return moved.length === 2 && from[moved[0]] === moved[1] && from[moved[1]] === moved[0];
}
