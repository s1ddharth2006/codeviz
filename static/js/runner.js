// Talks to the worker: starts it, sends code, and stops it if it hangs.

import { startWorker } from "./boxed.js";

const RUN_LIMIT = 10_000; // once the code itself is running
const PACKAGE_LIMIT = 120_000; // to download what it imports

const problem = (title, explain) => ({
  steps: [], stdout: "", pointers: {}, needs: null, skipped: 0, error: { kind: "stopped", title, explain, line: null },
});

export class Runner {
  /** `onStage` hears "download", "start", "tracer", "ready" and "failed". */
  /** `sources` maps the names of our Python files to their addresses. */
  constructor({ workerUrl, sources, pyodideUrl, onStage }) {
    Object.assign(this, { workerUrl, sources, pyodideUrl, onStage });
    this.nextId = 1;
    this.pending = null;
  }

  start() {
    this.worker?.terminate();
    this.ready = new Promise((resolve) => { this.markReady = resolve; });
    const worker = startWorker(this.workerUrl);
    this.worker = worker;
    worker.onmessage = ({ data }) => this.receive(data);
    worker.onerror = (event) => {
      event.preventDefault();
      if (this.pending) this.receive({ type: "crashed", id: this.pending.id });
      else this.onStage("failed");
    };
    this.loaded ??= Promise.all(
      Object.entries(this.sources).map(async ([name, url]) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${name}.py: ${response.status}`);
        return [name, await response.text()];
      }),
    ).then(Object.fromEntries);
    this.loaded.then(
      (sources) => worker.postMessage({ type: "init", sources, pyodideUrl: this.pyodideUrl }),
      () => { this.loaded = null; this.onStage("failed"); },
    );
  }

  receive(data) {
    if (data.type === "stage") this.onStage(data.stage);
    else if (data.type === "ready") { this.markReady(); this.onStage("ready"); }
    else if (data.type === "failed") { console.error(data.message); this.onStage("failed"); }
    else if (this.pending && data.id === this.pending.id) {
      const { resolve, onPackages } = this.pending;
      if (data.type === "packages") { onPackages?.(data.message); return; }
      if (data.type === "started") { this.allow(RUN_LIMIT, "Stopped after 10 seconds", "One line was still working. Try it with a smaller input."); return; }
      clearTimeout(this.pending.timer);
      this.pending = null;
      if (data.type === "result") resolve({ ...JSON.parse(data.json), cost: JSON.parse(data.cost) });
      else {
        console.error(data.message);
        this.start(); // Python is in an unknown state after a crash
        resolve(problem("Python stopped unexpectedly", "The code may have called itself too deeply or used too much memory."));
      }
    }
  }

  /** Give the current stage this long, then stop the worker and say why. */
  allow(ms, title, explain) {
    const { pending } = this;
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      this.pending = null;
      this.start();
      pending.resolve(problem(title, explain));
    }, ms);
  }

  /**
   * Trace `code`. `inputs` are the lines typed so far, `ended` means there are no
   * more, and the same `seed` gives the same random numbers.
   */
  async run(code, { inputs = [], ended = false, seed = 0, onPackages } = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending = { id, resolve, onPackages };
      this.allow(PACKAGE_LIMIT, "Packages took too long to download", "Check your connection, then run it again.");
      this.worker.postMessage({ type: "run", id, code, inputs, ended, seed });
    });
  }
}
