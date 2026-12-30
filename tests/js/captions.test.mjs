// Run with: node --test tests/js/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Captions } from "../../static/js/captions.js";
import { EXAMPLES } from "../../static/js/examples.js";
import { linesOf } from "../../static/js/purpose.js";
import { sceneAt } from "../../static/js/scene.js";
import { buildTrace } from "../../static/js/trace.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const python = process.env.PYTHON ?? "python";

/** Trace programs with the real tracer, and put captions on their steps. */
function watch(...programs) {
  const program = [
    "import json, sys, explain, tracer",
    "sys.stdout.reconfigure(encoding='utf-8')",
    "programs = json.loads(sys.stdin.buffer.read().decode())",
    "print(json.dumps([[tracer.run_json(p), explain.explain_json(p)] for p in programs]))",
  ].join("\n");
  const out = execFileSync(python, ["-c", program], {
    input: JSON.stringify(programs), encoding: "utf8", maxBuffer: 1e9,
    env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1" },
  });
  return JSON.parse(out).map(([json, shapes], n) => {
    const trace = buildTrace({ ...JSON.parse(json), shapes: JSON.parse(shapes) });
    const captions = new Captions(trace, programs[n], EXAMPLES);
    const lines = programs[n].split("\n").map((line) => line.trim());
    const all = trace.steps.map((step, i) => ({ i, step, source: lines[step.line - 1], text: captions.at(i) }));
    /** The captions a line had, each time it was about to run. */
    const at = (source) => all.filter((s) => s.step.event === "line" && s.source === source).map((s) => s.text);
    return { trace, captions, all, at };
  });
}
const example = (id) => EXAMPLES.find((e) => e.id === id);

/** Anything that goes wrong in a caption is logged and not thrown, so listen for it. */
const logged = [];
console.error = (...what) => logged.push(what);
test.afterEach(() => assert.deepEqual(logged.splice(0), []));

test("binary search says what each line does and why", () => {
  const [{ at }] = watch(example("binary-search").code);
  assert.equal(at("mid = (left + right) // 2")[0], "Middle of 0 and 10 is index 5, so mid = 5.");
  assert.equal(at("if nums[mid] == target:")[0], "Is nums[5] equal to 56? It's 23, so no.");
  assert.equal(at("if nums[mid] < target:")[0], "23 is less than 56, so 56 can't be in the left half.");
  assert.equal(at("left = mid + 1")[0], "Move left to 6. Indexes 0 to 5 are ruled out.");
});

test("conditions say which way they went, and loops say when they end", () => {
  const [{ at }] = watch(`
x = 5
if x > 3:
    y = 1
if x == 4:
    y = 2
elif x < 9:
    y = 3
while x > 3 and y:
    x -= 1
for n in [7, 8]:
    y = n
for n in []:
    y = n
`);
  assert.deepEqual(at("if x > 3:"), ["Is x greater than 3? It's 5, so yes."]);
  assert.deepEqual(at("if x == 4:"), ["Is x equal to 4? It's 5, so no."]);
  assert.deepEqual(at("elif x < 9:"), ["Is x less than 9? It's 5, so yes."]);
  assert.deepEqual(at("while x > 3 and y:"), [
    "x (5) is greater than 3 and y is 3, so go round the loop.",
    "x (4) is greater than 3 and y is 3, so go round the loop.",
    "x (3) is not greater than 3, so the loop ends.",
  ]);
  assert.deepEqual(at("for n in [7, 8]:"), [
    "Start going through [7, 8]: n = 7.", "Take the next one: n = 8.", "There are none left, so the loop ends.",
  ]);
  assert.deepEqual(at("for n in []:"), ["There's nothing to go through, so skip the loop."]);
});

