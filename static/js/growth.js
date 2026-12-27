// Finds the curve that best fits how many lines a program ran at each size, and
// compares it with the guess from reading the code. No drawing here.

const factorial = (n) => { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; };

// From slowest growing to fastest. `power` puts them in order.
export const CURVES = [
  { name: "1", power: 0, at: () => 1 },
  { name: "log n", power: 0.5, at: (n) => Math.log2(n) },
  { name: "n", power: 1, at: (n) => n },
  { name: "n log n", power: 1.5, at: (n) => n * Math.log2(n) },
  { name: "n^2", power: 2, at: (n) => n ** 2 },
  { name: "n^2 log n", power: 2.5, at: (n) => n ** 2 * Math.log2(n) },
  { name: "n^3", power: 3, at: (n) => n ** 3 },
];
const NEEDED = 4; // points before it's worth fitting a curve
const LOOSE = 0.2; // typical miss, as a share, past which there's no clear pattern

/** lines = a * curve + b, giving every point the same say however big it is. */
function line(points, at) {
  let w = 0, x = 0, y = 0, xx = 0, xy = 0;
  for (const { size, lines } of points) {
    const weight = 1 / lines ** 2, f = at(size);
    w += weight; x += weight * f; y += weight * lines; xx += weight * f * f; xy += weight * f * lines;
  }
  const spread = w * xx - x * x;
  let a = spread > 1e-12 * w * xx ? (w * xy - x * y) / spread : 0;
  let b = (y - a * x) / w;
  if (b < 0) { b = 0; a = xy / xx; } // a program can't start with fewer than no lines
  return { a, b, miss: Math.sqrt(points.reduce((sum, { size, lines }) => sum + ((a * at(size) + b - lines) / lines) ** 2, 0) / points.length) };
}

/** Growth that multiplies with each extra item, by whatever number fits best. */
function multiplying(points) {
  let best = null;
  for (let base = 1.15; base <= 6; base += 0.05) {
    const at = (n) => base ** n;
    if (!Number.isFinite(at(points.at(-1).size))) break;
    const found = line(points, at);
    if (found.a > 0 && (!best || found.miss < best.miss)) best = { ...found, at, base, name: `${+base.toFixed(1)}^n`, power: 90 };
  }
  return best;
}

/** The best curve for `points` ({size, lines}), or null if there are too few. */
export function fit(points) {
  if (points.length < NEEDED) return null;
  const counts = points.map((p) => p.lines);
  if (Math.max(...counts) <= Math.min(...counts) * 1.25) return { name: "1", power: 0, at: () => 1, ...line(points, () => 1), clear: true };

  // The small sizes are mostly set-up, so the bigger ones decide.
  const most = points.length > 8 ? points.slice(Math.floor(points.length / 3)) : points;
  const tried = CURVES.slice(1).map((curve) => ({ ...curve, ...line(most, curve.at) })).filter((found) => found.a > 0);
  if (points.at(-1).size <= 60) {
    const grows = multiplying(most);
    if (grows) tried.push(grows);
    if (points.at(-1).size <= 14) tried.push({ name: "n!", power: 99, at: factorial, ...line(most, factorial) });
  }
  const closest = Math.min(...tried.map((found) => found.miss));
  // Between two that fit about as well, the simpler one.
  const best = tried.find((found) => found.miss <= Math.max(closest * 1.25, 0.004));
  return best ? { ...best, clear: best.miss <= LOOSE } : { ...CURVES[0], ...line(points, () => 1), clear: false };
}

/** How many times more lines for twice the size, at the sizes that were tried. */
export function doubling({ a, b, at }, points) {
  const half = points.at(-1).size / 2;
  return (a * at(half * 2) + b) / (a * at(half) + b);
}

// --- Against the guess ---------------------------------------------------------------------

/** How fast `O(n * m log n)` grows if every letter in `growing` does, and the rest stay put. */
function powerOf(cost, growing) {
  const terms = cost.replace(/^O\(|\)$/g, "").replace(/log log \w+/g, "").replace(/log \(([^()]*)\)/g, (_, inside) => `log ${inside.match(/[a-z]/i)?.[0] ?? "n"}`).replace(/[()]/g, "").split("+");
  return Math.max(...terms.map((term) => {
    const text = term.trim();
    if (text.includes("!")) return 99;
    const raised = text.match(/\b\d+(?:\.\d+)?\^(\w)/) ?? text.match(/\b\w\^([a-z])/i);
    if (raised && growing.has(raised[1])) return 90;
    let power = 0;
    for (const [, letter] of text.matchAll(/log (\w)/g)) if (growing.has(letter)) power += 0.5;
    for (const [, letter, times] of text.replace(/log \w/g, "").matchAll(/\b([a-z])\b(?:\^(\d+(?:\.\d+)?))?/gi)) if (growing.has(letter)) power += Number(times ?? 1);
    return power;
  }));
}

/** Everything the guess could mean for the one input that grew. */
export function powersOf(guess) {
  const powers = new Set();
  for (const [cost] of guess.matchAll(/O\((?:[^()]|\([^()]*\))*\)/g)) {
    const letters = [...new Set(cost.slice(1).match(/\b[a-z]\b/gi) ?? [])];
    for (let pick = letters.length ? 1 : 0; pick < 2 ** letters.length; pick++) powers.add(powerOf(cost, new Set(letters.filter((_, i) => pick & (1 << i)))));
  }
  return [...powers];
}

/** "same", "fewer" or "more" lines than the guess allows for. */
export function compare(found, guess) {
  const powers = powersOf(guess);
  if (!powers.length) return null;
  const fast = found.power >= 90;
  if (powers.some((power) => (fast ? power >= 90 : Math.abs(power - found.power) < 0.3))) return "same";
  return Math.max(...powers) > found.power ? "fewer" : "more";
}
