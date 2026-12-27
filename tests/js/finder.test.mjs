// Searching the algorithms.
import assert from "node:assert/strict";
import { test } from "node:test";

import { pretty } from "../../static/js/cost.js";
import { EXAMPLES } from "../../static/js/examples.js";
import { find } from "../../static/js/finder.js";

const entries = EXAMPLES.map(({ id, title, group, about, time }) => ({ id, title, group, about, cost: pretty(time.match(/O\((?:[^()]|\([^()]*\))*\)/)[0]) }));
const ids = (query) => find(entries, query).map((entry) => entry.id);

test("finds algorithms by name, in any order and part way through typing", () => {
  assert.equal(ids("bubble")[0], "bubble-sort");
  assert.equal(ids("sort merge")[0], "merge-sort");
  assert.equal(ids("dijk")[0], "dijkstra");
  assert.equal(ids("N QUEENS")[0], "n-queens");
  assert.deepEqual(new Set(ids("bfs")), new Set(["graph-bfs", "path-bfs"]));
  assert.equal(ids("").length, EXAMPLES.length);
  assert.deepEqual(ids("zebra"), []);
});

test("finds them by topic, and by what they do", () => {
  const doubly = ids("doubly");
  for (const { id, group } of entries) if (group === "Doubly linked lists") assert.ok(doubly.includes(id), id);
  assert.ok(ids("halves").includes("binary-search"));
  assert.ok(ids("neighbours").includes("bubble-sort"));
});

test("finds them by cost, however it's written", () => {
  const square = entries.filter((entry) => entry.cost === "O(n²)").map((entry) => entry.id);
  assert.ok(square.length >= 3);
  for (const query of ["O(n^2)", "n²", "o(n²)", "n^2"]) assert.deepEqual(ids(query).slice(0, square.length), square, query);
  assert.ok(ids("O(log n)").includes("binary-search"));
  assert.ok(ids("log n").includes("merge-sort"), "n log n has log n in it");
  assert.ok(!ids("O(n)").slice(0, 5).includes("bubble-sort"));
});
