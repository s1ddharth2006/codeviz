// Graphs, heaps and trees with many children. Run with: node --test tests/js/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { matchByValue } from "../../static/js/diff.js";
import { EXAMPLES, openingStep } from "../../static/js/examples.js";
import { graphLayout, heapSpot, spreadLayout } from "../../static/js/layout.js";
import { topIn } from "../../static/js/render/dom.js";
import { sceneAt } from "../../static/js/scene.js";
import { buildTrace } from "../../static/js/trace.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function trace(source) {
  const program = "import sys, tracer; print(tracer.run_json(sys.stdin.buffer.read().decode()))";
  const out = execFileSync(process.env.PYTHON ?? "python", ["-c", program], {
    input: source, encoding: "utf8", maxBuffer: 1e8,
    env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" },
  });
  const t = buildTrace(JSON.parse(out));
  assert.equal(t.error, null);
  t.scenes = t.steps.map((_, i) => sceneAt(t, i)); // every step must draw
  return t;
}
const kindsIn = (t) => [...new Set(t.scenes.flat().map((f) => f.kind))].sort();
const last = (t, kind) => t.scenes.at(-1).find((f) => f.kind === kind);
const links = (figure) => figure.edges.map((e) => `${figure.texts.get(e.from)}${e.arrow ? ">" : "-"}${figure.texts.get(e.to)}${e.text ? ` ${e.text}` : ""}`).sort();

// --- Graphs ---

const BFS = `from collections import deque
graph = {"A": ["B", "C"], "B": ["A", "D"], "C": ["A", "D"], "D": ["B", "C", "E"], "E": ["D"]}
def bfs(start):
    visited = {start}
    queue = deque([start])
    while queue:
        node = queue.popleft()
        for nb in graph[node]:
            if nb not in visited:
                visited.add(nb)
                queue.append(nb)
bfs("A")
`;

test("a dictionary of neighbours is drawn as a graph", () => {
  const t = trace(BFS);
  assert.deepEqual(links(last(t, "graph")), ["A-B", "A-C", "B-D", "C-D", "D-E"]);
  const at = t.steps.findIndex((s) => s.line === 10);
  const graph = t.scenes[at].find((f) => f.kind === "graph");
  const named = Object.fromEntries(graph.labels.map((l) => [l.name, graph.texts.get(l.ref)]));
  assert.deepEqual(named, { start: "A", node: "A", nb: "B" });
  assert.deepEqual([graph.seen.name, [...graph.seen.ids].map((id) => graph.texts.get(id))], ["visited", ["A"]]);
  const loop = t.scenes[t.steps.findIndex((s) => s.line === 8)].find((f) => f.kind === "graph");
  assert.deepEqual([...loop.active].map((id) => loop.texts.get(id)), ["A"]);
});

test("nodes never move while the graph is built", () => {
  const t = trace(`from collections import defaultdict
g = defaultdict(list)
for a, b in [(1, 2), (2, 3), (3, 1), (3, 4)]:
    g[a].append(b)
    g[b].append(a)
`);
  const seen = new Map();
  for (const figure of t.scenes.flat().filter((f) => f.kind === "graph")) {
    for (const id of figure.texts.keys()) {
      const spot = JSON.stringify(figure.layout.spots.get(id));
      assert.equal(seen.get(id) ?? spot, spot);
      seen.set(id, spot);
    }
  }
  assert.equal(seen.size, 4);
  assert.deepEqual(links(last(t, "graph")), ["1-2", "1-3", "2-3", "3-4"]);
});

test("weights are read however they're written", () => {
  const same = ["A-B 4", "B>C 1"];
  for (const source of [
    'g = {"A": [("B", 4)], "B": [("A", 4), ("C", 1)], "C": []}',
    'g = {"A": [(4, "B")], "B": [(4, "A"), (1, "C")], "C": []}',
    'g = {"A": {"B": 4}, "B": {"A": 4, "C": 1}, "C": {}}',
  ]) assert.deepEqual(links(last(trace(source), "graph")), same, source);
  const uneven = last(trace('g = {"A": {"B": 4}, "B": {"A": 9}}'), "graph");
  assert.deepEqual(links(uneven), ["A>B 4", "B>A 9"]);
  assert.ok(uneven.edges.every((e) => e.bend));
});

