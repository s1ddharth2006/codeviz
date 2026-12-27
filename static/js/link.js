// Shared code kept inside the link itself, so sharing needs no server. The part of
// an address after # stays in the browser: not even the host sees it.

const LIMITS = { code: 20_000, expected: 5_000, title: 120 }; // the same as models.py
const MOST_BYTES = 200_000; // once unpacked, whatever a made-up link claims
const DAMAGED = "That link is damaged or incomplete";

async function pipe(bytes, transform) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MOST_BYTES) { await reader.cancel(); throw new Error("too large"); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** Squeeze a snippet into text that's safe in an address. */
export async function pack({ code, expected = "", title = "" }) {
  if (!code.trim()) throw new Error("There's no code to share yet.");
  for (const [name, text] of Object.entries({ code, expected, title })) {
    if (text.length <= LIMITS[name]) continue;
    const what = { code: "code", expected: "expected output", title: "title" }[name];
    throw new Error(`The ${what} is longer than ${LIMITS[name].toLocaleString("en-GB")} characters, so it won't fit in a link.`);
  }
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify([code, expected, title])), new CompressionStream("deflate-raw"));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Read it back. Anyone can write a link, so nothing about it is trusted. */
export async function unpack(text) {
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = await pipe(Uint8Array.from(binary, (c) => c.charCodeAt(0)), new DecompressionStream("deflate-raw"));
    const [code, expected, title] = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    for (const [name, value] of Object.entries({ code, expected, title })) {
      if (typeof value !== "string" || value.length > LIMITS[name]) throw new Error(name);
    }
    return { code, expected, title };
  } catch {
    throw new Error(DAMAGED);
  }
}
