// Which suggestions show, and how lines indent. Run with: node --test tests/js/
import assert from "node:assert/strict";
import { test } from "node:test";

import { exceptIndent, indentAfter, rank, shouldSuggest } from "../../static/js/suggest.js";

const names = (...args) => rank(...args).map((s) => s.name);

test("closest matches come first", () => {
  const items = ["append", "clear", "copy", "pop", "__add__", "_private"].map((n) => [n, "method"]);
  assert.deepEqual(names(items, ""), ["append", "clear", "copy", "pop", "_private", "__add__"]);
  assert.deepEqual(names(items, "p"), ["pop"]);
  assert.deepEqual(names(items, "op"), ["copy", "pop"]);
  assert.deepEqual(names([["heappush", "function"], ["pushed", "variable"]], "push"), ["pushed", "heappush"]);
  assert.deepEqual(names([["Print", "class"], ["print", "function"]], "p"), ["print", "Print"]);
  assert.deepEqual(names(items, "zzz"), []);
  // What's fully typed stays first, or Enter would swap it for something else.
  const mine = [["nonlocal", "keyword"], ["nums", "variable"], ["n", "variable"], ["N", "class"]];
  assert.equal(names(mine, "n", "for n in nums:")[0], "n");
  assert.equal(names([["input", "function"], ["in", "keyword"]], "in", "input()")[0], "in");
});

test("your own names come before Python's", () => {
  const items = [["pass", "keyword"], ["pow", "function"], ["print", "function"], ["price", "variable"]];
  assert.deepEqual(names(items, "p", "price = 5\nprice"), ["price", "pass", "pow", "print"]);
  assert.equal(names([["abs", "function"], ["key=", "argument"]], "")[0], "key=");
});

test("suggestions appear while writing names, and not otherwise", () => {
  for (const before of ["nums.", "pri", "x = le", "f(a).", "'a'.", "[1].", "import ma", "self."]) assert.ok(shouldSuggest(before, null), before);
  for (const before of ["", "x = ", "5", "3.", "x1 = 10", "f(", "def sea", "class No", "import numpy as n", "x "]) {
    assert.ok(!shouldSuggest(before, null), before);
  }
  assert.ok(!shouldSuggest("# note", "comment"));
  assert.ok(!shouldSuggest("'word", "string"));
});

test("lines after the end of a block step back out", () => {
  assert.equal(indentAfter("    return x", 4), 0);
  assert.equal(indentAfter("        break", 8), 4);
  assert.equal(indentAfter("        raise ValueError(x)", 8), 4);
  assert.equal(indentAfter("    return x", 0), 0); // already stepped out
  assert.equal(indentAfter("return x", 0), 0);
  assert.equal(indentAfter("    return [", 8), 8); // still inside a bracket
  assert.equal(indentAfter("    returned = 1", 4), 4);
  assert.equal(indentAfter("    if x:", 8), 8);
});

test("except lines up with its try", () => {
  assert.equal(exceptIndent(["try:", "    x = 1", "    except:"]), 0);
  assert.equal(exceptIndent(["def f():", "    try:", "        if x:", "            y()", "        except:"]), 4);
  assert.equal(exceptIndent(["x = 1", "    except:"]), null);
});
