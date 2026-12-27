// CodeMirror, plus the bar that slides to the current line.

import { Caret, cascade, settleLetters } from "./caret.js";
import { EASE, TIME, prefersStill } from "./motion.js";
import { Suggestions, backspace, names, newLine } from "./typing.js";

const { gsap, CodeMirror } = window;

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

export class Editor {
  /** `exit` is an element just after the editor that Escape moves to. */
  constructor(host, { exit, assistant, onChange, onRun, onWait, onLine }) {
    this.cm = CodeMirror(host, {
      mode: "python",
      lineNumbers: true,
      indentUnit: 4,
      matchBrackets: true,
      autoCloseBrackets: { pairs: "()[]{}''\"\"", triples: "'\"", explode: "()[]{}" },
      gutters: ["now-gutter", "CodeMirror-linenumbers"],
      screenReaderLabel: "Python code",
      cursorBlinkRate: 0, // ours pulses instead
      extraKeys: {
        Tab: (cm) => cm.execCommand(cm.somethingSelected() ? "indentMore" : "insertSoftTab"),
        "Shift-Tab": "indentLess",
        Enter: newLine,
        Backspace: backspace,
        "Ctrl-Space": () => this.suggestions.ask(),
        // Tab indents, so Escape is the way out for keyboard users.
        Esc: () => this.leave(),
        "Ctrl-Enter": onRun,
        "Cmd-Enter": onRun,
      },
    });
    this.cm.addOverlay(names);
    this.cm.on("gutterClick", (_, index) => onLine(index + 1));
    new Caret(this.cm);
    settleLetters(this.cm);
    this.suggestions = new Suggestions(this.cm, assistant, { onWait });
    this.host = host;
    this.exit = exit;
    exit.addEventListener("blur", () => { this.cm.getInputField().tabIndex = 0; });
    this.cm.getInputField().setAttribute("aria-describedby", "editor-help");
    let before = "";
    this.cm.on("change", (cm, change) => {
      const replacedAll = before.trim() !== "" && change.removed.join("\n").trim() === before.trim();
      before = cm.getValue();
      if (this.line > cm.lineCount()) this.bar.hidden = true; // its line has gone
      if (change.origin !== "setValue") onChange({ replacedAll });
    });

    this.bar = document.createElement("div");
    this.bar.className = "line-bar";
    this.bar.hidden = true;
    // The arrow lives here and not in CodeMirror's gutter, which redraws badly
    // on phones once the browser has edited the text itself.
    const mark = document.createElement("div");
    mark.className = "now-mark";
    mark.append(icon("play"));
    this.bar.append(mark);
    this.cm.display.lineSpace.prepend(this.bar);
    this.cm.on("refresh", () => this.line && this.placeBar(false));
    // CodeMirror remembers line heights, so measure again when they can change:
    // when the web font arrives, and when the window crosses a breakpoint.
    document.fonts.ready.then(() => this.cm.refresh());
    new ResizeObserver(() => this.cm.refresh()).observe(host);
  }

  /** Step out, and take the editor out of the tab order until focus moves on,
      so Tab goes forward and Shift+Tab goes back past it. */
  leave() {
    this.cm.getInputField().tabIndex = -1;
    this.exit.focus();
  }

  get code() { return this.cm.getValue(); }

  set code(text) {
    this.clear();
    this.cm.setValue(text);
    this.cm.clearHistory();
    cascade(this.cm);
  }

  clear() {
    this.setProblem(null);
    this.line = null;
    this.bar.hidden = true;
  }

  setLine(line, animate) {
    if (!line || line > this.cm.lineCount()) { this.clear(); return; }
    const fresh = !this.line;
    if (line !== this.line) {
      this.line = line;
      this.keepInView(line - 1);
    }
    this.placeBar(animate && !fresh);
  }

  /** Point out one line, counting from 1. */
  showLine(line) {
    if (line > this.cm.lineCount()) return;
    this.keepInView(line - 1);
    this.cm.setSelection({ line: line - 1, ch: 0 }, { line: line - 1, ch: this.cm.getLine(line - 1).length });
  }

  /** Put the cursor after everything, ready to type. */
  focusEnd() {
    this.cm.focus();
    this.cm.setCursor(this.cm.lineCount(), 0);
  }

  /** Scroll the editor itself, and leave the page where it is. */
  keepInView(index) {
    const { top, clientHeight } = this.cm.getScrollInfo();
    const y = this.cm.heightAtLine(index, "local");
    const margin = 48;
    if (y < top + margin) this.cm.scrollTo(null, Math.max(0, y - margin));
    else if (y > top + clientHeight - margin * 1.5) this.cm.scrollTo(null, y - clientHeight + margin * 1.5);
  }

  placeBar(animate) {
    const y = this.cm.heightAtLine(this.line - 1, "local") - this.cm.display.lineSpace.offsetTop;
    this.bar.hidden = false;
    this.bar.style.setProperty("--gutter", `${this.cm.getGutterElement().offsetWidth}px`);
    this.bar.style.height = `${this.cm.defaultTextHeight()}px`;
    gsap.to(this.bar, { y, duration: animate && !prefersStill() ? TIME.line / 1000 : 0, ease: EASE, overwrite: true });
  }

  /** Explain an error under the line it happened on. */
  setProblem(problem) {
    if (this.problemKey === (problem?.title ?? null)) return;
    this.problemKey = problem?.title ?? null;
    this.widget?.clear();
    this.widget = null;
    if (!problem?.line || problem.line > this.cm.lineCount()) return;
    const box = document.createElement("div");
    box.className = "line-problem";
    const title = document.createElement("strong");
    title.textContent = problem.title;
    box.append(title, problem.explain);
    this.widget = this.cm.addLineWidget(problem.line - 1, box, { coverGutter: false });
  }

  set stale(value) { this.host.classList.toggle("is-stale", value); }

  /** Whether its line numbers lead to steps. */
  set hasRun(value) { this.host.classList.toggle("has-run", value); }
}
