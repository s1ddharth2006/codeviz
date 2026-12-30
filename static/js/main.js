// Wires the page together and holds its state.

import { hasShared, loadShared, shareLink } from "./api.js";
import { Assistant } from "./assistant.js";
import { functionName } from "./blocks.js";
import { checkOutput, describeCheck, stepThatPrinted } from "./check.js";
import { Captions } from "./captions.js";
import { CostPanel, pretty } from "./cost.js";
import { Editor, icon } from "./editor.js";
import { EXAMPLES, openingStep } from "./examples.js";
import { Growth } from "./growthview.js";
import { beginStep, finishStep, prefersStill, setSpeed } from "./motion.js";
import { Player } from "./player.js";
import { Predict } from "./predictview.js";
import { Race } from "./raceview.js";
import { Canvas } from "./render/canvas.js";
import { el } from "./render/dom.js";
import { Stack } from "./render/stack.js";
import { Runner } from "./runner.js";
import { Strip } from "./strip.js";
import { Layouts } from "./layouts.js";
import { Library } from "./library.js";
import { ThemeMenu } from "./thememenu.js";
import { buildTrace } from "./trace.js";
import { show } from "./value.js";

if ("broken" in document.documentElement.dataset) throw new Error("Part of the page is missing"); // theme.js has said so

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
  captions: null, // what each line does, in words
  source: "", // the id of the example that's open, or DRAFT, EDITED or SHARED
  running: false,
  next: null, // what to run once this is over
  typed: { inputs: [], ended: false, seed: 0 }, // answers given to input() in this run
  pythonReady: false,
  begun: false, // whether it has been ready before
  last: -1, // the step drawn last
  notice: "", // stays on the code until it changes
  view: "watch", // or "growth" or "race"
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
  onLine: nextVisit,
  onWait: (is) => setNote({ loading: "Loading suggestions…", failed: "Suggestions couldn't load" }[is] ?? ""),
});
const canvas = new Canvas($("canvas"));
const stack = new Stack($("stack"));
const strip = new Strip($("scale"), $("needle"));
const cost = new CostPanel($("cost"), { onLine: (line) => editor.showLine(line) });
const player = new Player({ onStep: drawStep, onState: updateControls });
const runner = new Runner({
  workerUrl: document.body.dataset.worker,
  sources: {
    tracer: document.body.dataset.tracer,
    explain: document.body.dataset.explain,
    mistakes: document.body.dataset.mistakes,
    growth: document.body.dataset.growth,
    complexity: document.body.dataset.complexity,
    grow: document.body.dataset.grow,
  },
  pyodideUrl: document.body.dataset.pyodide,
  onStage: showStage,
});
const growth = new Growth($("growth"), runner);
const race = new Race($("race"), {
  trace: (code) => runner.run(code),
  mine: () => (state.source === DRAFT ? editor.code : store.get(DRAFT)),
});

const predict = new Predict($, {
  code: () => editor.code,
  trace: () => state.trace,
  captions: () => state.captions,
  typed: newTyped,
  run: (code, typed) => runner.run(code, typed),
  mix: (code, answer, typed) => runner.mistake(code, answer, typed),
  show(result, code, typed) {
    state.typed = typed;
    setNote("");
    present(result, code);
    park(0);
  },
  seek: (step) => player.seek(step),
  play: () => player.play(),
  pause: () => player.pause(),
  /** Play faster than it's set to for a while. Null goes back. */
  pace(speed) {
    const set = Number(document.querySelector("#speed :checked").value);
    setSpeed(speed ?? set);
    player.setSpeed(speed ?? set);
  },
  /** Keep what's happening in the picture clear of the card with the result. */
  cover() {
    const card = $("result");
    const floats = card.offsetHeight > 0 && getComputedStyle(card).position === "absolute";
    canvas.covered = floats ? Math.max(0, $("canvas").getBoundingClientRect().bottom - card.getBoundingClientRect().top) : 0;
    if (floats) canvas.follow({ animate: !prefersStill() });
  },
  watch: () => run({ play: true }),
  /** A program that was only opened to be predicted hasn't been run to look at. */
  settle() { if (!state.trace) run({ example: EXAMPLES.find((e) => e.id === state.source) ?? null }); },
  next() {
    const at = EXAMPLES.findIndex((e) => e.id === state.source);
    openExample(EXAMPLES[(at + 1) % EXAMPLES.length].id, { ask: true });
  },
});

