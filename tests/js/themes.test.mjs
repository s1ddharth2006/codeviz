// The themes: complete, readable, and kind to settings saved before they existed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { THEMES } from "../../static/js/themes.js";

const read = (path) => readFileSync(new URL(`../../static/${path}`, import.meta.url), "utf8");
const css = read("css/tokens.css");
const PAGE = ["bg", "surface", "ink", "muted", "line", "rule", "accent", "ok", "bad", "on-accent"];
const FUNCTIONS = ["f1", "f2", "f3", "f4"];
const CODE = ["text", "keyword", "function", "string", "number", "type", "self", "builtin", "comment"].map((name) => `code-${name}`);

/** The colours of one theme, by name: the palette it shares, and then its own. */
function colours(id) {
  const blocks = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, names]) => names.includes(`[data-theme="${id}"]`)).map(([, , rules]) => rules).join("\n");
  return { scheme: blocks.match(/color-scheme: (\w+)/)?.[1], ...Object.fromEntries([...blocks.matchAll(/--([\w-]+): (#[0-9A-F]{6});/g)].map((m) => [m[1], m[2]])) };
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
function light(rgb) {
  const [r, g, b] = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

test("every theme in the menu has all its colours, and none is left out", () => {
  const styled = [...css.matchAll(/\[data-theme="([\w-]+)"\]/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(styled)].sort(), THEMES.map((theme) => theme.id).sort());
  for (const { id, dark } of THEMES) {
    const theme = colours(id);
    for (const name of [...PAGE, ...FUNCTIONS, "on-f", ...CODE]) assert.ok(theme[name], `${id} needs --${name}`);
    assert.equal(theme.scheme, dark ? "dark" : "light", id);
  }
});

test("the dark themes share one background, and every theme one palette", () => {
  const shared = (dark, names) => new Set(THEMES.filter((theme) => theme.dark === dark).map(({ id }) => names.map((name) => colours(id)[name]).join(" ")));
  assert.deepEqual([...shared(true, ["bg", "surface", "ink"])], ["#101213 #1D1F20 #FFFFFF"]);
  assert.deepEqual([...shared(true, ["accent", "f1", "bad", "ok"])], ["#1EBEF3 #B8AEFA #F94F55 #E8FA9B"]);
  assert.equal(shared(false, ["ink", "muted", "accent", "bad", "ok", ...FUNCTIONS]).size, 1);
});

test("everything is easy to read in every theme", () => {
  for (const { id } of THEMES) {
    const theme = colours(id);
    const [bg, surface, accent] = [theme.bg, theme.surface, theme.accent].map(channels);
    const lineNow = surface.map((v, i) => v * 0.89 + accent[i] * 0.11); // --accent-wash
    const check = (name, backs) => {
      for (const back of backs) {
        const ratio = contrast(channels(theme[name]), back);
        assert.ok(ratio >= 4.5, `${id}: --${name} has a contrast of ${ratio.toFixed(2)}`);
      }
    };
    for (const name of ["ink", "muted", "accent", "ok", "bad"]) check(name, [bg, surface]);
    check("on-accent", [accent]);
    for (const name of CODE) check(name, [surface, lineNow]);
    for (const name of FUNCTIONS) assert.ok(contrast(channels(theme[name]), channels(theme["on-f"])) >= 4.5, `${id}: a name on --${name}`);
  }
});

test("function colours stay apart, for colour-blind readers too", () => {
  // Machado et al. (2009), full strength, on linear light.
  const SIGHT = {
    normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  };
  const seen = (hex, sight) => {
    const rgb = channels(hex).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const [r, g, b] = SIGHT[sight].map((row) => Math.min(1, Math.max(0, row.reduce((sum, k, i) => sum + k * rgb[i], 0))));
    const [l, m, s] = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]].map(([x, y, z]) => Math.cbrt(x * r + y * g + z * b));
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const apart = (a, b, sight) => 100 * Math.hypot(...seen(a, sight).map((v, i) => v - seen(b, sight)[i]));
  for (const { id } of THEMES) {
    const theme = colours(id);
    FUNCTIONS.forEach((a, i) => FUNCTIONS.slice(i + 1).forEach((b) => {
      assert.ok(apart(theme[a], theme[b], "normal") >= 15, `${id}: ${a} and ${b}`);
      for (const sight of ["protan", "deutan"]) assert.ok(apart(theme[a], theme[b], sight) >= 8, `${id}: ${a} and ${b}, ${sight}`);
    }));
    for (const name of FUNCTIONS) assert.ok(apart(theme[name], theme.accent, "normal") >= 10, `${id}: ${name} could be taken for "now"`);
  }
});

/** What js/theme.js does to the page, given what the browser has saved. */
function begin(saved, systemDark = false, store = "", page = {}) {
  const sizes = {};
  const root = { dataset: { store }, sizes, style: { setProperty: (name, value) => { sizes[name] = value; } } };
  runInNewContext(read("js/theme.js"), {
    document: { documentElement: root, ...page.document }, addEventListener: page.addEventListener ?? (() => {}), matchMedia: () => ({ matches: systemDark }),
    localStorage: { getItem: (key) => saved[key] ?? null },
  });
  return root;
}

test("a missing part of the page is said out loud", () => {
  const parts = { "loading-title": {}, stages: {}, retry: { hidden: true } };
  let hear;
  const page = { document: { readyState: "complete", getElementById: (id) => parts[id] }, addEventListener: (_, heard) => { hear = heard; } };
  const root = begin({}, false, "", page);
  hear({ target: { tagName: "IMG" } });
  assert.equal("broken" in root.dataset, false);
  hear({ target: { tagName: "SCRIPT" } });
  assert.equal("broken" in root.dataset, true); // main.js stops when it sees this
  assert.match(parts["loading-title"].textContent, /couldn't be downloaded/);
  assert.deepEqual([parts.stages.hidden, parts.retry.hidden], [true, false]);
});

test("nothing slants", () => {
  assert.doesNotMatch(css + read("css/app.css"), /italic|oblique|slnt|font-variation-settings/);
});

test("a saved layout is back before the page draws", () => {
  assert.equal(begin({}).dataset.layout, "left");
  const sizes = JSON.stringify({ right: { code: 55 }, left: { code: 30 } });
  assert.deepEqual([begin({ layout: "right", sizes }).dataset.layout, begin({ layout: "right", sizes }).sizes], ["right", { "--size-code": 55 }]);
  for (const bad of ["{", "null", '{"left":{"code":"x","stage":500}}']) assert.deepEqual(begin({ sizes: bad }).sizes, {});
});

test("settings from before the themes still count", () => {
  const start = (saved, systemDark, store = "") => begin(saved, systemDark, store).dataset.theme;
  assert.equal(start({}, false), "chalkboard"); // dark for everyone until they choose
  assert.equal(start({}, true), "chalkboard");
  assert.equal(start({ theme: "dark", colours: "ayu" }, false), "ayu-dark");
  assert.equal(start({ theme: "light", colours: "one" }, true), "one-light");
  assert.equal(start({ theme: "github-dark", colours: "ayu" }, false), "github-dark");
  assert.equal(start({ theme: "dark", "codeviz:theme": "solarized-light" }, true, "codeviz:"), "solarized-light");
});
