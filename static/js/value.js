// Turns recorded values into the text Python would show.
// The format is described at the top of py/tracer.py.

const VALUE_NAMES = ["val", "value", "data", "key", "name", "id"];

export const isRef = (v) => v !== null && typeof v === "object" && "ref" in v;

export function same(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  return a.ref === b.ref && a.type === b.type && a.repr === b.repr;
}

export function scalar(v) {
  if (v === null) return "None";
  return typeof v === "number" ? String(v) : v.repr;
}

/** The attribute that best stands for an object, such as a node's `val`. */
export function mainValue(entry) {
  for (const name of VALUE_NAMES) {
    if (name in entry.attrs && !isRef(entry.attrs[name])) return entry.attrs[name];
  }
  return Object.values(entry.attrs).find((v) => v !== null && !isRef(v));
}

/** A value as a name to put on a picture: strings lose their quotes. */
export const plain = (v) => (v !== null && v.type === "str" ? v.repr.slice(1, -1) : scalar(v));

/**
 * What to write on a node. A trie's nodes often hold nothing but a flag, so for
 * nodes with many children a flag shows as its name when it's true.
 */
export function nodeLabel(entry, many) {
  const main = mainValue(entry);
  if (main === undefined) return "";
  if (many && main?.type === "bool") {
    return main.repr === "True" ? Object.keys(entry.attrs).find((a) => entry.attrs[a] === main) : "";
  }
  return many ? plain(main) : scalar(main);
}

export function show(v, heap, depth = 2, limit = 6) {
  if (!isRef(v)) return scalar(v);
  const entry = heap[v.ref];
  if (!entry) return "…";
  if (entry.type === "object") {
    const main = mainValue(entry);
    return `${entry.class}(${main === undefined ? "" : scalar(main)})`;
  }

  const items = entry.items;
  const total = items.length + (entry.more ?? 0);
  if (total === 0) {
    return { list: "[]", tuple: "()", dict: "{}", deque: "deque([])", array: "array([])" }[entry.type] ?? `${entry.type}()`;
  }
  let inner = "…";
  if (depth > 0) {
    const part = (x) => show(x, heap, depth - 1, limit);
    const texts = items.slice(0, limit).map((x) => (entry.type === "dict" ? `${part(x[0])}: ${part(x[1])}` : part(x)));
    if (total > texts.length) texts.push("…");
    inner = texts.join(", ");
  }
  switch (entry.type) {
    case "list": return `[${inner}]`;
    case "tuple": return total === 1 ? `(${inner},)` : `(${inner})`;
    case "array": return `array([${inner}])`;
    case "deque": return `deque([${inner}])`;
    case "frozenset": return `frozenset({${inner}})`;
    default: return `{${inner}}`;
  }
}

export const clip = (text, length) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);
