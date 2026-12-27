// Races: the same numbers for both, and an honest picture of each.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { callBlocks, functionSlots } from "../../static/js/blocks.js";
import { checkOutput, stepThatPrinted } from "../../static/js/check.js";
import { EXAMPLES } from "../../static/js/examples.js";
import { KINDS, laneFrames, makeNumbers, timesAs, verdict, withNumbers } from "../../static/js/racing.js";
import { buildTrace } from "../../static/js/trace.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
/** Trace several programs in one go with the real tracer. */
function traces(sources) {
  const program = "import sys, json, tracer; sys.stdout.reconfigure(encoding='utf-8'); print(json.dumps([json.loads(tracer.run_json(s)) for s in json.load(sys.stdin)]))";
  return JSON.parse(execFileSync(process.env.PYTHON ?? "python", ["-c", program], {
    input: JSON.stringify(sources), encoding: "utf8", maxBuffer: 1e9,
    env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" },
  })).map(buildTrace);
}
const code = (id) => EXAMPLES.find((e) => e.id === id).code;
const sorted = (list) => [...list].sort((a, b) => a - b);

test("the numbers are the size asked for, and the same every time", () => {
  for (const { shapes, sizes } of Object.values(KINDS)) {
    for (const shape of Object.keys(shapes)) {
      for (const size of sizes) {
        const { numbers, target } = makeNumbers(shape, size, 5);
        assert.equal(numbers.length, size, shape);
        assert.deepEqual(makeNumbers(shape, size, 5), { numbers, ...(target === undefined ? {} : { target }) });
        if (target !== undefined) {
          assert.deepEqual(numbers, sorted(numbers), "a binary search needs them in order");
          assert.equal(numbers.includes(target), shape !== "missing", `${shape} ${size}`);
        }
      }
    }
  }
});

test("every racer gets the same numbers, and every sort ends in order", () => {
  for (const [shape, size] of [["shuffled", 32], ["repeats", 16], ["backwards", 24], ["nearly", 8]]) {
    const { numbers } = makeNumbers(shape, size, 11);
    const runs = traces(KINDS.sort.ids.map((id) => withNumbers(code(id), numbers)));
    runs.forEach((trace, i) => {
      const id = `${KINDS.sort.ids[i]}, ${size} ${shape}`;
      assert.equal(trace.error, null, id);
      assert.equal(trace.skipped, 0, `${id} is recorded whole`);
      const frames = laneFrames(trace, numbers);
      assert.deepEqual(frames[0].main, numbers, id);
      assert.deepEqual(frames.at(-1).main, sorted(numbers), id);
      assert.equal(frames.length - 1, trace.steps.filter((s) => s.event === "line").length, id);
      for (const { main } of frames) assert.equal(main.length, size, id);
    });
  }
});

test("searches look for the number they're given", () => {
  for (const shape of Object.keys(KINDS.search.shapes)) {
    const { numbers, target } = makeNumbers(shape, 32, 3);
    for (const trace of traces(KINDS.search.ids.map((id) => withNumbers(code(id), numbers, target)))) {
      assert.equal(trace.stdout.trim(), `Found at index ${numbers.indexOf(target)}`);
    }
  }
});

test("the visitor's own list is found, or it's clear there isn't one", () => {
  assert.equal(withNumbers("def f(a): pass\n# [1, 2, 3, 4]\nx = [1, 2]\nf([5, 6, 7])\n", [9, 8]), "def f(a): pass\n# [1, 2, 3, 4]\nx = [1, 2]\nf([9, 8])\n");
  assert.equal(withNumbers("print('hi')", [1]), null);
  assert.equal(withNumbers("x = [3]", [1]), null);
  assert.equal(timesAs(100, 99), "almost the same");
  assert.equal(timesAs(150, 100), "50% more");
  assert.equal(timesAs(806, 100), "8.1 times as many");
});

test("a race is only called when it can be", () => {
  const lane = (title, total, cut = false) => ({ title, total, cut });
  assert.equal(verdict(lane("A", 400), lane("B", 100)), "B finished first, after 100 lines. A took 400, 4 times as many.");
  assert.equal(verdict(lane("A", 90), lane("B", 90)), "A tie: both took 90 lines.");
  // 2,000 steps are recorded. A program that runs for longer didn't "take 2,000".
  assert.equal(verdict(lane("A", 1999, true), lane("B", 806)), "B finished first, after 806 lines. A was still going after 1,999.");
  assert.match(verdict(lane("A", 1500, true), lane("B", 1800)), /^A runs for more than 1,500 lines, so there's no telling/);
  assert.match(verdict(lane("A", 1999, true), lane("B", 1990, true)), /^Both run for more than 1,990 lines/);
});

test("the run strip has a block for every call, at its depth", () => {
  const [trace] = traces(["def fib(n):\n    return n if n < 2 else fib(n - 1) + fib(n - 2)\nprint(fib(4))\n"]);
  const blocks = callBlocks(trace.steps);
  assert.equal(blocks.filter((b) => b.func === "fib").length, 9);
  assert.equal(blocks.filter((b) => b.func === "<module>").length, 1);
  assert.equal(Math.max(...blocks.map((b) => b.depth)), 4);
  for (const { from, to } of blocks) assert.ok(from <= to);
  assert.deepEqual([...functionSlots(trace.steps)], [["fib", 1]]);
  const [many] = traces(["def a(): b()\ndef b(): c()\ndef c(): d()\ndef d(): e()\ndef e(): pass\na()\n"]);
  assert.deepEqual([...functionSlots(many.steps).values()], [1, 2, 3, 4, 0]);
});

test("a wrong answer leads to the step that printed it", () => {
  const [{ steps, stdout }] = traces(["for n in range(4):\n    print(n * n)\n"]);
  const wrong = checkOutput("0\n1\n5\n9", stdout);
  assert.deepEqual([wrong.line, wrong.at], [3, 4]);
  const step = steps[stepThatPrinted(steps, wrong.at)];
  assert.deepEqual([step.line, step.stack[0].locals.n], [2, 2]);
  assert.equal(stdout.slice(0, step.out), "0\n1\n");
  assert.equal(checkOutput("0\n1\n4\n9\n16", stdout).at, null, "never printed");
  assert.equal(stepThatPrinted(steps, null), -1);
});