// --- Drawing a step ---------------------------------------------------------------

/** What to say about a step, with `line` for its number unless the words have it already. */
function describe(index) {
  const { steps, needs, error } = state.trace;
  const step = steps[index];
  const isLast = index === steps.length - 1;
  const func = step.stack.at(-1).func;
  const line = `Line ${step.line}`;
  if (isLast && needs) return { text: `Waiting for input on line ${step.line}` };
  if (isLast && error?.kind === "exception") return { text: error.title, line };
  if (isLast && !error && step.error?.startsWith("SystemExit")) return { text: "Finished early, because the program asked to stop", line };
  if (step.event === "exception") return { text: step.error, line };
  if (step.event === "return" && func === "<module>") return { text: "Finished" };
  if (step.event === "return") return { text: `${func} returns ${show(step.value, step.heap)}`, line };
  if (step.event === "await") return { text: `${func} is waiting`, line };
  if (step.event === "yield") return { text: `${func} yields ${show(step.value, step.heap)}`, line };
  const caption = state.captions.at(index);
  return caption ? { text: caption, line } : { text: `About to run line ${step.line}` };
}

function showCaption({ text = "", line = "" } = {}) {
  $("now-text").textContent = text;
  $("now-line").textContent = line;
}

let speaking;
/** Read the caption out to a screen reader once it stays put, so never while it plays. */
function speak() {
  clearTimeout(speaking);
  if (player.playing || !player.count) return;
  speaking = setTimeout(() => {
    // While the slider has the focus, it says this itself.
    if (player.count && document.activeElement !== $("scrub")) $("spoken").textContent = describe(player.index).text;
  }, 500);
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
  showOutput(trace.stdout.slice(0, now.out), step.animate);
  showCaption(describe(index));
  strip.setIndex(index, step);
  $("depth").textContent = now.stack.length + (now.hidden ?? 0);
  const last = index === trace.steps.length - 1;
  $("now").dataset.state = atCrash ? "bad" : last && !trace.needs && !trace.error ? "done" : "going";
  light(index / Math.max(1, trace.steps.length - 1), trace.slots.get(now.stack.at(-1).func) ?? "main");
  predict.draw(index);
}

/** The light behind the panels follows the run, in the colour of the function it's in. */
function light(at, slot) {
  $("ambient").style.setProperty("--at", at);
  for (const lamp of $("ambient").children) lamp.classList.toggle("is-on", lamp.classList.contains(`slot-${slot}`));
}

/** With `animate`, whatever was printed since the last step lights up. */
function showOutput(text, animate = false) {
  const output = $("output");
  const before = output.classList.contains("is-empty") ? "" : output.textContent;
  if (text && text === before) return;
  output.classList.toggle("is-empty", !text);
  if (animate && text.length > before.length && text.startsWith(before)) {
    output.replaceChildren(before, el("span", "printed", text.slice(before.length)));
  } else output.textContent = text || "Nothing printed yet";
  showNewest();
}

function showNewest() { $("output").parentNode.scrollTop = $("output").parentNode.scrollHeight; }

function updateControls() {
  const { count, index, playing } = player;
  const none = !count;
  $("first").disabled = $("back").disabled = none || index === 0;
  $("last").disabled = $("forward").disabled = none || player.atEnd;
  $("play").disabled = $("scrub").disabled = none;
  $("play").setAttribute("aria-label", playing ? "Pause" : "Play");
  $("play").title = playing ? "Pause (Space)" : "Play (Space)";
  const sign = playing ? "#i-pause" : "#i-play";
  if ($("play-icon").getAttribute("href") !== sign) {
    $("play-icon").setAttribute("href", sign);
    if (!prefersStill()) $("play-icon").parentNode.animate({ transform: ["scale(0.5)", "none"], opacity: [0.2, 1] }, { duration: 180, easing: "ease-out" });
  }
  $("scrub").max = Math.max(0, count - 1);
  $("scrub").value = index;
  // The same words all the while it plays, or a screen reader would read every step.
  const said = none ? "No steps yet" : playing ? "Playing" : `Step ${index + 1} of ${count}. ${describe(index).text}`;
  if ($("scrub").getAttribute("aria-valuetext") !== said) $("scrub").setAttribute("aria-valuetext", said);
  speak();
  $("counter").textContent = `${none ? 0 : index + 1} / ${count}`;
}

