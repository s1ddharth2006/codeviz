// The stated time and space of the ready-made programs, against the app's own guess.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { pretty } from "../../static/js/cost.js";
import { EXAMPLES } from "../../static/js/examples.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

test("costs read the way people write them", () => {
  assert.equal(pretty("O(n * 2^n)"), "O(n × 2ⁿ)");
  assert.equal(pretty("O(n^2 log n)"), "O(n² log n)");
  assert.equal(pretty("O(V * E)"), "O(V × E)");
  assert.equal(pretty("O(n^1.58)"), "O(n¹·⁵⁸)");
});

test("every program states its time and space, in the menu and in its code", () => {
  assert.equal(new Set(EXAMPLES.map((e) => e.id)).size, EXAMPLES.length);
  for (const { id, about, time, space, code, openLine } of EXAMPLES) {
    assert.ok(about && time.includes("O(") && space.includes("O("), id);
    assert.ok(code.includes(`# Time: ${time}\n# Space: ${space}\n`), id);
    assert.ok(openLine > 4, `${id} opens on a line of its code`);
  }
});

// Where the guess for the whole program says it another way, and why that's fine.
const OTHERWISE = {
  "counting-sort": "O(n + m) O(m)", // m is its name for k
  "two-stack-queue": "O(n) O(n)", // all the calls together
  "list-merge": "O(n) O(1)", // n is both lists
  "doubly-insert": "O(n) O(n)", // builds and prints the list as well
  "doubly-delete": "O(n) O(n)",
  "doubly-reverse": "O(n) O(n)",
  "doubly-traversal": "O(n) O(n)",
  "bst-insert": "O(n * h) O(n * h)", // n inserts, then collects the values in order
  "bst-delete": "O(n * h) O(n * h)",
  trie: "O(n) O(1)",
  "heap-push-pop": "O(n log n) O(n)", // n pushes and pops
  islands: "O(n * m) O(n * m)", // rows and columns
  "union-find": "O(n) O(n)", // n unions
  kruskal: "O(n log n) O(n)", // n is the number of links
  "floyd-warshall": "O(n^3) O(1)",
  "a-star": "O(n * m log (n * m)) O(n * m)", // rows and columns
  knapsack: "O(n * m) O(n * m)",
  "coin-change": "O(n * m) O(m)",
  sieve: "O(n log n) O(n)", // a little over the exact answer
};

test("the guess agrees with the stated answer for every program", () => {
  const program = "import sys, json, complexity; print(json.dumps([complexity.guess(c) for c in json.load(sys.stdin)]))";
  const guesses = JSON.parse(execFileSync(process.env.PYTHON ?? "python", ["-c", program], {
    input: JSON.stringify(EXAMPLES.map((e) => e.code)), encoding: "utf8", maxBuffer: 1e8,
    env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" },
  }));
  const short = (text) => (text.includes("at worst") ? text : text.split(/, |(?<=\)) (?=to |for |on )/)[0]);
  EXAMPLES.forEach(({ id, time, space }, i) => {
    assert.equal(`${guesses[i].time} ${guesses[i].space}`, OTHERWISE[id] ?? `${short(time)} ${short(space)}`, id);
  });
});
