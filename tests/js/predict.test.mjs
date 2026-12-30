// Run with: node --test tests/js/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Captions } from "../../static/js/captions.js";
import { EXAMPLES } from "../../static/js/examples.js";
import { because, facts, headline, mark, nearly, origin, parting, rowsAt, shuffled, stepAt } from "../../static/js/predict.js";
import { buildTrace } from "../../static/js/trace.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const python = process.env.PYTHON ?? "python";

/** Run each program, and mark an answer to it: [[code, answer], ...]. */
function predict(...pairs) {
  const program = [
    "import json, sys, explain, mistakes, tracer",
    "sys.stdout.reconfigure(encoding='utf-8')",
    "pairs = json.loads(sys.stdin.buffer.read().decode())",
    "print(json.dumps([[tracer.run_json(c), explain.explain_json(c), mistakes.find_json(c, a)] for c, a in pairs]))",
  ].join("\n");
  const out = execFileSync(python, ["-c", program], {
    input: JSON.stringify(pairs), encoding: "utf8", maxBuffer: 1e9,
    env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1" },
  });
  return JSON.parse(out).map(([json, shapes, mistake], n) => {
    const [code, answer] = pairs[n];
    const trace = buildTrace({ ...JSON.parse(json), shapes: JSON.parse(shapes) });
    const captions = new Captions(trace, code, EXAMPLES);
    const marked = mark(answer, trace);
    const near = marked.kind === "right" ? null : nearly(marked);
    const from = shuffled(marked) ? null : origin(captions, marked);
    const mix = JSON.parse(mistake);
    const error = trace.error?.kind === "exception" ? trace.error : null;
    return { trace, marked, near, from, mix, title: headline(marked, near), why: because(marked, { mix, near, from, error, known: facts(captions, marked) }), line: trace.steps[marked.stop].line };
  });
}
const code = (id) => EXAMPLES.find((e) => e.id === id).code;

test("it stops at the step that prints the first difference", () => {
  const program = "for i in range(3):\n    print(i)\nprint('end')\n";
  const [wrong, extra, missing, right] = predict([program, "0\n5\n2\nend"], [program, "0\n1"], [program, "0\n1\n2\nend\nmore"], [program, "0\n1\n2\nend"]);
  assert.deepEqual([wrong.marked.kind, wrong.marked.line, wrong.line], ["wrong", 2, 2]);
  assert.deepEqual([extra.marked.kind, extra.marked.line, extra.line], ["extra", 3, 2]);
  assert.deepEqual([missing.marked.kind, missing.marked.stop], ["missing", missing.trace.steps.length - 1]);
  assert.deepEqual([right.marked.kind, right.title, right.why], ["right", "You got it.", "All 4 lines are right."]);
  assert.equal(wrong.title, "It printed 1. You said 5.");
  assert.equal(extra.title, "It went on, and printed 2.");
  assert.equal(missing.title, "It stopped one line before you did.");
});

test("a mix-up is told if it gives exactly that answer", () => {
  const [end, copy, partly] = predict(
    ["for i in range(3):\n    print(i)\n", "0\n1\n2\n3"],
    ["a = [1]\nb = a\nb.append(2)\nprint(a)\n", "[1]"],
    ["for i in range(2):\n    print(i)\nprint('end')\n", "0\n1\n2\nfinish"],
  );
  assert.equal(end.why, "Your answer is what you'd get if range(3) also gave 3. It stops at 2.");
  assert.equal(copy.why, "Your answer is what you'd get if b = a made a copy. Both names lead to the same thing, so a change to it shows under both.");
  assert.equal(partly.why, "Up to line 3, your answer is what you'd get if range(2) also gave 2. It stops at 1.");
});

test("otherwise it finds the step that the value came from", () => {
  const [index, item, counted, spread, nested, ended] = predict(
    [code("binary-search"), "Found at index 5"], [code("bubble-sort"), "[1, 2, 5, 9, 6]"], [code("list-traversal"), "10\n20\n30\n40\nNodes: 9"],
    [code("graph-bfs"), "A B D E C F"], ["a = {'k': [1, 2]}\na['k'][1] = 7\nprint('a', a)\n", "a {'k': [1, 2]}"], ["n = 4\nwhile n > 1:\n    print(n)\n    n -= 2\n", "4\n2\n0\n-2"],
  );
  assert.equal(index.why, "mid was 5 earlier, at step 12. The 8 comes from line 9: “Middle of 6 and 10 is index 8, so mid = 8.”");
  assert.equal(item.why, "The 6 comes from line 10: “Swap 6 and 5, so the bigger one moves right.”");
  assert.equal(counted.why, "The 4 comes from line 16: “Add 1 to count, making it 4.”");
  assert.equal(spread.why, "The 'C' comes from line 23: “Visit C. It's number 3 in the order.”");
  assert.equal(nested.why, "It was {'k': [1, 2]} earlier, at step 2. The 7 comes from line 2: “Change a['k'][1] from 2 to 7.”");
  assert.equal(ended.why, "The loop ended on line 2: “Is n greater than 1? It's 0, so the loop ends.”");
});