// --- Running ------------------------------------------------------------------------

/** No answers to input() yet, and new random numbers. */
function newTyped() { return { inputs: [], ended: false, seed: Math.floor(Math.random() * 2 ** 31) }; }

/**
 * Trace the code in the editor, then play it, or park it where `example` opens.
 * `resume` runs it again with one more line of input, from the step on screen.
 */
async function run({ play = false, example = null, resume = false } = {}) {
  if (!state.pythonReady) return;
  if (state.running) { state.next = { play, example, resume }; return; } // another program may have been opened meanwhile
  if (state.view === "growth" && play) { growth.start(editor.code); return; }
  state.running = true;
  state.next = null;
  predict.leave();
  player.pause();
  $("run").disabled = $("predict").disabled = true;
  $("run").textContent = "Running…";
  setNote("");
  if (!resume) state.typed = newTyped();
  const place = player.index;

  const code = editor.code;
  const result = await runner.run(code, { ...state.typed, onPackages: (message) => setNote(message) });
  setNote("");

  state.running = false;
  $("run").textContent = state.view === "growth" ? "Measure" : "Run";
  $("run").disabled = $("predict").disabled = !state.pythonReady;
  if (editor.code !== code) { // it was changed or replaced while running
    if (state.next) return run(state.next);
    setNote("The code changed while it ran. Run it again.");
    return;
  }

  if (predict.asking) return; // it was opened meanwhile, and this would give it away
  present(result, code);
  const { steps, error } = state.trace;
  const crashed = error?.kind === "exception";
  let start = 0;
  if (crashed) start = steps.length - 1;
  else if (resume) start = place;
  else if (example) start = openingStep(example, steps);
  park(start);
  showAsk(play);
  if (play && !crashed && steps.length > 1 && !prefersStill()) player.play();
}

/** Take in a finished run of `code`. */
function present(result, code) {
  finishStep();
  canvas.clear();
  stack.clear();
  editor.clear();
  editor.stale = false;
  editor.hasRun = true;
  state.last = -1;
  state.trace = buildTrace(result);
  state.captions = new Captions(state.trace, code, EXAMPLES);
  const known = EXAMPLES.find((e) => e.id === state.source);
  if (known) cost.showKnown(known);
  else cost.showGuess(result.cost);
  strip.load(state.trace);
}

/** Show it from step `start`, with its errors and whether its output is what was expected. */
function park(start) {
  const { steps, error, stdout } = state.trace;
  player.load(steps.length, start);
  if (!steps.length) {
    showCaption();
    showOutput(stdout);
    canvas.clear(error?.kind === "syntax" ? "Fix the error in the code, then run it again." : "");
    editor.setProblem(error);
    if (error?.line) editor.setLine(error.line, false);
  }
  showProblem(error);
  showVerdict();
  if (!state.trace.needs) showAsk(false);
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
    editor.hasRun = false;
    editor.setProblem(null);
    $("ask").hidden = true;
    setNote("Changed since the last run");
  }
  predict.changed();
  cost.stale = true;
  state.notice = "";
  if (![DRAFT, EDITED].includes(state.source)) {
    // Changing a ready-made program mustn't overwrite the visitor's own code.
    store.set("edited-title", EXAMPLES.find((e) => e.id === state.source)?.title ?? (state.sharedTitle || "Shared code"));
    state.source = replacedAll && !store.get(DRAFT) ? DRAFT : EDITED;
    store.set("last", state.source);
  }
  save();
  showName();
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
  showNewest();
}

/** Ask for the line the program is waiting for, and say if steps were left out. */
function showAsk(focus) {
  const { needs = null, skipped = 0, error = null, steps = [] } = state.trace ?? {};
  const wasTyping = $("ask").contains(document.activeElement);
  $("ask").hidden = !needs;
  if (wasTyping && !needs) $("play").focus({ preventScroll: true });
  $("skipped").hidden = !skipped || Boolean(error && error.kind === "limit");
  $("skipped").textContent = `The first ${(steps.length - 1).toLocaleString()} steps are shown, then the last one. The ${skipped.toLocaleString()} between them ran but weren't recorded.`;
  if (error) showNewest();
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
  $("wrong-go").hidden = true;
  if (!state.trace || state.trace.needs) return;
  const result = checkOutput($("expected").value, state.trace.stdout);
  if (!result) return;
  verdict.classList.toggle("is-ok", result.ok);
  const text = document.createElement("span");
  text.textContent = describeCheck(result);
  verdict.append(icon(result.ok ? "check" : "x"), text);
  state.wrongStep = result.ok ? -1 : stepThatPrinted(state.trace.steps, result.at);
  $("wrong-go").hidden = state.wrongStep === -1;
}

