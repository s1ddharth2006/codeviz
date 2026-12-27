// Compares printed output with what was expected.

const tidy = (text) => {
  const lines = text.replaceAll("\r\n", "\n").split("\n").map((line) => line.trimEnd());
  while (lines.length && lines.at(-1) === "") lines.pop();
  return lines;
};

/** Ignores spaces at line ends and blank lines at the bottom. `at` is where in the
    output it first goes wrong, or null if that's something never printed. */
export function checkOutput(expected, actual) {
  const want = tidy(expected);
  const got = tidy(actual);
  if (!want.length) return null;
  const count = Math.max(want.length, got.length);
  for (let i = 0; i < count; i++) {
    if (want[i] === got[i]) continue;
    let same = 0;
    while (got[i] !== undefined && want[i]?.[same] === got[i][same] && same < got[i].length) same++;
    const before = actual.split("\n").slice(0, i).reduce((sum, line) => sum + line.length + 1, 0);
    return { ok: false, line: i + 1, want: want[i], got: got[i], at: got[i] === undefined ? null : before + same };
  }
  return { ok: true };
}

/** The step just before the character at `at` was printed, or -1. */
export function stepThatPrinted(steps, at) {
  if (at === null || at === undefined) return -1;
  const after = steps.findIndex(({ out }) => out > at);
  return after === -1 ? -1 : Math.max(0, after - 1);
}

export function describeCheck(result) {
  if (!result) return "";
  if (result.ok) return "Final output matches";
  if (result.got === undefined) return `Output line ${result.line} is missing: ${result.want || "(blank)"}`;
  if (result.want === undefined) return `Output line ${result.line} is extra: ${result.got || "(blank)"}`;
  return `Output line ${result.line} is ${result.got || "(blank)"}, not ${result.want || "(blank)"}`;
}