test("each call of a function keeps its own values", () => {
  const [{ all, at }] = watch(`
def total(n):
    if n == 0:
        return 0
    rest = total(n - 1)
    n = n * 10
    return n + rest

print(total(2))
`);
  assert.deepEqual(at("if n == 0:"), ["Is n equal to 0? It's 2, so no.", "Is n equal to 0? It's 1, so no.", "Is n equal to 0? It's 0, so yes."]);
  // The answer isn't given away before the call has worked it out.
  assert.deepEqual(at("rest = total(n - 1)"), ["Call total with n = 1, then put the answer in rest.", "Call total with n = 0, then put the answer in rest."]);
  // The inner call is over by now, and `n` is the outer one's again.
  assert.deepEqual(at("n = n * 10"), ["Set n to 10, which is 1 * 10.", "Set n to 20, which is 2 * 10."]);
  assert.deepEqual(at("return n + rest"), ["Return 10, which is 10 + 0.", "Return 30, which is 20 + 10."]);
  assert.equal(all.filter((s) => s.step.event === "line").every((s) => s.text), true);
});

test("the answer of a call isn't called the result if more is done with it", () => {
  const [{ at }] = watch("def one():\n    return 1\nx = one()\ny = 5 + one()\n");
  assert.deepEqual(at("x = one()"), ["Call one, then put the answer in x."]);
  assert.deepEqual(at("y = 5 + one()"), ["Call one, then use the answer to set y."]);
});

test("a condition that pops runs only once", () => {
  const [{ trace, at }] = watch(`
stack = [1, 9, 4]
taken = []
if stack.pop() > 2:
    print(stack)
while stack and stack.pop() > 5:
    print(stack)
print(len(stack))
`);
  assert.deepEqual(at("if stack.pop() > 2:"), ["stack.pop() > 2 is true, so run the lines inside."]);
  assert.deepEqual(at("while stack and stack.pop() > 5:"), [
    "stack has 2 items and stack.pop() > 5 is true, so go round the loop.",
    "stack.pop() > 5 is false, so the loop ends.",
  ]);
  // One item gone each time, and no more: three pops for three items.
  assert.equal(trace.stdout, "[1, 9]\n[1]\n0\n");
});