// --- Jumping about ------------------------------------------------------------------------

let passing;
/** A note that goes away by itself. */
function mention(text) {
  clearTimeout(passing);
  setNote(text);
  passing = setTimeout(() => setNote(""), 2600);
}

/** Go to the next time a line runs, and round to the first again. */
function nextVisit(line) {
  if (state.view !== "watch" || !state.trace?.steps.length || cost.stale) return;
  const visits = state.trace.steps.flatMap((s, i) => (s.event === "line" && s.line === line ? [i] : []));
  if (!visits.length) { mention(`Line ${line} never ran`); return; }
  const next = visits.find((i) => i > player.index) ?? visits[0];
  player.seek(next);
  mention(visits.length === 1 ? `Line ${line} ran once` : `Line ${line}: time ${visits.indexOf(next) + 1} of ${visits.length}`);
}

/** Say what's under the pointer on the run strip. */
function peek(event) {
  const { trace } = state;
  const tip = $("peek");
  tip.hidden = !event || !trace?.steps.length || event.pointerType === "touch";
  if (tip.hidden) return;
  const box = $("scrub").getBoundingClientRect();
  const last = trace.steps.length - 1;
  const at = Math.round(Math.min(1, Math.max(0, (event.clientX - box.left - 8) / (box.width - 16))) * last);
  const step = trace.steps[at];
  tip.textContent = `Step ${at + 1}: ${functionName(step.stack.at(-1).func)}, line ${step.line}`;
  tip.style.transform = `translateX(${Math.min(box.width - tip.offsetWidth - 8, Math.max(8, event.clientX - box.left - tip.offsetWidth / 2))}px)`;
}

// --- The three views ------------------------------------------------------------------------

const VIEWS = ["watch", "growth", "race"];

