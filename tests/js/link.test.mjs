// Code shared inside a link.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";

import { EXAMPLES } from "../../static/js/examples.js";
import { pack, unpack } from "../../static/js/link.js";

const made = (value) => deflateRawSync(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const damaged = { message: "That link is damaged or incomplete" };

test("every program survives the trip, in letters that are safe in an address", async () => {
  for (const { code, expected, title } of EXAMPLES) {
    const link = await pack({ code, expected, title });
    assert.match(link, /^[\w-]+$/);
    assert.deepEqual(await unpack(link), { code, expected, title });
  }
});

test("other alphabets, emoji and odd line endings survive too", async () => {
  const snippet = { code: "# héllo 😀\r\nprint('नमस्ते')\t\n\n", expected: "नमस्ते", title: "<b>&\"" };
  assert.deepEqual(await unpack(await pack(snippet)), snippet);
});

test("too much code, or none, is explained", async () => {
  await assert.rejects(pack({ code: " \n" }), { message: "There's no code to share yet." });
  await assert.rejects(pack({ code: "x".repeat(20_001) }), /The code is longer than 20,000 characters/);
  assert.equal((await unpack(await pack({ code: "x".repeat(20_000) }))).code.length, 20_000);
});

test("cut off, invented and enormous links are refused", async () => {
  const good = await pack({ code: EXAMPLES[0].code });
  for (const length of [0, 1, 10, good.length >> 1, good.length - 3]) await assert.rejects(unpack(good.slice(0, length)), damaged);
  for (const bad of ["!!!", "%3Cscript%3E", made("not json"), made({}), made(null), made(["x"]), made([1, 2, 3]), made(["x", "", {}]), made(["x".repeat(20_001), "", ""])]) {
    await assert.rejects(unpack(bad), damaged);
  }
  // 100 MB of spaces, packed into about 100 KB: it has to stop early.
  const bomb = made(" ".repeat(1e8));
  const start = performance.now();
  await assert.rejects(unpack(bomb), damaged);
  assert.ok(performance.now() - start < 1000);
});
