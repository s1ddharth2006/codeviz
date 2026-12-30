// The Predict screen: say what a program prints, then watch it run beside the answer.
// It stops at the first thing that came out different, and says why. predict.js does
// the marking, and nothing about the result is shown before there's an answer.

import { EASE, prefersStill } from "./motion.js";
import { because, facts, headline, mark, nearly, origin, parting, rowsAt, shuffled, stepAt } from "./predict.js";
import { el } from "./render/dom.js";

const PATIENCE = 9_000; // the longest anybody waits to be told, in milliseconds
const STEP_TIME = 850; // the player's, at 1x
const FASTEST = 40;
const CHANCE = /\b(random|secrets|uuid|time|datetime|date|id|hash)\b/; // could print something new every time

export class Predict {
  /**
   * `app` is what this needs from the page: code(), trace(), captions(), run(code, typed),
   * mix(code, answer, typed), show(result, code, typed), seek(step), play(), pause(),
   * pace(speed), cover(), watch(), settle() and next().
   */
  constructor(find, app) {
    Object.assign(this, { $: find, app, stage: null, turn: 0 });
    const $ = find;
    $("predict").addEventListener("click", () => this.start());
    $("predict-form").addEventListener("submit", (event) => { event.preventDefault(); this.check(); });
    $("predict-form").addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); event.stopPropagation(); this.check(); }
    });
    $("predict-ask").addEventListener("submit", (event) => { event.preventDefault(); this.told({ inputs: [...this.typed.inputs, $("predict-input").value] }); });
    $("predict-ask-end").addEventListener("click", () => this.told({ ended: true }));
    $("predict-watch").addEventListener("click", () => { this.leave(); app.watch(); });
    $("result-close").addEventListener("click", () => this.quit());
    $("result-skip").addEventListener("click", () => app.seek(this.marked.stop));
    $("result-why").addEventListener("click", () => this.look());
    $("result-again").addEventListener("click", () => this.start({ again: true }));
    $("result-next").addEventListener("click", () => app.next());
  }

  /** Whether the question is on screen, with everything that gives it away hidden. */
  get asking() { return this.stage === "ask"; }

  go(stage) {
    this.stage = stage;
    const { dataset } = this.$("work");
    if (stage) dataset.predict = stage;
    else delete dataset.predict;
    this.$("guess").hidden = this.$("output").hidden = false;
    this.$("guess").hidden = !stage || stage === "ask";
    this.$("output").hidden = Boolean(stage);
    this.$("result").hidden = !stage || stage === "ask";
  }

  leave() {
    if (!this.stage) return;
    this.turn++;
    this.app.pace(null);
    this.go(null);
    this.app.cover();
  }

  /** Leave because somebody asked to, with something else to look at. */
  quit() {
    this.leave();
    this.app.settle();
  }

  // --- Asking ---

  start({ again = false } = {}) {
    this.leave();
    this.app.pause();
    this.go("ask");
    this.typed = this.app.typed();
    this.heard = ""; // its questions with their answers, as they'll be printed
    if (!again) this.$("predict-answer").value = "";
    // A phone's keyboard would cover the code that has to be read first.
    return this.prepare({ focus: !matchMedia("(pointer: coarse)").matches });
  }

  /** Run it out of sight, to know if it's a fair question. */
  async prepare({ focus = false } = {}) {
    const $ = this.$;
    const turn = ++this.turn;
    const code = this.app.code();
    this.ready = null;
    this.say("What will this print?", "Read the code, then type every line it prints.");
    $("predict-ask").hidden = true;
    $("predict-form").hidden = false;
    $("predict-check").disabled = false;
    if (focus) $("predict-answer").focus({ preventScroll: true });
    const result = await this.app.run(code, this.typed);
    if (turn !== this.turn) return false;
    const { error, stdout, needs } = result;
    const no = (title, text) => { this.say(title, text); $("predict-form").hidden = true; return false; };
    if (needs) {
      this.say("It asks for something first", "Answer it, and then say what the program prints.");
      $("predict-form").hidden = true;
      $("predict-ask").hidden = false;
      $("predict-ask-label").textContent = needs.prompt.trim() || "Your program is asking for input";
      $("predict-ask-end").hidden = !needs.stream;
      this.question = needs.stream ? "" : needs.prompt;
      $("predict-input").value = "";
      $("predict-input").focus({ preventScroll: true });
      return false;
    }
    if (error?.kind === "syntax") return no("Python can't read this code yet", `${error.title}${error.line ? `, on line ${error.line}` : ""}.`);
    if (error && error.kind !== "exception") return no("This one can't be predicted", "It doesn't come to an end by itself.");
    if (!stdout.trim()) return no("There's nothing to predict", "This program doesn't print anything.");
    if (CHANCE.test(code)) {
      const other = await this.app.run(code, { ...this.typed, seed: this.typed.seed + 1 });
      if (turn !== this.turn) return false;
      if (other.stdout !== stdout) return no("Nobody could predict this one", "It prints something different every time it runs.");
    }
    if (this.heard) {
      this.say("What will this print?", "Its questions and your answers are here already. Add every other line it prints.");
      const box = $("predict-answer");
      if (!box.value.trim()) box.value = this.heard;
      box.setSelectionRange(box.value.length, box.value.length);
      if (focus) box.focus({ preventScroll: true });
    }
    this.ready = { result, code };
    return true;
  }

  /** More input for a program that asks for some. */
  told(more) {
    if (!more.ended) this.heard += `${this.question}${more.inputs.at(-1)}\n`;
    this.typed = { ...this.typed, ...more };
    this.prepare({ focus: true });
  }

  /** The code was changed, so what we know about it is old. */
  changed() {
    if (this.asking) this.ready = null;
    else this.leave();
  }

  say(title, text) {
    this.$("predict-title").textContent = title;
    this.$("predict-text").textContent = text;
  }

  // --- Checking ---

  async check() {
    const $ = this.$;
    const answer = $("predict-answer").value;
    if (!answer.trim()) { $("predict-answer").focus(); this.say("What will this print?", "Type your answer first, one line for each line it prints."); return; }
    $("predict-check").disabled = true;
    if (!this.ready || this.ready.code !== this.app.code()) if (!(await this.prepare())) return;
    const { result, code } = this.ready;
    this.app.show(result, code, this.typed);
    const trace = this.app.trace();
    const captions = this.app.captions();
    const marked = mark(answer, trace);
    Object.assign(this, { marked, mix: null, near: marked.kind === "right" ? null : nearly(marked) });
    this.from = marked.kind === "right" || shuffled(marked) ? null : origin(captions, marked);
    this.known = facts(captions, marked);
    this.error = trace.error?.kind === "exception" ? trace.error : null;
    this.revealed = false;
    this.go("watch");
    $("result").dataset.kind = "going";
    $("result").classList.remove("is-small");
    $("result-title").textContent = "Checking your answer";
    $("result-text").textContent = "It's running beside what you said.";
    this.buttons({ skip: true });
    this.draw(0);
    this.app.cover();
    $("play").focus({ preventScroll: true }); // the button that had it is gone
    // Everything is one below the other on a phone, so go to where it happens.
    if (innerWidth <= 860) $("now").scrollIntoView({ block: "start", behavior: prefersStill() ? "auto" : "smooth" });

    const turn = this.turn;
    if (marked.kind !== "right") {
      this.thinking = this.app.mix(code, answer, this.typed).then((mix) => {
        if (turn !== this.turn) return;
        this.mix = mix;
        this.thinking = null;
        if (this.revealed) this.explain();
      });
    } else this.thinking = null;
    if (prefersStill()) this.app.seek(marked.stop);
    else {
      this.app.pace(Math.min(FASTEST, Math.max(1, (marked.stop * STEP_TIME) / PATIENCE)));
      this.app.play();
    }
  }

  buttons({ skip = false, why = false, again = false, next = false }) {
    for (const [name, on] of Object.entries({ skip, why, again, next })) this.$(`result-${name}`).hidden = !on;
  }

  /** Called for every step that's drawn. Fills in the rows, and stops at the difference. */
  draw(index) {
    if (!this.stage || this.asking || !this.marked) return;
    const { steps, stdout } = this.app.trace();
    const { stop, kind } = this.marked;
    if (index > stop && !this.revealed) { this.app.seek(stop); return; } // in a hurry, or dragged past it
    // At the step that prints it, show it as printed: that's the moment to look at.
    const upTo = index === stop && kind !== "missing" && kind !== "right" ? steps[stop + 1]?.out ?? stdout.length : steps[index].out;
    this.rows(rowsAt(this.marked, stdout.slice(0, upTo), index === steps.length - 1));
    if (index >= stop && !this.revealed) this.reveal();
  }

  rows(rows) {
    const body = this.$("guess-rows");
    const cell = (text, other, wrong) => {
      const td = el("td", text === undefined ? "is-none" : "");
      if (text === undefined) td.textContent = "";
      else if (!wrong || other === undefined) td.textContent = text || " ";
      else {
        const at = parting(text, other);
        td.append(text.slice(0, at), el("mark", "", text.slice(at) || " "));
      }
      return td;
    };
    rows.forEach(({ mine, text, state }, i) => {
      const known = body.children[i];
      const key = JSON.stringify([mine, text, state]);
      if (known?.dataset.key === key) return;
      const row = el("tr", `is-${state}`);
      row.dataset.key = key;
      const sign = el("td", "guess-sign");
      sign.append(el("span", "sr-only", { right: "Right", wrong: "Different", waiting: "Not printed yet" }[state]));
      row.append(sign, cell(mine, text, state === "wrong"), cell(text, mine, state === "wrong"));
      if (known) known.replaceWith(row);
      else body.append(row);
      if (known && state !== "waiting" && !prefersStill()) row.animate({ opacity: [0.3, 1], transform: ["translateY(4px)", "none"] }, { duration: 260, easing: "ease-out" });
    });
    while (body.children.length > rows.length) body.lastChild.remove();
    const wrong = body.querySelector(".is-wrong") ?? [...body.children].findLast((row) => !row.classList.contains("is-waiting"));
    const box = body.closest(".scroll");
    box.scrollTop = wrong ? Math.max(0, wrong.offsetTop - box.clientHeight / 2) : 0;
  }

  // --- The result ---

  reveal() {
    this.revealed = true;
    this.app.pause();
    this.app.pace(null);
    this.go("done");
    const { kind } = this.marked;
    this.$("result").dataset.kind = kind === "right" ? "right" : this.near ? "near" : "wrong";
    this.explain();
    if (prefersStill()) return;
    this.$("result").animate({ transform: ["translateY(14px) scale(0.98)", "none"], opacity: [0.4, 1] }, { duration: 320, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)" });
    if (kind === "right") this.cheer();
  }

  explain() {
    const $ = this.$;
    $("result-title").textContent = headline(this.marked, this.near);
    const why = because(this.marked, this);
    $("result-text").textContent = this.thinking && !this.near ? "Working out why…" : why;
    this.where = this.place();
    this.set(false);
  }

  /** While it's showing where something happened, the card makes room for that. */
  set(looking) {
    this.looking = looking;
    this.$("result").classList.toggle("is-small", looking);
    this.$("result-why").textContent = looking ? "Go back" : "Show me";
    this.buttons({ why: this.where !== null && !this.thinking, again: !looking && this.marked.kind !== "right", next: !looking });
    this.app.cover();
  }

  /** The step worth looking at: where the mix-up is, or where the value came from. */
  place() {
    const { stop, kind } = this.marked;
    if (kind === "right") return null;
    if (this.mix?.line && !(this.from?.was && (this.mix.loose || this.mix.as_far_as))) {
      if (this.from?.line === this.mix.line) return this.from.step;
      return stepAt(this.app.trace(), this.mix.line, stop);
    }
    return this.from?.step ?? null;
  }

  /** Go and see it, or come back to the difference. */
  look() {
    this.set(!this.looking);
    this.app.seek(this.looking ? this.where : this.marked.stop);
  }

  /** The four shapes of the app, thrown up from the answer. */
  cheer() {
    const box = this.$("result");
    const { width } = box.getBoundingClientRect();
    for (let i = 0; i < 16; i++) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", `cheer slot-${(i % 4) + 1}`);
      svg.setAttribute("aria-hidden", "true");
      const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
      use.setAttribute("href", `#shape-${(i % 4) + 1}`);
      svg.append(use);
      box.append(svg);
      const x = ((i + 0.5) / 16 - 0.5) * width * 0.9;
      const up = 70 + ((i * 53) % 90);
      window.gsap.timeline({ onComplete: () => svg.remove() })
        .fromTo(svg, { x: x * 0.3, y: 0, scale: 0.4, rotation: 0, opacity: 1 }, { x, y: -up, scale: 1, rotation: (i % 2 ? 1 : -1) * 160, duration: 0.55, ease: EASE })
        .to(svg, { y: 10, opacity: 0, duration: 0.6, ease: "power2.in" });
    }
  }
}
