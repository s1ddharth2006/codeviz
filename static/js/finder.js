// Searching the algorithms. No drawing here.

const SUPERSCRIPTS = { "²": "^2", "³": "^3", "ⁿ": "^n" };

/** `O(n × 2ⁿ)`, `o(n*2^n)` and `n 2^n` all come out alike. */
const plain = (text) => text.toLowerCase().replace(/[²³ⁿ]/g, (c) => SUPERSCRIPTS[c]).replace(/[×*]/g, " ").replace(/o\(/g, " ").replace(/[()?!,.:'"-]/g, " ").replace(/\s+/g, " ").trim();

/**
 * The entries ({title, group, about, cost}) that have every word of `query` in
 * them, best first: in the title, then in the topic or cost, then in what it does.
 */
export function find(entries, query) {
  const words = plain(query).split(" ").filter(Boolean);
  if (!words.length) return entries;
  // A cost is looked for whole, so that "n" doesn't find nearly everything.
  const cost = /^\s*o\s*\(|[²³ⁿ^]|\blog\b/i.test(query) ? plain(query) : null;
  const found = [];
  entries.forEach((entry, index) => {
    const [title, group, about, price] = [entry.title, entry.group, entry.about ?? "", entry.cost ?? ""].map(plain);
    if (cost) {
      if (price === cost) found.push({ entry, index, rank: 0 });
      else if (price.includes(cost)) found.push({ entry, index, rank: 1 });
      return;
    }
    const at = (text, word) => (text.startsWith(word) || text.includes(` ${word}`) ? 0 : text.includes(word) ? 0.5 : null);
    let rank = 0;
    for (const word of words) {
      const best = [at(title, word), at(group, word) ?? null, at(about, word) ?? null].map((r, i) => (r === null ? Infinity : r + i * 2));
      const nearest = Math.min(...best);
      if (nearest === Infinity) return;
      rank += nearest;
    }
    found.push({ entry, index, rank });
  });
  return found.sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ entry }) => entry);
}
