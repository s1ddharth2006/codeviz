// Growth: the curve that's measured, against what's known and what's guessed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { EXAMPLES } from "../../static/js/examples.js";
import { compare, doubling, fit, powersOf } from "../../static/js/growth.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const made = (f, sizes = [4, 8, 16, 32, 64, 128, 256]) => sizes.map((size) => ({ size, lines: Math.round(f(size)) }));

test("each curve is told from the others", () => {
  const log = Math.log2;
  for (const [name, f] of Object.entries({
    "1": () => 9, "log n": (n) => 5 * log(n) + 3, n: (n) => 3 * n + 5, "n log n": (n) => 2 * n * log(n) + 3 * n,
    "n^2": (n) => 1.5 * n * n + 4 * n + 6, "n^3": (n) => n ** 3 + n * n,
  })) assert.equal(fit(made(f)).name, name);
  assert.equal(fit(made((n) => 3 * 2 ** n + 4, [2, 3, 4, 6, 8, 11, 14])).name, "2^n");
  assert.equal(fit(made((n) => n, [1, 2, 3])), null, "too few to say");
  assert.equal(fit(made((n) => (Math.log2(n) % 2 ? 40 : 400))).clear, false);
  const square = made((n) => n * n);
  assert.equal(Math.round(doubling(fit(square), square)), 4);
});

test("a guess is read for whichever letter grew", () => {
  assert.deepEqual(powersOf("O(n log n) on average, O(n^2) at worst").sort(), [1.5, 2]);
  assert.ok(powersOf("O(n * m)").includes(1) && powersOf("O(n * m)").includes(2));
  assert.deepEqual(powersOf("O(n * 2^n)"), [90]);
  assert.deepEqual(powersOf("O(1)"), [0]);
  const linear = fit(made((n) => 3 * n));
  assert.deepEqual([compare(linear, "O(n)"), compare(linear, "O(n log n)"), compare(linear, "O(1)")], ["same", "fewer", "more"]);
});

test("measuring agrees with the guess for the ready-made programs", () => {
  const program = `
import sys, json, grow, complexity
out = []
for code in json.load(sys.stdin):
    points = []
    for choice in grow.inputs(code)[:4]:
        points = [p for p in grow.study(code, choice["index"]) if "size" in p]
        counts = [p["lines"] for p in points]
        if len(counts) >= 4 and max(counts) > 1.3 * min(counts):
            break
    out.append([sorted(points, key=lambda p: p["size"]), complexity.guess(code)["time"]])
print(json.dumps(out))`;
  const results = JSON.parse(execFileSync(process.env.PYTHON ?? "python", ["-c", program], {
    input: JSON.stringify(EXAMPLES.map((e) => e.code)), encoding: "utf8", maxBuffer: 1e8,
    env: { ...process.env, PYTHONPATH: join(root, "static/py"), PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" },
  }));
  const found = {};
  results.forEach(([points, guess], i) => {
    const curve = fit(points);
    const how = !curve ? "nothing to measure" : !curve.clear ? "no pattern" : curve.power === 0 ? "flat" : compare(curve, guess);
    (found[how] ??= []).push(EXAMPLES[i].id);
  });
  if (process.env.SHOW) console.log(found);
  assert.equal(found.more, undefined, "a guess for the worst case is never too low");
  // The rest run fewer lines than their worst case, or jump about, or have nothing to grow.
  assert.ok(found.same.length >= 40, `${found.same.length} agree`);
});