test("other ways of writing a graph", () => {
  assert.deepEqual(links(last(trace("graph = [[1, 2], [3], [3], []]"), "graph")), ["0>1", "0>2", "1>3", "2>3"]);
  assert.deepEqual(links(last(trace("m = {(0, 0): [(0, 1)], (0, 1): [(0, 0)]}"), "graph")), ["(0, 0)-(0, 1)"]);
  // By name, places that only ever appear as neighbours are allowed.
  assert.deepEqual(links(last(trace('graph = {"a": ["b"], "b": ["c"]}'), "graph")), ["a>b", "b>c"]);
  assert.deepEqual(links(last(trace('g = {"a": ["a", "b"], "b": []}'), "graph")), ["a>a", "a>b"]);
});

test("node objects that hold their neighbours", () => {
  const t = trace(`class Node:
    def __init__(self, name):
        self.name = name
        self.neighbors = []
a, b, c = Node("a"), Node("b"), Node("c")
for x, y in ((a, b), (b, c), (c, a)):
    x.neighbors.append(y)
    y.neighbors.append(x)
seen = {a}
`);
  const graph = last(t, "graph");
  assert.deepEqual(links(graph), ["a-b", "a-c", "b-c"]);
  assert.deepEqual([...graph.seen.ids].map((id) => graph.texts.get(id)), ["a"]);
  // Marking nodes by name instead of by object works too.
  const byName = trace(`class N:
    def __init__(self, name): self.name, self.adj = name, []
a, b = N("a"), N("b")
a.adj.append(b)
visited = [b.name]
`);
  assert.deepEqual([...last(byName, "graph").seen.ids].map((id) => last(byName, "graph").texts.get(id)), ["b"]);
});

test("a graph that is taken apart is still a graph", () => {
  const t = trace(`need = {"a": {"b"}, "b": {"c"}, "c": set(), "d": {"b", "c"}}
order = []
while need:
    ready = [k for k in need if not need[k]]
    order += ready
    for k in ready: del need[k]
    for k in need: need[k] -= set(ready)
`);
  assert.ok(kindsIn(t).includes("graph"));
});

test("ordinary data is not mistaken for a graph", () => {
  for (const source of [
    'marks = {"Ada": [90, 85], "Grace": [70]}',
    'groups = {"abc": ["abc", "bca"], "dd": ["dd"]}',
    'people = {"Ada": {"age": 36}, "Grace": {"age": 85}}',
    "parity = {0: [0, 2, 4], 1: [1, 3]}",
    "seen = {2: 0, 7: 1}",
    "rows = [[1, 2], [0]]",
    "empty = {}",
    "graph = [[0, 1, 0], [1, 0, 1], [0, 1, 0]]",
    "graph = [[1, 1, 0], [1, 1, 0]]",
    'words = {"a": "b", "b": "a"}',
  ]) assert.ok(!kindsIn(trace(source)).includes("graph"), source);
});

