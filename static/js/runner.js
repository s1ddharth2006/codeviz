// Talks to the worker: starts it, sends code, and stops it if it hangs.

import { startWorker } from "./boxed.js";

const RUN_LIMIT = 10_000; // once the code itself is running
const PACKAGE_LIMIT = 120_000; // to download what it imports
const SHALLOW = 250; // calls inside calls that fit in any browser, even through sorted() or __repr__
const TOO_DEEP = /call stack|too much recursion/i; // what browsers say when they run out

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
    this.queue = Promise.resolve();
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
    if (!data) return; // a program can send things too, through Pyodide's `js` module
    if (data.type === "stage") this.onStage(data.stage);
    else if (data.type === "ready") { this.markReady(); this.onStage("ready"); }
    else if (data.type === "failed") { console.error(data.message); this.onStage("failed"); }
    else if (this.pending && data.id === this.pending.id) {
      const { resolve, on, message } = this.pending;
      if (data.type === "packages" || data.type === "point") { on?.(data); return; }
      if (data.type === "started") { this.allow(RUN_LIMIT, "Stopped after 10 seconds", "One line was still working. Try it with a smaller input."); return; }
      clearTimeout(this.pending.timer);
      this.pending = null;
      if (data.type === "result") resolve(data);
      else {
        console.error(data.message);
        this.start(); // Python is in an unknown state after a crash
        if (message.type === "run" && !message.deepest && TOO_DEEP.test(data.message)) {
          // Run it again with a lower limit, so Python itself can say what happened, and where.
          this.ready.then(() => this.post({ ...message, deepest: SHALLOW }, resolve, on));
          return;
        }
        resolve({ problem: problem("Python stopped unexpectedly", "The code may have called itself too deeply or used too much memory.") });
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
      pending.resolve({ problem: problem(title, explain) });
    }, ms);
  }

  /** Send one job and wait for its answer. Jobs queue up behind each other. */
  ask(message, on) {
    const job = this.queue.then(() => this.ready).then(() => new Promise((resolve) => this.post(message, resolve, on)));
    this.queue = job;
    return job;
  }

  post(message, resolve, on) {
    const id = this.nextId++;
    this.pending = { id, resolve, on, message };
    this.allow(PACKAGE_LIMIT, "Packages took too long to download", "Check your connection, then run it again.");
    this.worker.postMessage({ ...message, id });
  }

  /**
   * Trace `code`. `inputs` are the lines typed so far, `ended` means there are no
   * more, and the same `seed` gives the same random numbers.
   */
  async run(code, { inputs = [], ended = false, seed = 0, onPackages } = {}) {
    const data = await this.ask({ type: "run", code, inputs, ended, seed }, ({ message }) => onPackages?.(message));
    return data.problem ?? { ...JSON.parse(data.json), shapes: JSON.parse(data.shapes), cost: JSON.parse(data.cost) };
  }

  /** The mix-up that explains why somebody thought `code` prints `answer`, or null. */
  async mistake(code, answer, { inputs = [], ended = false, seed = 0 } = {}) {
    const data = await this.ask({ type: "mistake", code, answer, inputs, ended, seed });
    return data.problem ? null : JSON.parse(data.json);
  }

  /** What could be made bigger in `code`, and the guess at its time and space. */
  async inputs(code) {
    const data = await this.ask({ type: "inputs", code });
    return data.problem ? { choices: [], cost: null } : { choices: JSON.parse(data.json), cost: JSON.parse(data.cost) };
  }

  /** Count its lines at each size. `onPoint` hears {size, lines}. Gives {why} it stopped, or {problem}. */
  async grow(code, index, onPoint) {
    const data = await this.ask({ type: "grow", code, index }, ({ json }) => {
      const point = JSON.parse(json);
      if (point.size) onPoint(point);
    });
    return data.problem ? { problem: data.problem.error } : JSON.parse(data.json) ?? {};
  }
}
