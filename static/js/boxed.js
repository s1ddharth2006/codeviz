// Starts the Python workers.
//
// Our own server sends worker.js with a security policy that keeps the code it runs
// off the internet (visualizer/headers.py). GitHub Pages can't send headers, so there
// the worker starts inside a hidden, sandboxed frame. A worker made from a blob takes
// on the policy of the page that made it, and frame.html carries the same policy.
// The sandbox gives the frame no origin, so the code can't open what this site, or
// another one at the same address, has saved in the browser.

export function startWorker(url) {
  const { frame } = document.body.dataset;
  return frame ? new BoxedWorker(frame, url) : new Worker(url, { type: "module" });
}

/** Looks like a Worker from the outside. */
class BoxedWorker {
  constructor(frameUrl, workerUrl) {
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    port1.onmessage = ({ data }) => (data.failed ? this.fail(data.failed) : this.onmessage?.({ data: data.message }));

    const source = fetch(workerUrl).then((response) => {
      if (!response.ok) throw new Error(`${workerUrl}: ${response.status}`);
      return response.text();
    });
    this.frame = document.createElement("iframe");
    this.frame.sandbox = "allow-scripts";
    this.frame.className = "python-frame";
    this.frame.setAttribute("aria-hidden", "true");
    this.frame.tabIndex = -1;
    this.frame.src = frameUrl;
    this.frame.addEventListener("load", () => {
      source.then(
        // The frame has no origin of its own to name, and only we can load it here.
        (text) => this.frame.contentWindow?.postMessage(text, "*", [port2]),
        (error) => this.fail(error.message),
      );
    }, { once: true });
    document.body.append(this.frame);
  }

  fail(message) {
    console.error(message);
    this.onerror?.(new ErrorEvent("error", { message, cancelable: true }));
  }

  /** Messages sent before the worker is up wait for it. */
  postMessage(data) { this.port.postMessage(data); }

  /** Taking the frame away stops its worker, even in the middle of an endless loop. */
  terminate() {
    this.port.close();
    this.frame.remove();
  }
}
