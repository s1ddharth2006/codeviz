// Wires the page together and holds its state.

import { hasShared, loadShared, shareLink } from "./api.js";
import { Assistant } from "./assistant.js";
import { checkOutput, describeCheck } from "./check.js";
import { CostPanel } from "./cost.js";
import { Editor, icon } from "./editor.js";
import { EXAMPLES, openingStep } from "./examples.js";
import { beginStep, finishStep, prefersStill, setSpeed } from "./motion.js";
import { Player } from "./player.js";
import { Canvas } from "./render/canvas.js";
import { Stack } from "./render/stack.js";
import { Runner } from "./runner.js";
import { Timeline } from "./timeline.js";
import { buildTrace } from "./trace.js";
import { show } from "./value.js";

const $ = (id) => document.getElementById(id);
const DRAFT = "draft"; // the visitor's own code
const EDITED = "edited"; // a ready-made or shared program they've changed
const SHARED = "shared"; // from a link, until they change it
const STARTER = "# Write or paste your Python here, then press Run.\n\n";

// Every site at name.github.io shares one store, so there our names get a prefix.
const prefix = document.documentElement.dataset.store ?? "";
const store = {
  get(key) { try { return localStorage.getItem(prefix + key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(prefix + key, value); } catch { /* storage is blocked */ } },
};

const state = {
  trace: null,
  source: "", // the id of the example that's open, or DRAFT, EDITED or SHARED
  running: false,
  typed: { inputs: [], ended: false, seed: 0 }, // answers given to input() in this run
  pythonReady: false,
  last: -1, // the step drawn last
  notice: "", // stays beside the title until the code changes
};

// --- Pieces ---------------------------------------------------------------------

const assistant = new Assistant({
  workerUrl: document.body.dataset.completer,
  sourceUrl: document.body.dataset.complete,
  pyodideUrl: document.body.dataset.pyodide,
});
const editor = new Editor($("editor"), {
  exit: $("editor-help"),
  assistant,
  onChange: edited,
  onRun: () => run({ play: true }),
  onWait: (is) => setNote({ loading: "Loading suggestions…", failed: "Suggestions couldn't load" }[is] ?? ""),
});
const canvas = new Canvas($("canvas"));
const stack = new Stack($("stack"));
const timeline = new Timeline($("scale"));
const cost = new CostPanel($("cost"), { onLine: (line) => editor.showLine(line) });
const player = new Player({ onStep: drawStep, onState: updateControls });
const runner = new Runner({
  workerUrl: document.body.dataset.worker,
  sources: {
    tracer: document.body.dataset.tracer,
    growth: document.body.dataset.growth,
    complexity: document.body.dataset.complexity,
  },
  pyodideUrl: document.body.dataset.pyodide,
  onStage: showStage,
});

// --- Drawing a step ---------------------------------------------------------------

function describe(step, isLast = false) {
  const func = step.stack.at(-1).func;
  if (isLast && state.trace.needs) return `Waiting for input on line ${step.line}`;
  if (step.event === "exception") return step.error;
  if (step.event === "return") return func === "<module>" ? "Finished" : `${func} returns ${show(step.value, step.heap)}`;
  if (step.event === "await") return `${func} is waiting`;
  if (step.event === "yield") return `${func} yields ${show(step.value, step.heap)}`;
  return `About to run line ${step.line}`;
}

function drawStep(index, animate) {
  const { trace } = state;
  const now = trace.steps[index];
  const forward = index === state.last + 1;
  state.last = index;

  const step = beginStep(animate);
  canvas.draw(trace, index, step);
  stack.draw(trace, index, step, forward);
  editor.setLine(now.line, animate);
  const atCrash = trace.error?.kind === "exception" && index === trace.steps.length - 1;
  editor.setProblem(atCrash ? trace.error : null);
  showOutput(trace.stdout.slice(0, now.out));
  $("now").textContent = atCrash ? trace.error.title : describe(now, index === trace.steps.length - 1);
  timeline.setIndex(index);
}

function showOutput(text) {
  const output = $("output");
  output.classList.toggle("is-empty", !text);
  output.textContent = text || "Nothing printed yet";
}

function updateControls() {
  const { count, index, playing } = player;
  const none = !count;
  $("first").disabled = $("back").disabled = none || index === 0;
  $("last").disabled = $("forward").disabled = none || player.atEnd;
  $("play").disabled = $("scrub").disabled = none;
  $("play").setAttribute("aria-label", playing ? "Pause" : "Play");
  $("play").title = playing ? "Pause (Space)" : "Play (Space)";
  $("play-icon").setAttribute("href", playing ? "#i-pause" : "#i-play");
  $("scrub").max = Math.max(0, count - 1);
  $("scrub").value = index;
  $("scrub").setAttribute("aria-valuetext", none ? "No steps yet" : `Step ${index + 1} of ${count}. ${describe(state.trace.steps[index])}`);
  $("counter").textContent = `${none ? 0 : index + 1} / ${count}`;
}

// --- Running ------------------------------------------------------------------------

/**
 * Trace the code in the editor, then play it, or park it where `example` opens.
 * `resume` runs it again with one more line of input, from the step on screen.
 */
async function run({ play = false, example = null, resume = false } = {}) {
  if (state.running || !state.pythonReady) return;
  state.running = true;
  player.pause();
  $("run").disabled = true;
  $("run").textContent = "Running…";
  setNote("");
  if (!resume) state.typed = { inputs: [], ended: false, seed: Math.floor(Math.random() * 2 ** 31) };
  const place = player.index;

  const code = editor.code;
  const result = await runner.run(code, { ...state.typed, onPackages: (message) => setNote(message) });
  setNote("");

  state.running = false;
  $("run").textContent = "Run";
  $("run").disabled = !state.pythonReady;
  if (editor.code !== code) { // it was changed or replaced while running
    setNote("The code changed while it ran. Run it again.");
    return;
  }

  finishStep();
  canvas.clear();
  stack.clear();
  editor.clear();
  editor.stale = false;
  state.last = -1;
  state.trace = buildTrace(result);
  const known = EXAMPLES.find((e) => e.id === state.source);
  if (known) cost.showKnown(known);
  else cost.showGuess(result.cost);
  const { steps, error } = state.trace;
  timeline.load(state.trace);

  const crashed = error?.kind === "exception";
  let start = 0;
  if (crashed) start = steps.length - 1;
  else if (resume) start = place;
  else if (example) start = openingStep(example, steps);
  player.load(steps.length, start);

  if (!steps.length) {
    $("now").textContent = "";
    showOutput(result.stdout);
    canvas.clear(error?.kind === "syntax" ? "Fix the error in the code, then run it again." : "");
    editor.setProblem(error);
    if (error?.line) editor.setLine(error.line, false);
  }
  showProblem(error);
  showVerdict();
  showAsk(play);
  if (play && !crashed && steps.length > 1 && !prefersStill()) player.play();
}

function edited({ replacedAll }) {
  // What an example should print says nothing about a different program.
  if (replacedAll) {
    $("expected").value = "";
    showVerdict();
  }
  if (state.trace) {
    player.pause();
    editor.stale = true;
    editor.setProblem(null);
    $("ask").hidden = true;
    setNote("Changed since the last run");
  }
  cost.stale = true;
  state.notice = "";
  if (![DRAFT, EDITED].includes(state.source)) {
    // Changing a ready-made program mustn't overwrite the visitor's own code.
    store.set("edited-title", EXAMPLES.find((e) => e.id === state.source)?.title ?? (state.sharedTitle || "Shared code"));
    state.source = replacedAll && !store.get(DRAFT) ? DRAFT : EDITED;
    store.set("last", state.source);
  }
  save();
  listExamples();
}

function save() {
  store.set(state.source, editor.code);
  store.set(`${state.source}-expected`, $("expected").value);
}

function setNote(text) { $("code-note").textContent = text || state.notice; }

// --- Output, errors and the check -------------------------------------------------------

function showProblem(error) {
  $("problem").hidden = !error;
  if (!error) return;
  $("problem-title").textContent = error.title;
  $("problem-text").textContent = error.explain;
  const button = $("problem-go");
  button.hidden = !error.line;
  button.textContent = `Go to line ${error.line}`;
}

/** Ask for the line the program is waiting for, and say if steps were left out. */
function showAsk(focus) {
  const { needs = null, skipped = 0, error = null, steps = [] } = state.trace ?? {};
  const wasTyping = $("ask").contains(document.activeElement);
  $("ask").hidden = !needs;
  if (wasTyping && !needs) $("play").focus({ preventScroll: true });
  $("skipped").hidden = !skipped || Boolean(error && error.kind === "limit");
  $("skipped").textContent = `The first ${(steps.length - 1).toLocaleString()} steps are shown, then the last one. The ${skipped.toLocaleString()} between them ran but weren't recorded.`;
  if (!needs) return;
  $("ask-label").textContent = needs.prompt.trim() || "Your program is asking for input";
  $("ask-end").hidden = !needs.stream;
  $("ask-text").value = "";
  if (focus) $("ask-text").focus({ preventScroll: true });
}

function answer(more) {
  if (state.running || !state.trace?.needs) return;
  state.typed = { ...state.typed, ...more };
  run({ play: true, resume: true });
}

function showVerdict() {
  const verdict = $("verdict");
  verdict.className = "verdict";
  verdict.replaceChildren();
  if (!state.trace || state.trace.needs) return;
  const result = checkOutput($("expected").value, state.trace.stdout);
  if (!result) return;
  verdict.classList.toggle("is-ok", result.ok);
  const text = document.createElement("span");
  text.textContent = describeCheck(result);
  verdict.append(icon(result.ok ? "check" : "x"), text);
}

// --- Choosing code ------------------------------------------------------------------------

function listExamples() {
  const select = $("example");
  const custom = Object.assign(document.createElement("optgroup"), { label: "Custom code" });
  custom.append(new Option("Your code", DRAFT));
  if (state.source === EDITED || store.get(EDITED)) custom.append(new Option(`${store.get("edited-title") ?? "Example"} (edited)`, EDITED));
  if (!["", DRAFT, EDITED].includes(state.source) && !EXAMPLES.some((e) => e.id === state.source)) {
    custom.append(new Option(state.sharedTitle || "Shared code", state.source));
  }
  const options = [custom];
  for (const { id, group, title } of EXAMPLES) {
    if (options.at(-1)?.label !== group) options.push(Object.assign(document.createElement("optgroup"), { label: group }));
    options.at(-1).append(new Option(title, id));
  }
  select.replaceChildren(...options);
  select.value = state.source;
}

function open({ source, code, expected }) {
  player.load(0);
  finishStep();
  state.trace = null;
  state.source = source;
  if (source === DRAFT || source === EDITED || EXAMPLES.some((e) => e.id === source)) store.set("last", source);
  editor.code = code;
  editor.stale = false;
  $("expected").value = expected;
  $("now").textContent = "";
  $("scale").replaceChildren();
  canvas.clear();
  stack.clear();
  showOutput("");
  showProblem(null);
  showVerdict();
  showAsk(false);
  cost.hide();
  setNote("");
  listExamples();
}

function openExample(id) {
  const example = EXAMPLES.find((e) => e.id === id);
  open({ source: id, code: example.code, expected: example.expected });
  cost.showKnown(example);
  run({ example });
}

const isBlank = (code) => code.split("\n").every((line) => !line.trim() || line.trim().startsWith("#"));

/** Open the visitor's own code, or an example they've changed. */
function openSaved(source, { focus = false } = {}) {
  const code = store.get(source) || STARTER;
  open({ source, code, expected: store.get(`${source}-expected`) ?? "" });
  if (isBlank(code)) {
    canvas.clear("This is the place for your own code. Write or paste it on the left, then press Run to watch it. The app also guesses its time and space.");
    if (focus) editor.focusEnd();
  } else run();
}

async function openShared() {
  try {
    const snippet = await loadShared();
    state.sharedTitle = snippet.title;
    document.title = `${snippet.title || "Shared code"} - Code Visualiser`;
    // Someone else wrote this, so it waits for the visitor to press Run.
    open({ source: SHARED, code: snippet.code, expected: snippet.expected });
    canvas.clear("This code was shared with you. Press Run to watch it.");
  } catch (error) {
    openExample("binary-search");
    state.notice = error.status === 404 ? "That link doesn't match any saved code" : error.message;
    setNote("");
  }
}

// --- Starting Python --------------------------------------------------------------------------

const STAGES = ["download", "start", "tracer"];

function showStage(stage) {
  state.pythonReady = stage === "ready";
  $("run").disabled = !state.pythonReady || state.running;
  $("loading").hidden = state.pythonReady;
  $("retry").hidden = stage !== "failed";
  $("stages").hidden = stage === "failed";
  $("loading-title").textContent =
    stage === "failed" ? "Python couldn't start. Check your connection, then try again." : "Starting Python…";
  const at = STAGES.indexOf(stage);
  for (const item of $("stages").children) {
    const n = STAGES.indexOf(item.dataset.stage);
    item.classList.toggle("is-done", n < at);
    item.classList.toggle("is-now", n === at);
  }
  // Suggestions need a second copy of Python, so on phones wait until they're wanted.
  if (state.pythonReady && innerWidth > 860) setTimeout(() => assistant.start(), 1500);
  if (state.pythonReady && !state.trace && state.source && !state.running) {
    const example = EXAMPLES.find((e) => e.id === state.source);
    if (example) run({ example });
    else if ([DRAFT, EDITED].includes(state.source) && !isBlank(editor.code)) run();
  }
}

// --- Sharing ------------------------------------------------------------------------------------

function openShareDialog() {
  $("share-before").hidden = false;
  $("share-after").hidden = true;
  $("share-create").textContent = "Create link";
  $("share-status").textContent = "";
  $("share-dialog").showModal();
}

async function shareAction() {
  const link = $("share-link");
  const status = $("share-status");
  if (!$("share-after").hidden) {
    try {
      await navigator.clipboard.writeText(link.value);
      status.textContent = "Link copied";
    } catch {
      link.select();
      status.textContent = "Press Ctrl+C to copy the link";
    }
    return;
  }
  $("share-create").disabled = true;
  status.textContent = "Creating link…";
  try {
    link.value = await shareLink({
      title: $("snippet-title").value.trim(),
      code: editor.code,
      expected: $("expected").value,
    });
    $("share-before").hidden = true;
    $("share-after").hidden = false;
    $("share-create").textContent = "Copy link";
    status.textContent = link.value.length > 2000 ? "This is a long link. Some chat apps cut long links short." : "";
    link.select();
  } catch (error) {
    status.textContent = error.message;
  }
  $("share-create").disabled = false;
}

// --- Events ----------------------------------------------------------------------------------------

$("run").addEventListener("click", () => run({ play: true }));
$("first").addEventListener("click", () => player.seek(0));
$("back").addEventListener("click", () => player.seek(player.index - 1));
$("play").addEventListener("click", () => player.toggle());
$("forward").addEventListener("click", () => player.seek(player.index + 1));
$("last").addEventListener("click", () => player.seek(player.count - 1));
$("scrub").addEventListener("input", (event) => player.seek(Number(event.target.value)));
$("speed").addEventListener("change", (event) => {
  const speed = Number(event.target.value);
  setSpeed(speed);
  player.setSpeed(speed);
});

$("example").addEventListener("change", (event) => {
  const id = event.target.value;
  history.replaceState(null, "", location.pathname); // this isn't the shared code any more
  state.notice = "";
  if (id === DRAFT || id === EDITED) openSaved(id, { focus: true });
  else if (EXAMPLES.some((e) => e.id === id)) openExample(id);
});

$("expected").addEventListener("input", () => {
  if ([DRAFT, EDITED].includes(state.source)) save();
  showVerdict();
});
$("ask").addEventListener("submit", (event) => {
  event.preventDefault();
  answer({ inputs: [...state.typed.inputs, $("ask-text").value] });
});
$("ask-end").addEventListener("click", () => answer({ ended: true }));
$("problem-go").addEventListener("click", () => {
  const { trace } = state;
  if (!trace) return;
  if (trace.steps.length) player.seek(trace.steps.length - 1);
  editor.keepInView(trace.error.line - 1);
});

$("retry").addEventListener("click", () => { showStage("download"); runner.start(); });

$("share").addEventListener("click", openShareDialog);
$("share-create").addEventListener("click", shareAction);
$("snippet-title").addEventListener("keydown", (event) => {
  if (event.key === "Enter") { event.preventDefault(); shareAction(); }
});

function labelTheme() {
  const dark = document.documentElement.dataset.theme === "dark";
  $("theme").setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
}
$("theme").addEventListener("click", () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  store.set("theme", root.dataset.theme);
  labelTheme();
});
labelTheme();

