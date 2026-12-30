// Runs the user's Python with Pyodide, away from the page.
// It runs under its own security policy (visualizer/headers.py, or boxed.js where
// there is no server), which stops the code in here from reaching anything but Pyodide's own files.

let python = null;
let runJson = null;
let guessJson = null;
let explainJson = null;
let findMistake = null;
let grow = null;

// A program can reach this through Pyodide's `js` module, and the page would wait for ever.
self.close = () => {};

self.onmessage = async ({ data }) => {
  if (data.type === "init") {
    try {
      self.postMessage({ type: "stage", stage: "download" });
      const { loadPyodide } = await import(`${data.pyodideUrl}pyodide.mjs`);
      self.postMessage({ type: "stage", stage: "start" });
      python = await loadPyodide({
        indexURL: data.pyodideUrl,
        env: { MPLBACKEND: "agg" }, // Matplotlib would look for a page to draw on
      });
      self.postMessage({ type: "stage", stage: "tracer" });
      python.FS.mkdir("/codeviz");
      for (const [name, source] of Object.entries(data.sources)) python.FS.writeFile(`/codeviz/${name}.py`, source);
      const path = python.pyimport("sys").path;
      path.insert(0, "/codeviz");
      runJson = python.pyimport("tracer").run_json;
      guessJson = python.pyimport("complexity").guess_json;
      explainJson = python.pyimport("explain").explain_json;
      findMistake = python.pyimport("mistakes").find_json;
      grow = python.pyimport("grow");
      path.remove("/codeviz"); // out of the way of the visitor's own imports
      runJson("pass"); // the first run is slow; get it out of the way
      self.postMessage({ type: "ready" });
    } catch (error) {
      self.postMessage({ type: "failed", message: String(error) });
    }
  } else if (data.type === "run") {
    try {
      // Fetches NumPy, pandas and so on if the code imports them. Names Pyodide
      // doesn't know are left for Python to report.
      await python.loadPackagesFromImports(data.code, {
        messageCallback: (message) => self.postMessage({ type: "packages", id: data.id, message }),
        errorCallback: (message) => console.warn(message),
      });
      self.postMessage({ type: "started", id: data.id });
      const json = runJson(data.code, JSON.stringify(data.inputs), data.ended, data.seed, data.deepest);
      self.postMessage({ type: "result", id: data.id, json, shapes: explainJson(data.code), cost: guessJson(data.code) });
    } catch (error) {
      self.postMessage({ type: "crashed", id: data.id, message: String(error) });
    }
  } else if (data.type === "mistake") {
    try {
      self.postMessage({ type: "started", id: data.id });
      self.postMessage({ type: "result", id: data.id, json: findMistake(data.code, data.answer, JSON.stringify(data.inputs), data.ended, data.seed) });
    } catch (error) {
      self.postMessage({ type: "crashed", id: data.id, message: String(error) });
    }
  } else if (data.type === "inputs") {
    self.postMessage({ type: "result", id: data.id, json: grow.inputs_json(data.code), cost: guessJson(data.code) });
  } else if (data.type === "grow") {
    try {
      await python.loadPackagesFromImports(data.code, { messageCallback() {}, errorCallback() {} });
      self.postMessage({ type: "started", id: data.id });
      const points = grow.study_json(data.code, data.index);
      let last = "null";
      for (const json of points) {
        last = json;
        self.postMessage({ type: "point", id: data.id, json });
      }
      points.destroy();
      self.postMessage({ type: "result", id: data.id, json: last });
    } catch (error) {
      self.postMessage({ type: "crashed", id: data.id, message: String(error) });
    }
  }
};
