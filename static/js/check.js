// Compares printed output with what was expected.

const tidy = (text) => {
  const lines = text.replaceAll("\r\n", "\n").split("\n").map((line) => line.trimEnd());
  while (lines.length && lines.at(-1) === "") lines.pop();
  return lines;
};

/** Ignores spaces at line ends and blank lines at the bottom. */
export function checkOutput(expected, actual) {
  const want = tidy(expected);
  const got = tidy(actual);
  if (!want.length) return null;
  const count = Math.max(want.length, got.length);
  for (let i = 0; i < count; i++) {
    if (want[i] !== got[i]) return { ok: false, line: i + 1, want: want[i], got: got[i] };
  }
  return { ok: true };
}

export function describeCheck(result) {
  if (!result) return "";
  if (result.ok) return "Final output matches";
  if (result.got === undefined) return `Output line ${result.line} is missing: ${result.want || "(blank)"}`;
  if (result.want === undefined) return `Output line ${result.line} is extra: ${result.got || "(blank)"}`;
  return `Output line ${result.line} is ${result.got || "(blank)"}, not ${result.want || "(blank)"}`;
}