test("an answer that's an earlier value is seen as one", () => {
  const [bubble, merge, sum, node, chance] = predict(
    [code("bubble-sort"), "[6, 2, 9, 1, 5]"], [code("merge-sort"), "[6, 2, 9, 1, 5, 3]"], ["t = 0\nfor n in [2, 3]:\n    t += n\nprint('t', t)\n", "t 2"],
    [code("reverse-list"), "4\n9\n2\n1"], [code("two-sum"), "[11, 2, 15, 8, 7]"],
  );
  assert.equal(bubble.why, "It was [6, 2, 9, 1, 5] earlier, at step 7. The 1 comes from line 10: “Swap 2 and 1, so the bigger one moves right.”");
  assert.match(merge.why, /^That's what nums was to start with\. The 1 comes from line 21/); // and nothing far-fetched that also fits
  assert.equal(sum.why, "t was 2 earlier, at step 5. The 5 comes from line 3: “Add 3 to t, making it 5.”");
  assert.equal(node.why, "The 3 comes from line 25: “Set node to node.next, which is Node(3).”");
  assert.equal(chance.why, "That's what nums was to start with. The one it printed was made on line 10: “Return [1, 4].”");
});

test("only the look of it can be wrong", () => {
  const near = (want, got) => nearly({ want: want.split("\n"), got: got.split("\n") });
  assert.equal(near("'hi'", "hi"), "print shows text without its quotes.");
  assert.equal(near("[a, b]", "['a', 'b']"), "Text inside a list or a dictionary keeps its quotes.");
  assert.equal(near("true", "True"), "Python writes True, False and None with a capital letter.");
  assert.equal(near("2", "2.0"), "The number is a float, so it's printed with its .0.");
  assert.equal(near("[1,2]", "[1, 2]"), "Python puts a space after each comma.");
  assert.equal(near("1 2 3", "[1, 2, 3]"), "print shows a whole list with its brackets and commas.");
  assert.equal(near("1 2", "1\n2"), "The values are right, but the lines break in other places.");
  assert.equal(near("1", "2"), null);
  assert.equal(near("12", "1 2"), null);
  assert.equal(near("[12, 3]", "[1, 23]"), null);
  assert.equal(near("1 2 3", "[1, 23]"), null);
  assert.equal(shuffled({ want: ["1", "2"], got: ["2", "1"] }), true);
  assert.equal(shuffled({ want: ["1", "1"], got: ["2", "1"] }), false);
});

test("a value worked out in the print itself is explained there", () => {
  const [sum, call, text] = predict(["n = 4\nprint(n * 2 + 1)\n", "7"], ["nums = [1, 5]\nprint(max(nums))\n", "1"], ["print('hello')\n", "bye"]);
  assert.equal(sum.why, "Line 2 works out 4 * 2 + 1, which is 9.");
  assert.equal(call.why, "On line 2, nums is [1, 5].");
  assert.equal(text.why, "");
});

test("nothing is claimed about a value that can't be followed", () => {
  const odd = [
    "class A:\n    def __str__(self):\n        return 'shown'\na = A()\nprint(a)\n",
    "x = 'a' * 300\nprint(x)\n",
    "print('tab\\there')\n",
    "import sys\nsys.stdout.write('w')\n",
    "print(max([1, 5]))\n",
    "print(sorted([3, 1])[0], 'x')\n",
    "print({3, 1, 2})\n",
    "a = []\na.append(a)\nprint(a)\n",
  ];
  for (const { from, title } of predict(...odd.map((program) => [program, "zzz"]))) {
    assert.equal(from, null);
    assert.equal(typeof title, "string");
  }
});

test("a program that stops with an error says so", () => {
  const [short, right] = predict(["print(1)\nprint(2 / 0)\n", "1\n0"], ["print(1)\nprint(2 / 0)\n", "1"]);
  assert.equal(short.why, "It stopped there with an error on line 2: ZeroDivisionError: division by zero.");
  assert.equal(right.why, "That's exactly what it prints. Then it stops with an error.");
});

test("the rows fill in as it prints, and give nothing away before", () => {
  const marked = { want: ["1", "2", "9"], got: ["1", "3", "9"] };
  assert.deepEqual(rowsAt(marked, "", false), [
    { mine: "1", text: undefined, state: "waiting" }, { mine: "2", text: undefined, state: "waiting" }, { mine: "9", text: undefined, state: "waiting" },
  ]);
  assert.deepEqual(rowsAt(marked, "1\n3\n", false).map((r) => r.state), ["right", "wrong", "waiting"]);
  assert.deepEqual(rowsAt(marked, "1\n3\n9\n", true).map((r) => r.state), ["right", "wrong", "right"]);
  // A line that's still going is only wrong once it can't come right.
  assert.deepEqual(rowsAt({ want: ["a b"], got: ["a b"] }, "a ", false).map((r) => r.state), ["waiting"]);
  assert.deepEqual(rowsAt({ want: ["a b"], got: ["c"] }, "c", false).map((r) => r.state), ["wrong"]);
  assert.deepEqual(rowsAt({ want: ["1"], got: ["1", "2"] }, "1\n2\n", true), [{ mine: "1", text: "1", state: "right" }, { mine: undefined, text: "2", state: "wrong" }]);
  assert.equal(parting("[1, 9]", "[1, 2]"), 4);
});

test("a line is shown at its last time before the difference", () => {
  const trace = { steps: [1, 2, 3, 2, 3, 2].map((line) => ({ line, event: "line" })) };
  assert.deepEqual([stepAt(trace, 2, 4), stepAt(trace, 2, 0), stepAt(trace, 9, 4)], [3, 1, null]);
});

test("every ready-made program can be predicted", () => {
  const all = predict(...EXAMPLES.map((e) => [e.code, e.expected]), ...EXAMPLES.map((e) => [e.code, "nonsense"]));
  all.forEach(({ marked, title, why }, n) => {
    const { id } = EXAMPLES[n % EXAMPLES.length];
    assert.equal(marked.kind === "right", n < EXAMPLES.length, id);
    assert.equal(/undefined|null|\[object/.test(title + why), false, `${id}: ${title} ${why}`);
  });
});