$("colours").value = document.documentElement.dataset.code;
$("colours").addEventListener("change", (event) => {
  document.documentElement.dataset.code = event.target.value;
  store.set("colours", event.target.value);
});

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || $("share-dialog").open) return;
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    run({ play: true });
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const { target } = event;
  // Typing comes first, and controls keep their own keys.
  if (target.closest?.("textarea, select, input:not([type=range]), .CodeMirror")) return;
  if (event.key === " " && target.closest?.("button")) return;
  const keys = {
    " ": () => player.toggle(),
    ArrowLeft: () => player.seek(player.index - 1),
    ArrowRight: () => player.seek(player.index + 1),
    Home: () => player.seek(0),
    End: () => player.seek(player.count - 1),
  };
  if (!keys[event.key]) return;
  event.preventDefault();
  keys[event.key]();
});

// Lay the figures out again when the canvas changes width.
let width = 0;
new ResizeObserver(() => {
  if (!state.trace?.steps.length || Math.abs(canvas.width - width) < 1) return;
  width = canvas.width;
  drawStep(player.index, false);
}).observe($("canvas"));

// --- Start -----------------------------------------------------------------------------------------

updateControls();
showOutput("");
// Opening a shared link in a tab that's already here only changes the part after #.
addEventListener("hashchange", () => { if (hasShared()) location.reload(); });
if (hasShared()) openShared();
else {
  const last = store.get("last") ?? (store.get(DRAFT) ? DRAFT : "");
  if ([DRAFT, EDITED].includes(last) && store.get(last)) openSaved(last);
  else openExample((EXAMPLES.find((e) => e.id === last) ?? EXAMPLES.find((e) => e.id === "binary-search")).id);
}
showStage("download");
runner.start();
