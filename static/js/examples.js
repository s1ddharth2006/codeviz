// The ready-made programs in the Example menu, in menu order. Each file in
// examples/ is one group.
//
// A program has an `about` line, its `time` and `space`, and its `code`. `open`
// is the line of code where a freshly loaded program is parked, just before that
// line runs, so there's something to look at before you press play. `openTime: 2`
// waits for the second time.
//
// `why` has captions that explain the purpose of some lines: see purpose.js.

import arrays from "./examples/arrays.js";
import doubly from "./examples/doubly.js";
import dynamic from "./examples/dynamic.js";
import graphs from "./examples/graphs.js";
import greedy from "./examples/greedy.js";
import linked from "./examples/linked.js";
import numbers from "./examples/numbers.js";
import paths from "./examples/paths.js";
import recursion from "./examples/recursion.js";
import sorting from "./examples/sorting.js";
import stacks from "./examples/stacks.js";
import trees from "./examples/trees.js";

const GROUPS = [arrays, sorting, stacks, linked, doubly, trees, graphs, paths, recursion, dynamic, greedy, numbers];

export const EXAMPLES = GROUPS.flatMap(({ group, programs }) =>
  programs.map((program) => {
    const { about, time, space, open } = program;
    const code = `# ${about}\n# Time: ${time}\n# Space: ${space}\n\n${program.code}`;
    const openLine = code.split("\n").findIndex((line) => line.trim() === open) + 1;
    return { ...program, group, code, openLine };
  }),
);

export function openingStep({ openLine, openTime = 1 }, steps) {
  const times = steps.flatMap((s, i) => (s.event === "line" && s.line === openLine ? [i] : []));
  return times[openTime - 1] ?? 0;
}