test("nothing is run to make a caption", () => {
  const program = "print('ran')\nopen('nowhere')\n";
  const code = "import sys, explain; explain.explain(sys.stdin.read())";
  const out = execFileSync(python, ["-c", code], { input: program, encoding: "utf8", env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(out, "");
});

test("a line that raises an error has no result", () => {
  const [{ trace, all }, caught] = watch("x = 1\nx = 10 // (x - 1)\n", `
def fail():
    raise ValueError("no")

x = 1
it = iter([])
try:
    x = fail()
except ValueError:
    pass
try:
    x = next(it)
except StopIteration:
    x = 2
`);
  assert.equal(trace.error.title.startsWith("ZeroDivisionError"), true);
  assert.equal(all[1].text, null);
  assert.deepEqual(caught.at("x = fail()"), ["Call fail."]); // and not "put the answer in x"
  assert.deepEqual(caught.at("x = next(it)"), [null]);
  assert.deepEqual(caught.at('raise ValueError("no")'), [null]);
  assert.deepEqual(caught.at("x = 2"), ["Set x to 2."]);
});

test("a run that was cut off doesn't get a made-up ending", () => {
  const [{ trace, all }, late] = watch("n = 0\nwhile True:\n    n = n + 1\n", "t = 0\nfor i in range(3000):\n    t += i\nprint(t)\n");
  assert.equal(trace.error.kind, "limit");
  assert.equal(all[1].text, "Keep going round this loop until something inside stops it.");
  assert.equal(all[2].text, "Set n to 1, which is 0 + 1.");
  const last = all.findLast((s) => s.source === "n = n + 1");
  assert.equal(last.text, last.i === all.length - 1 ? null : `Set n to ${last.step.stack[0].locals.n + 1}, which is ${last.step.stack[0].locals.n} + 1.`);
  // This one finished, long after the last step that was recorded.
  const gap = late.all.at(-2);
  assert.equal(late.all.at(-1).step.skipped > 0, true);
  assert.equal(gap.text, null);
});

test("an edited program only keeps the captions that are still true", () => {
  const { code } = example("binary-search");
  const edits = [
    code.replace("(left + right) // 2", "(left + right + 1) // 2"), // the function is different
    code.replace("23, 38", "38, 23"), // the same function, but the list isn't in order
    code.replace("def search", "# mine\n\ndef search").replace("    left = 0\n", "    # begin\n    left = 0\n").replace("search(numbers, 56)", "search(numbers, 12)"),
    `${code}\ndef search(a, b):\n    return 0\n`, // two functions by one name
  ];
  const [changed, shuffled, same, twice] = watch(...edits);
  assert.equal(changed.at("if nums[mid] < target:")[0], "Is nums[5] less than 56? It's 23, so yes.");
  assert.equal(changed.at("left = mid + 1")[0], "Set left to 6, which is 5 + 1.");
  assert.equal(shuffled.at("if nums[mid] < target:")[0], "Is nums[5] less than 56? It's 38, so yes.");
  assert.equal(shuffled.at("left = mid + 1")[0], "Set left to 6, which is 5 + 1.");
  assert.equal(shuffled.at("mid = (left + right) // 2")[0], "Middle of 0 and 10 is index 5, so mid = 5.");
  assert.equal(same.at("if nums[mid] < target:")[0], "23 is greater than 12, so 12 can't be in the right half.");
  assert.equal(same.at("right = mid - 1")[0], "Move right to 4. Indexes 5 to 10 are ruled out.");
  assert.equal(same.at("mid = (left + right) // 2")[2], "Middle of 3 and 4 is 3.5, which rounds down to index 3, so mid = 3.");
  assert.equal(twice.at("left = mid + 1").every((text) => text.startsWith("Set left")), true);
});

test("a list that loops round isn't described as if it ended", () => {
  const code = example("reverse-list").code.replace(/node = reverse[\s\S]*$/, "a = Node(1, Node(2))\na.next.next = a\nreverse(a)\n");
  const [{ at }] = watch(code);
  assert.deepEqual(at("while curr:").slice(0, 3), ["Node 1's link still has to be turned round.", "Node 2's link still has to be turned round.", "curr is Node(1), so go round the loop."]);
});

test("every purpose caption belongs to a line of its function", () => {
  const with_why = EXAMPLES.filter((e) => e.why);
  assert.deepEqual(with_why.map((e) => e.id).sort(), ["binary-search", "bubble-sort", "graph-bfs", "merge-sort", "reverse-list", "tree-traversal"]);
  for (const { id, code, why } of with_why) {
    for (const [name, says] of Object.entries(why)) {
      const lines = linesOf(code, name).map(([, text]) => text.trim());
      for (const line of Object.keys(says)) assert.equal(lines.filter((l) => l === line).length, 1, `${id}: ${line}`);
    }
  }
});

test("lines a step can't tell apart stay plain", () => {
  const [{ at }] = watch(`
a = 1; b = 2
pairs = sorted([(1, 3), (2, 1)], key=lambda p: p[1])
if a: b = 3
def ask():
    x = 1
    x = yield x
    return x
g = ask()
next(g)
try:
    g.send(7)
except StopIteration as stop:
    print(stop.value)
`);
  assert.deepEqual(at("a = 1; b = 2"), [null]);
  // The function inside the line runs on the same line, and it isn't what sets `pairs`.
  assert.deepEqual(at("pairs = sorted([(1, 3), (2, 1)], key=lambda p: p[1])").filter(Boolean).length, 1);
  assert.deepEqual(at("if a: b = 3"), ["If a, do the rest of this line."]);
  // `x` is still 1 while it's paused, and 7 after.
  assert.deepEqual(at("x = yield x"), ["Hand back 1, then pause. What's sent back goes in x."]);
  assert.deepEqual(at("return x"), ["Return x, which is 7."]);
});

test("a class that hands back an old object isn't said to make a new one", () => {
  const [{ at }] = watch(`
class One:
    made = None
    def __new__(cls):
        if cls.made is None:
            cls.made = object.__new__(cls)
        return cls.made

a = One()
b = One()
`);
  assert.deepEqual(at("a = One()"), ["Make a new One and put it in a."]);
  assert.deepEqual(at("b = One()"), ["Work out One(), then put the answer in b."]);
});

test("a line that goes round inside itself is still one line", () => {
  const [{ at }] = watch("def small(nums):\n    return all(n < 5 for n in nums)\nx = small([1, 2])\ny = small([1, 9])\nif any(n > 1 for n in [1, 2]):\n    z = 1\n");
  const said = at("return all(n < 5 for n in nums)");
  assert.equal(said[0], "Return all(n < 5 for n in nums), which is True.");
  assert.equal(said.at(-1), "Return all(n < 5 for n in nums), which is False.");
  assert.equal(at("if any(n > 1 for n in [1, 2]):").every((text) => text.endsWith("is true, so run the lines inside.") || text.endsWith("counts as true, so run the lines inside.")), true);
});

test("a line that moves a name along isn't called a swap", () => {
  const [{ at }] = watch(`
class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next

n = Node(1, Node(2))
n.next, n = n, n.next
i = 0
nums = [1, 0]
i, nums[i] = nums[i], i
first, *rest = nums
`);
  assert.deepEqual(at("n.next, n = n, n.next"), ["Work out the right side first, then set n.next and n."]);
  assert.deepEqual(at("i, nums[i] = nums[i], i"), ["Work out the right side first, then set i and nums[i]."]);
  assert.deepEqual(at("first, *rest = nums"), ["Work out the right side first, then set first, *rest."]);
});

test("conditions keep the brackets they need, and constants aren't dressed up", () => {
  const [{ at }] = watch("x = 5\nif (x > 1) == True:\n    y = 1\nif True:\n    y = 2\nflag = False\nif flag is True:\n    y = 3\nif flag is False:\n    y = 4\n");
  assert.deepEqual(at("if (x > 1) == True:"), ["(x > 1) == True is true, so run the lines inside."]);
  assert.deepEqual(at("if True:"), ["This is always true, so run the lines inside."]);
  assert.deepEqual(at("if flag is True:"), ["flag is False, not True, so skip the lines inside."]);
  assert.deepEqual(at("if flag is False:"), ["flag is False, so run the lines inside."]);
});

test("a class that answers for its own attributes isn't second-guessed", () => {
  const [{ at }] = watch(`
class Box:
    def __init__(self):
        self.__dict__["size"] = 1
    @property
    def size(self):
        return 99

b = Box()
if b.size > 5:
    x = 1
`);
  assert.deepEqual(at("if b.size > 5:"), ["b.size > 5 is true, so run the lines inside."]); // and not "It's 1"
});

test("a loop over an iterator written in Python says when it ends", () => {
  const [{ at }] = watch(`
class Down:
    def __init__(self, n):
        self.n = n
    def __iter__(self):
        return self
    def __next__(self):
        if self.n == 0:
            raise StopIteration
        self.n -= 1
        return self.n

for i in Down(2):
    x = i
`);
  assert.deepEqual(at("for i in Down(2):"), ["Start going through Down(2): i = 1.", "Take the next one: i = 0.", "There are none left, so the loop ends."]);
});

test("a purpose caption isn't used if the program changes what Python's own names mean", () => {
  const { code } = example("merge-sort");
  const [{ at }, decimals] = watch(`def len(x):\n    return 1\n\n${code}`, example("bubble-sort").code.replace("[6, 2, 9, 1, 5]", "[2.0, 1.5]"));
  assert.deepEqual(at("return nums"), ["Return nums, which is [6, 2, 9, 1, 5, 3]."]); // and not "has only one item"
  assert.deepEqual(decimals.at("if nums[j] > nums[j + 1]:"), ["2.0 is greater than 1.5, so they're the wrong way round."]);
});

test("a program can use names that JavaScript's own objects have", () => {
  const [{ trace, all }] = watch(`
class constructor:
    def __init__(self, next=None):
        self.toString = 1
        self.next = next

def valueOf(hasOwnProperty, i):
    return hasOwnProperty[i]

__proto__ = [4, 5]
x = constructor(constructor())
y = valueOf(__proto__, 1)
d = {"__proto__": 1, "toString": 2}
`);
  assert.equal(trace.kinds.constructor.shape, "list");
  // Names with two underscores in front are left out of the pictures and the captions.
  assert.deepEqual(all.filter((s) => s.step.event === "line" && !s.text).map((s) => s.source), ["__proto__ = [4, 5]"]);
  assert.equal({}.targets, undefined); // nothing leaked into every other object
  for (let i = 0; i < trace.steps.length; i++) sceneAt(trace, i);
});

test("swaps, sums and collections use the real values", () => {
  const [{ at }] = watch(`
nums = [5, 3]
nums[0], nums[1] = nums[1], nums[0]
nums.append(8)
last = nums.pop()
nums[0] = 9
seen = {}
seen["a"] = 1
seen["a"] = 2
seen["a"] += 1
print("done", nums)
print()
nums.sort()
`);
  assert.deepEqual(at("nums[0], nums[1] = nums[1], nums[0]"), ["Swap nums[0] and nums[1], which are 5 and 3."]);
  assert.deepEqual(at("nums.append(8)"), ["Add 8 to the end of nums."]);
  assert.deepEqual(at("last = nums.pop()"), ["Take 8 off the end of nums, and put it in last."]);
  assert.deepEqual(at("nums[0] = 9"), ["Change nums[0] from 3 to 9."]);
  assert.deepEqual(at('seen["a"] = 1'), ["Add 'a' to seen, with the value 1."]);
  assert.deepEqual(at('seen["a"] = 2'), ["Change seen['a'] from 1 to 2."]);
  assert.deepEqual(at('seen["a"] += 1'), ["Add 1 to seen['a'], making it 3."]);
  assert.deepEqual(at('print("done", nums)'), ["Print “done [9, 5]”."]);
  assert.deepEqual(at("print()"), ["Print a blank line."]);
  assert.deepEqual(at("nums.sort()"), ["Run nums.sort(), which makes nums [5, 9]."]);
});

test("every ready-made program has captions that fit", () => {
  const all = watch(...EXAMPLES.map((e) => e.code)).flatMap((w) => w.all.filter((s) => s.step.event === "line"));
  const said = all.filter((s) => s.text);
  assert.equal(all.length > 4000, true);
  assert.equal(said.length / all.length > 0.98, true);
  for (const { text } of said) {
    assert.equal(text.length <= 120, true, text);
    assert.equal(/undefined|NaN|\[object|null/.test(text), false, text);
    assert.equal(/^["A-Za-z0-9'“(_[{-].*[.]$/s.test(text) && !text.includes("\n"), true, text);
    assert.equal(text.split(/[.?] [A-Z]/).length <= 3, true, text);
  }
});

test("captions are made once, and quickly enough to drag through", () => {
  const [{ trace }] = watch("grid = [[r * c for c in range(12)] for r in range(12)]\ntotal = 0\nfor row in grid:\n    for n in row:\n        if n % 2 == 0:\n            total += n\n".repeat(4));
  const captions = new Captions(trace, "", []);
  const start = performance.now();
  trace.steps.forEach((_, i) => captions.at(i));
  assert.equal(trace.steps.length > 1500, true);
  assert.equal((performance.now() - start) / trace.steps.length < 1, true); // under a millisecond each
  assert.equal(captions.at(5), captions.made[5]);
});
