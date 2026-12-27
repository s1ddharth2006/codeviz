// Works out suggestions with Jedi, in a second copy of Python. It's separate from
// worker.js so that suggestions never wait for a program that's running.
// The server gives this file the same strict security policy as worker.js.

let python = null;
let complete = null;
let describe = null;
let waiting = null; // only the newest question matters
let busy = false;

self.onmessage = async ({ data }) => {
  if (data.type === "init") {
    try {
      const { loadPyodide } = await import(`${data.pyodideUrl}pyodide.mjs`);
      python = await loadPyodide({ indexURL: data.pyodideUrl });
      await python.loadPackage("jedi", { messageCallback() {} });
      const namespace = python.toPy({ __name__: "complete" });
      python.runPython(data.source, { globals: namespace, filename: "complete.py" });
      complete = namespace.get("complete");
      describe = namespace.get("describe");
      complete("[].", 1, 3); // reads Python's own type information, which is slow once
      self.postMessage({ type: "ready" });
    } catch (error) {
      self.postMessage({ type: "failed", message: String(error) });
    }
    return;
  }
  if (data.type === "describe") {
    self.postMessage({ type: "answer", id: data.id, json: describe(data.index, data.name) });
    return;
  }
  if (waiting) self.postMessage({ type: "answer", id: waiting.id, json: "null" });
  waiting = data;
  if (busy) return;
  busy = true;
  while (waiting) {
    await new Promise((resolve) => setTimeout(resolve)); // let newer questions arrive
    const { id, code, line, column } = waiting;
    waiting = null;
    await fetchImports(code);
    self.postMessage({ type: "answer", id, json: complete(code, line, column) });
  }
  busy = false;
};

const fetched = new Set();

/** Suggestions for NumPy and the like need the package itself. The code is often
    half written, so look for its import lines and not for whole programs. */
async function fetchImports(code) {
  const names = [];
  for (const [, from, list] of code.matchAll(/^[ \t]*(?:from[ \t]+(\w+)|import[ \t]+([\w., \t]+))/gm)) {
    if (from) names.push(from);
    else for (const part of list.split(",")) names.push(part.trim().split(/[.\s]/)[0]);
  }
  const fresh = names.filter((name) => name && !fetched.has(name));
  if (!fresh.length) return;
  fresh.forEach((name) => fetched.add(name));
  try {
    await python.loadPackagesFromImports(fresh.map((name) => `import ${name}`).join("\n"), { messageCallback() {}, errorCallback() {} });
  } catch { /* no suggestions for it, then */ }
}
