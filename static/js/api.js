// Calls to the server.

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

export const saveSnippet = (snippet) => post("/api/snippets/", snippet);
export const loadSnippet = (id) => send(`/api/snippets/${encodeURIComponent(id)}/`);
