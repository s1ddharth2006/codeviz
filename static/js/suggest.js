// Which suggestions to show for what's been typed so far, and in what order.

const hidden = (name) => (name.startsWith("__") ? 2 : name.startsWith("_") ? 1 : 0);

/**
 * `items` are [name, kind] pairs. The word itself always comes first, if it's a
 * name already, so that Enter never swaps it for another. Then names that start with the word come first, then
 * names that hold it further in, such as heappush for "push". Within each, names
 * from the visitor's own code come before Python's.
 */
export function rank(items, word, code = "") {
  const typed = word.toLowerCase();
  const own = new Set(code.match(/[A-Za-z_]\w*/g) ?? []);
  const scored = [];
  items.forEach(([name, kind], index) => {
    const at = name.toLowerCase().indexOf(typed);
    if (at === -1 || (at > 0 && typed.length < 2)) return;
    const match = word && name === word ? -1 : name.startsWith(word) ? 0 : at === 0 ? 1 : 2;
    const mine = own.has(name.replace(/=$/, "")) && kind !== "keyword" ? 0 : 1;
    scored.push({ name, kind, index, at, order: [match, word ? 0 : hidden(name), name.endsWith("=") ? 0 : 1, mine, hidden(name)] });
  });
  scored.sort((a, b) => {
    for (let i = 0; i < a.order.length; i++) if (a.order[i] !== b.order[i]) return a.order[i] - b.order[i];
    return a.index - b.index;
  });
  return scored;
}

/** Whether typing here should bring up suggestions by itself. */
export function shouldSuggest(before, tokenType) {
  if (/string|comment/.test(tokenType ?? "")) return false;
  if (/(^|[^\w.])\d[\w.]*$/.test(before)) return false; // a number
  if (/\b(def|class|as)\s+\w*$/.test(before)) return false; // a new name
  return /[A-Za-z_]\w*$|[\w)\]}"']\.$/.test(before);
}

/**
 * How far to indent the line after `line`, given what CodeMirror suggests.
 * Statements that end a block step back out, as in VS Code.
 */
export function indentAfter(line, suggested, unit = 4) {
  const indent = /^ */.exec(line)[0].length;
  const ends = /^\s*(return|pass|break|continue|raise)\b/.test(line);
  // More than this line's own indent means an open bracket: leave it alone.
  return ends && suggested <= indent ? Math.max(0, indent - unit) : suggested;
}

/** The indent `except:` should have: that of the `try` it belongs to. */
export function exceptIndent(lines) {
  let within = /^ */.exec(lines.at(-1))[0].length;
  for (let i = lines.length - 2; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    const indent = /^ */.exec(lines[i])[0].length;
    if (indent <= within && /^\s*(try|except\b.*)\s*:/.test(lines[i])) return indent;
    within = Math.min(within, indent);
  }
  return null;
}