test("graph layout is steady, spread out and even", () => {
  const ids = [..."abcdefgh"];
  const edges = ids.map((from, i) => ({ from, to: ids[(i + 1) % 8] }));
  const one = graphLayout(ids, edges);
  assert.deepEqual([...one.spots], [...graphLayout(ids, edges).spots]);
  assert.ok(one.closest > 0.7);
  for (const [nodes, joins] of [[["a"], []], [["a", "b"], []], [["a", "b", "c", "d"], [{ from: "a", to: "b" }]]]) {
    const { spots } = graphLayout(nodes, joins);
    for (const { x, y } of spots.values()) assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
});

// --- Heaps ---

test("a list used with heapq gets a heap picture as well as its list", () => {
  const t = trace(`import heapq
nums = [5, 3, 8, 1]
heapq.heapify(nums)
heapq.heappush(nums, 0)
small = heapq.heappop(nums)
plain = [3, 1, 2]
`);
  const names = t.scenes.at(-1).map((f) => `${f.kind} ${f.name}`);
  assert.deepEqual(names, ["array nums", "heap nums", "array plain"]);
});

test("heaps are found by name, inside objects and with tuples", () => {
  const own = trace(`class MinHeap:
    def __init__(self): self.heap = []
    def push(self, x):
        self.heap.append(x)
        i = len(self.heap) - 1
        while i > 0 and self.heap[(i - 1) // 2] > self.heap[i]:
            p = (i - 1) // 2
            self.heap[i], self.heap[p] = self.heap[p], self.heap[i]
            i = p
h = MinHeap()
for x in (5, 3, 1): h.push(x)
`);
  assert.equal(last(own, "heap").name, "h.heap");
  const swap = own.scenes[own.steps.findIndex((s) => s.line === 8)].find((f) => f.kind === "heap");
  assert.deepEqual(new Set(swap.pointers.map((p) => p.name)), new Set(["i", "p"]));
  assert.ok(kindsIn(trace("from heapq import heappush\nq = []\nheappush(q, (2, 'b'))\nheappush(q, (1, 'a'))")).includes("heap"));
  assert.ok(!kindsIn(trace("heap_size = 3\ncheap = [1, 2]\nnums = [1]")).includes("heap"));
});

test("a heap's items are followed by value", () => {
  assert.deepEqual(matchByValue([1, 3, 5], [0, 1, 5, 3]), [-1, 0, 2, 1]);
  assert.deepEqual(matchByValue([1, 1, 2], [1, 2]), [0, 2]);
  assert.deepEqual([0, 1, 2, 3, 6].map((i) => heapSpot(i, 3)), [
    { column: 3, depth: 0 }, { column: 1, depth: 1 }, { column: 5, depth: 1 }, { column: 0, depth: 2 }, { column: 6, depth: 2 },
  ]);
});

// --- Trees with many children ---

test("nodes holding a list of nodes make a tree", () => {
  const t = trace(`class Folder:
    def __init__(self, name, *children):
        self.name = name
        self.children = list(children)
top = Folder("top", Folder("a"), Folder("b", Folder("c"), Folder("d")), Folder("e"))
`);
  const tree = last(t, "tree");
  assert.equal(tree.refs.length, 6);
  assert.equal([...tree.children.values()].flat().length, 5);
  assert.deepEqual(kindsIn(t).filter((k) => k !== "array"), ["tree"]);
});

test("a trie writes its letters on the lines", () => {
  const t = trace(`class Trie:
    def __init__(self):
        self.kids = {}
        self.end = False
root = Trie()
for word in ("at", "an"):
    node = root
    for ch in word:
        node = node.kids.setdefault(ch, Trie())
    node.end = True
`);
  const tree = last(t, "tree");
  assert.deepEqual([...tree.children.values()].flat().map((c) => c.text), ["a", "t", "n"]);
});

test("children by any name, and one place used twice, are told apart", () => {
  const boss = "class P:\n    def __init__(s, n): s.n, s.reports = n, []\na, b, c = P(1), P(2), P(3)\na.reports += [b, c]\n";
  assert.equal(trace(boss).kinds.P.shape, "tree");
  assert.equal(trace(`${boss}b.reports.append(c)`).kinds.P.shape, "graph");
  assert.equal(trace(`${boss}c.reports.append(a)`).kinds.P.shape, "graph");
});

test("doubly linked lists show both links, and boxes stay put when reversed", () => {
  const t = trace(EXAMPLES.find((e) => e.id === "doubly-reverse").code);
  assert.deepEqual([t.kinds.Node.shape, t.kinds.Node.links[0], t.kinds.Node.back], ["list", "next", "prev"]);
  const inside = t.scenes.filter((_, i) => t.steps[i].stack.at(-1).func === "reverse").map((s) => s.find((f) => f.kind === "list"));
  assert.equal(new Set(inside.map((f) => JSON.stringify(f.lanes))).size, 1);
  assert.equal(inside[0].lanes[0].length, 4);
  // A list with only next stays an ordinary one.
  assert.equal(trace("class N:\n    def __init__(s): s.next = None\na = N(); a.next = N()").kinds.N.back, undefined);
});

test("existing pictures keep their kinds", () => {
  const cases = {
    "class N:\n    def __init__(s, v): s.val = v; s.left = s.right = None\nr = N(1); r.left = N(2)": "tree",
    "class N:\n    def __init__(s, v): s.val = v; s.next = None\nr = N(1); r.next = N(2)": "list",
    "class Team:\n    def __init__(s): s.people = []\nclass Person:\n    def __init__(s, n): s.n = n\nt = Team(); t.people.append(Person(1))": undefined,
    "class S:\n    def __init__(s): s.items = []\ns = S(); s.items.append(1)": undefined,
  };
  for (const [source, shape] of Object.entries(cases)) {
    const { kinds } = trace(source);
    assert.equal(Object.values(kinds)[0]?.shape, shape, source);
    assert.ok(!Object.values(kinds)[0]?.many);
  }
});

test("wide trees keep parents over their children", () => {
  const kids = { o1: ["o2", "o3", "o4"], o2: [], o3: ["o5", "o6"], o4: [], o5: [], o6: [] };
  const { spots, columns, depth } = spreadLayout(Object.keys(kids), (ref) => kids[ref]);
  assert.deepEqual([columns, depth], [4, 3]);
  assert.equal(spots.get("o3").column, 1.5);
  assert.equal(spots.get("o1").column, 1.5);
  assert.equal(new Set([...spots.values()].map((s) => `${s.column},${s.depth}`)).size, 6);
});

test("each example shows the pictures it should", () => {
  const wanted = {
    "doubly-traversal": ["list"], "doubly-insert": ["list"], "doubly-delete": ["list"], "lru-cache": ["list", "map"],
    "bst-delete": ["tree"], trie: ["tree"], kruskal: ["graph"], prim: ["graph", "heap"], "graph-cycle": ["graph"], islands: ["grid"], "n-queens": ["grid"], lcs: ["grid"],
    "list-traversal": ["list"], "reverse-list": ["list"], "reverse-part": ["list"], "remove-node": ["list"],
    "tree-traversal": ["tree"], "tree-pre-order": ["tree"], "tree-post-order": ["tree"], "tree-level-order": ["array", "tree"],
    "graph-bfs": ["graph"], "graph-dfs": ["graph"], "graph-dfs-stack": ["graph"],
    "insertion-sort": ["array"], "selection-sort": ["array"], "bst-insert": ["tree"], knapsack: ["grid"],
    "merge-sort": ["array"], "quick-sort": ["array"], "heap-sort": ["array", "heap"], "topological-sort": ["graph"],
    "path-bfs": ["graph"], dijkstra: ["graph", "heap"], "bellman-ford": ["graph"], "floyd-warshall": ["grid"], "a-star": ["grid", "heap"],
  };
  for (const [id, kinds] of Object.entries(wanted)) {
    const example = EXAMPLES.find((e) => e.id === id);
    const t = trace(example.code);
    const open = openingStep(example, t.steps);
    const shown = t.scenes[open].map((f) => f.kind);
    for (const kind of kinds) assert.ok(shown.includes(kind), `${id} opens on a ${kind}, not ${shown}`);
    assert.equal(t.skipped, 0, `${id} fits in the steps recorded`);
    assert.ok(t.steps.length < 700, `${id} is short enough to follow: ${t.steps.length} steps`);
  }
});

test("a box is as far down while its figure slides as when it's still", () => {
  const host = { offsetTop: 90, offsetParent: null };
  const figure = { offsetTop: 445, offsetParent: host };
  assert.equal(topIn({ offsetTop: 475, offsetParent: host }, host), 475);
  assert.equal(topIn({ offsetTop: 30, offsetParent: figure }, host), 475); // the figure has a transform
});
