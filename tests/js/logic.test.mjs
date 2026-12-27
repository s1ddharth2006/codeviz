// Run with: node --test tests/js/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkOutput, describeCheck } from "../../static/js/check.js";
import { isSwap, matchItems } from "../../static/js/diff.js";
import { EXAMPLES, openingStep } from "../../static/js/examples.js";
import { sceneAt } from "../../static/js/scene.js";
import { buildTrace } from "../../static/js/trace.js";
import { show } from "../../static/js/value.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const python = process.env.PYTHON ?? "python";

/** Trace a program with the real tracer. */
function trace(source) {
  const program = "import sys, tracer; sys.stdout.reconfigure(encoding='utf-8'); print(tracer.run_json(sys.stdin.buffer.read().decode()))";
  const out = execFileSync(python, ["-c", program], {
    input: source, encoding: "utf8", maxBuffer: 1e8,
    env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1" },
  });
  return buildTrace(JSON.parse(out));
}
const figure = (t, i, kind) => sceneAt(t, i).find((f) => f.kind === kind);
const lastIndex = (t) => t.steps.length - 1;

test("items are matched between steps", () => {
  assert.deepEqual(matchItems([1, 2, 3], [1, 2, 3]), [0, 1, 2]);
  assert.deepEqual(matchItems([3, 1, 2], [2, 1, 3]), [2, 1, 0]); // swap
  assert.deepEqual(matchItems([1, 2], [1, 2, 3]), [0, 1, -1]); // append
  assert.deepEqual(matchItems([1, 2, 3], [2, 3]), [1, 2]); // pop(0)
  assert.deepEqual(matchItems([1, 3], [1, 2, 3]), [0, -1, 1]); // insert
  assert.deepEqual(matchItems([1, 2, 3], [1, 9, 3]), [0, 1, 2]); // changed in place
  assert.deepEqual(matchItems([], [1]), [-1]);
  assert.deepEqual(matchItems([1], []), []);
});

test("matching never uses one old cell twice", () => {
  for (let round = 0; round < 500; round++) {
    const list = () => Array.from({ length: Math.floor(Math.random() * 7) }, () => Math.floor(Math.random() * 4));
    const used = matchItems(list(), list()).filter((i) => i !== -1);
    assert.equal(new Set(used).size, used.length);
  }
});

test("only a straight trade counts as a swap", () => {
  assert.equal(isSwap(matchItems([3, 1, 2], [2, 1, 3])), true);
  assert.equal(isSwap(matchItems([3, 1, 2], [1, 2, 3])), false);
  assert.equal(isSwap(matchItems([1, 2], [1, 5])), false);
});

test("expected output ignores trailing space only", () => {
  assert.equal(checkOutput("", "x"), null);
  assert.deepEqual(checkOutput("a\nb", "a  \nb\n\n"), { ok: true });
  assert.equal(describeCheck(checkOutput("a\nb", "a\nc")), "Output line 2 is c, not b");
  assert.equal(describeCheck(checkOutput("a\nb", "a")), "Output line 2 is missing: b");
  assert.equal(describeCheck(checkOutput("a", "a\nb")), "Output line 2 is extra: b");
});

test("values read the way Python writes them", () => {
  const t = trace(`
class Node:
    def __init__(self, val): self.val = val
a = [1, "x", 2.0, True, None]
b = (1,)
c = {"k": [1, 2]}
d = set()
e = Node(3)
`);
  const { stack, heap } = t.steps.at(-1);
  const text = Object.fromEntries(Object.entries(stack[0].locals).map(([k, v]) => [k, show(v, heap)]));
  assert.deepEqual(text, { a: "[1, 'x', 2.0, True, None]", b: "(1,)", c: "{'k': [1, 2]}", d: "set()", e: "Node(3)" });
});

for (const example of EXAMPLES) {
  test(`example: ${example.title}`, () => {
    const t = trace(example.code);
    assert.equal(t.error, null);
    assert.deepEqual(checkOutput(example.expected, t.stdout), { ok: true });
    const open = openingStep(example, t.steps);
    assert.ok(open > 0, "openLine is reached");
    // These two only use single numbers, which show in the call stack.
    const numbersOnly = ["factorial", "gcd"].includes(example.id);
    assert.equal(sceneAt(t, open).length > 0, !numbersOnly, "there is something to see there");
    t.steps.forEach((_, i) => sceneAt(t, i)); // no step should throw
  });
}

test("binary search shows left, right and mid", () => {
  const t = trace(EXAMPLES.find((e) => e.id === "binary-search").code);
  const i = t.steps.findIndex((s) => s.line === EXAMPLES.find((e) => e.id === "binary-search").openLine + 1);
  const array = figure(t, i, "array");
  assert.deepEqual(new Set(array.pointers.map((p) => p.name)), new Set(["left", "right", "mid"]));
  assert.deepEqual([...array.active], [5]);
});

test("reversing a list turns the arrows and leaves the boxes alone", () => {
  const t = trace(EXAMPLES.find((e) => e.id === "reverse-list").code);
  const inside = t.steps.map((s, i) => [s, i]).filter(([s]) => s.stack.at(-1).func === "reverse").map(([, i]) => i);
  const lanes = inside.map((i) => JSON.stringify(figure(t, i, "list").lanes));
  assert.equal(new Set(lanes).size, 1);
  const values = figure(t, inside[0], "list").lanes[0].map((ref) => t.steps[inside[0]].heap[ref].attrs.val);
  assert.deepEqual(values, [1, 2, 3, 4]);
});

test("a node inserted into a list sits beside its neighbours", () => {
  const t = trace(`
class Node:
    def __init__(self, val):
        self.val = val
        self.next = None
head = Node(1)
head.next = Node(3)
new = Node(2)
new.next = head.next
head.next = new
first = Node(0)
first.next = head
`);
  const list = figure(t, lastIndex(t), "list");
  assert.deepEqual(list.lanes.map((lane) => lane.map((ref) => list.heap[ref].attrs.val)), [[0, 1, 2, 3]]);
});

test("loops and unusual names don't break the layout", () => {
  const t = trace(`
class Link:
    def __init__(self, data):
        self.data = data
        self.after = None
a = Link(1); b = Link(2)
a.after = b
b.after = a
class T:
    def __init__(self): self.left = None; self.right = None
t = T(); t.left = t
`);
  assert.equal(t.kinds.Link.shape, "list");
  assert.equal(t.kinds.T.shape, "tree");
  t.steps.forEach((_, i) => sceneAt(t, i));
});

test("lists held by objects, grids and dictionaries each get a figure", () => {
  const t = trace(`
class Stack:
    def __init__(self): self.items = []
    def push(self, x): self.items.append(x)
s = Stack()
s.push(4)
grid = [[1, 2], [3, 4]]
r = 1
c = 0
total = grid[r][c]
seen = {"a": [1]}
kinds = {1, 2}
`);
  const at = t.steps.findIndex((s) => s.line === 10);
  const grid = figure(t, at, "grid");
  assert.deepEqual(grid.rowPointers, [{ name: "r", index: 1 }]);
  assert.deepEqual(grid.columnPointers, [{ name: "c", index: 0 }]);
  assert.deepEqual(grid.rows.map((row) => [...row.active]), [[], [0]]);
  const names = sceneAt(t, lastIndex(t)).map((f) => f.name);
  assert.deepEqual(names, ["s", "s.items", "grid", "seen", "kinds"]);
});