function setView(view) {
  if (view === state.view) return;
  if (state.view === "race") race.close();
  predict.leave();
  player.pause();
  state.view = view;
  $("work").dataset.view = view;
  const from = document.querySelector(".view[aria-current]").getBoundingClientRect();
  for (const button of document.querySelectorAll(".view")) {
    if (button.dataset.view === view) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
  if (!prefersStill()) {
    const pill = document.querySelector(".view[aria-current]");
    const to = pill.getBoundingClientRect();
    const start = `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})`;
    pill.animate({ transform: [start, "none"], opacity: [1, 1] }, { duration: 340, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)", pseudoElement: "::before" });
  }
  $("run").textContent = view === "growth" ? "Measure" : "Run";
  history.replaceState(null, "", `${location.pathname}${location.search}${view === "watch" ? "" : `#${view}`}`);
  if (!state.pythonReady) {
    growth.say("Starting Python…", "");
    $("race-result").textContent = "Starting Python…";
    return;
  }
  if (view === "race") race.open();
  if (view === "growth") growth.open(editor.code);
}

// --- Choosing code ------------------------------------------------------------------------

/** What's open, by name. */
function nameOf(source) {
  if (source === DRAFT) return "Your code";
  if (source === EDITED) return `${store.get("edited-title") ?? "Example"} (edited)`;
  return EXAMPLES.find((e) => e.id === source)?.title ?? (state.sharedTitle || "Shared code");
}

function showName() {
  $("program-name").textContent = nameOf(state.source);
  // What it says about the original may not be true of a changed copy.
  if (state.source === DRAFT || state.source === EDITED) $("about").hidden = true;
}

/** Everything the panel of algorithms can open, the visitor's own code first. */
function choices() {
  const mine = { group: "Custom code", cost: "" };
  const own = [{ ...mine, id: DRAFT, title: nameOf(DRAFT), about: "Write or paste any Python. It's kept in this browser." }];
  if (store.get(EDITED)) own.push({ ...mine, id: EDITED, title: nameOf(EDITED), about: "A program you've changed. The original is still there too." });
  if (state.source === SHARED) own.push({ ...mine, id: SHARED, title: nameOf(SHARED), about: "From the link you opened." });
  return [...own, ...EXAMPLES.map(({ id, title, group, about, time }) => ({ id, title, group, about, cost: pretty(time.match(/O\((?:[^()]|\([^()]*\))*\)/)[0]) }))];
}

function open({ source, code, expected, about = "" }) {
  $("about").textContent = about;
  $("about").hidden = !about;
  predict.leave();
  player.load(0);
  finishStep();
  state.trace = null;
  state.source = source;
  if (source === DRAFT || source === EDITED || EXAMPLES.some((e) => e.id === source)) store.set("last", source);
  editor.code = code;
  editor.stale = editor.hasRun = false;
  $("expected").value = expected;
  showCaption();
  $("depth").textContent = $("spoken").textContent = "";
  strip.clear();
  canvas.clear();
  stack.clear();
  showOutput("");
  showProblem(null);
  showVerdict();
  showAsk(false);
  cost.hide();
  setNote("");
  showName();
}

/** Open a ready-made program. With `ask`, it's there to be predicted, so nothing of its run is shown. */
function openExample(id, { ask = false } = {}) {
  const example = EXAMPLES.find((e) => e.id === id);
  open({ source: id, code: example.code, expected: example.expected, about: example.about });
  cost.showKnown(example);
  if (ask) { predict.start(); return; }
  run({ example }).then(() => state.view === "growth" && growth.open(editor.code));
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
  $("run").disabled = $("predict").disabled = !state.pythonReady || state.running;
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
  // Once only: Python also starts again after a program hangs, perhaps one of these.
  if (state.pythonReady && !state.begun) {
    state.begun = true;
    if (state.view === "race") race.open();
    if (state.view === "growth") growth.open(editor.code);
  }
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
  // After a click, Space and the arrows should go back to moving the run.
  if (!event.target.matches(":focus-visible")) $("play").focus({ preventScroll: true });
});

const library = new Library({
  button: $("algorithms"),
  dialog: $("library"),
  entries: choices,
  current: () => state.source,
  onPick(id) {
    if (id === SHARED) return; // it's open already
    history.replaceState(null, "", location.pathname); // this isn't the shared code any more
    state.notice = "";
    if (state.view === "race") setView("watch");
    if (id === DRAFT || id === EDITED) openSaved(id, { focus: true });
    else openExample(id);
  },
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

for (const button of document.querySelectorAll(".view")) button.addEventListener("click", () => setView(button.dataset.view));
$("wrong-go").addEventListener("click", () => player.seek(state.wrongStep));
$("scrub").addEventListener("pointermove", peek);
$("scrub").addEventListener("pointerleave", () => peek(null));

$("retry").addEventListener("click", () => { showStage("download"); runner.start(); });

$("share").addEventListener("click", openShareDialog);
$("share-create").addEventListener("click", shareAction);
$("snippet-title").addEventListener("keydown", (event) => {
  if (event.key === "Enter") { event.preventDefault(); shareAction(); }
});

new ThemeMenu($("theme"), $("themes"), { onPick: (id) => store.set("theme", id) });
new Layouts({
  button: $("layout"),
  panel: $("layouts"),
  work: $("work"),
  splits: { code: $("split-code"), stage: $("split-stage"), calls: $("split-calls") },
  store,
});

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || $("share-dialog").open || $("library").open) return;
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
  if (event.key === "/") { event.preventDefault(); library.open(); return; }
  if (state.view === "race") {
    if (event.key === " ") { event.preventDefault(); race.toggle(); }
    return;
  }
  if (event.key === "Escape" && predict.stage) { event.preventDefault(); predict.quit(); return; }
  if (state.view !== "watch" || predict.asking) return;
  const keys = {
    n: () => nextVisit(state.trace?.steps[player.index]?.line),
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
  if (VIEWS.includes(location.hash.slice(1))) setView(location.hash.slice(1));
  const last = store.get("last") ?? (store.get(DRAFT) ? DRAFT : "");
  if ([DRAFT, EDITED].includes(last) && store.get(last)) openSaved(last);
  else openExample((EXAMPLES.find((e) => e.id === last) ?? EXAMPLES.find((e) => e.id === "binary-search")).id);
}
showStage("download");
runner.start();
