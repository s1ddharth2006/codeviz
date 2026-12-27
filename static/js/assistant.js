// Asks completer.js for suggestions.

import { startWorker } from "./boxed.js";

export class Assistant {
  constructor({ workerUrl, sourceUrl, pyodideUrl }) {
    Object.assign(this, { workerUrl, sourceUrl, pyodideUrl });
    this.nextId = 1;
    this.asked = new Map();
    this.state = "off"; // then "loading", "ready" or "failed"
  }

  /** Start loading. Safe to call again. */
  start() {
    if (this.state !== "off") return;
    this.state = "loading";
    this.ready = new Promise((resolve) => { this.settle = resolve; });
    const finish = (state) => { this.state = state; this.settle(state === "ready"); };
    this.worker = startWorker(this.workerUrl);
    this.worker.onerror = (event) => { event.preventDefault(); finish("failed"); };
    this.worker.onmessage = ({ data }) => {
      if (data.type === "answer") {
        this.asked.get(data.id)?.(JSON.parse(data.json));
        this.asked.delete(data.id);
      } else {
        if (data.type === "failed") console.error(data.message);
        finish(data.type);
      }
    };
    fetch(this.sourceUrl)
      .then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
      .then((source) => this.worker.postMessage({ type: "init", source, pyodideUrl: this.pyodideUrl }))
      .catch(() => finish("failed"));
  }

  async ask(question) {
    this.start();
    if (!(await this.ready)) return null;
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.asked.set(id, resolve);
      this.worker.postMessage({ ...question, id });
    });
  }

  /** [name, kind] pairs, or null if a newer question replaced this one. */
  complete(code, line, column) { return this.ask({ type: "complete", code, line, column }); }

  describe(index, name) { return this.ask({ type: "describe", index, name }); }
}
