// Runs inside frame.html, where build_site puts it. See boxed.js.
//
// Chrome refuses module workers without an origin, so this starts an ordinary one.
// Pyodide turns those away, and tells them apart by calling importScripts. Everything
// it needs here works in both, so we take importScripts away. Check this again when
// changing the version of Pyodide.
const ORDINARY = "self.importScripts = undefined;\n";

addEventListener("message", ({ source, data, ports: [port] }) => {
  if (source !== parent || !port) return;
  const worker = new Worker(URL.createObjectURL(new Blob([ORDINARY, data], { type: "text/javascript" })));
  worker.onmessage = (event) => port.postMessage({ message: event.data });
  worker.onerror = (event) => {
    event.preventDefault();
    port.postMessage({ failed: event.message || "The worker couldn't start" });
  };
  port.onmessage = (event) => worker.postMessage(event.data);
}, { once: true });
