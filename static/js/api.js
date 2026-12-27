// Saving and opening shared code: on our server, or in the link itself where there's
// no server, as on GitHub Pages.

import { pack, unpack } from "./link.js";

const IN_LINK = "#code=";
const hasServer = document.body.dataset.share !== "link";
const token = () => document.querySelector("input[name=csrfmiddlewaretoken]").value;

async function send(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  let data = {};
  try { data = await response.json(); } catch { /* an HTML error page */ }
  if (!response.ok) {
    const error = new Error(data.error ?? "The server returned an error. Try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}

const post = (url, body) =>
  send(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRFToken": token() },
    body: JSON.stringify(body),
  });

/** An address that opens this snippet. */
export async function shareLink(snippet) {
  const page = location.origin + location.pathname;
  if (!hasServer) return `${page}${IN_LINK}${await pack(snippet)}`;
  const { id } = await post("/api/snippets/", snippet);
  return `${page}?s=${id}`;
}

/** Whether this page's address holds shared code. */
export function hasShared() {
  return location.hash.startsWith(IN_LINK) || (hasServer && new URLSearchParams(location.search).has("s"));
}

export function loadShared() {
  if (location.hash.startsWith(IN_LINK)) return unpack(location.hash.slice(IN_LINK.length));
  return send(`/api/snippets/${encodeURIComponent(new URLSearchParams(location.search).get("s"))}/`);
}
