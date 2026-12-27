// Makes the editor type like VS Code: suggestions, indentation, and colours for
// names that CodeMirror's Python mode doesn't tell apart.

import { prefersStill } from "./motion.js";
import { exceptIndent, indentAfter, rank, shouldSuggest } from "./suggest.js";

const { CodeMirror } = window;

// --- Colours -----------------------------------------------------------------------

/** Laid over the Python mode: calls, class names, and True, False and None. */
export const names = {
  token(stream) {
    if (stream.match(/^(True|False|None)\b/)) return "constant";
    if (stream.match(/^_*[A-Z]\w*[a-z]\w*/)) return "type";
    if (stream.match(/^[A-Za-z_]\w*(?=\s*\()/)) return "call";
    if (!stream.match(/^\w+/)) stream.next();
    return null;
  },
};

// --- Indentation ----------------------------------------------------------------------

export function newLine(cm) {
  cm.operation(() => {
    cm.execCommand("newlineAndIndent");
    if (cm.listSelections().length > 1) return;
    const { line, ch } = cm.getCursor();
    if (cm.getLine(line).trim()) return; // split a line in two: leave the rest where it is
    const wanted = indentAfter(cm.getLine(line - 1), ch, cm.getOption("indentUnit"));
    if (wanted !== ch) cm.replaceRange(" ".repeat(wanted), { line, ch: 0 }, { line, ch });
  });
}

/** In the space before a line's text, Backspace goes back a whole indent. */
export function backspace(cm) {
  const { line, ch } = cm.getCursor();
  const before = cm.getLine(line).slice(0, ch);
  if (cm.somethingSelected() || cm.listSelections().length > 1 || !before || before.trim()) return CodeMirror.Pass;
  const unit = cm.getOption("indentUnit");
  cm.replaceRange("", { line, ch: ch - (((ch - 1) % unit) + 1) }, { line, ch }, "+delete");
  return undefined;
}

function lineUpExcept(cm) {
  const { line, ch } = cm.getCursor();
  const text = cm.getLine(line);
  if (!/^\s*except\s*:$/.test(text) || ch !== text.length) return;
  const wanted = exceptIndent(cm.getRange({ line: 0, ch: 0 }, { line, ch }).split("\n"));
  const now = /^ */.exec(text)[0].length;
  if (wanted !== null && wanted < now) cm.replaceRange(" ".repeat(wanted), { line, ch: 0 }, { line, ch: now });
}

// --- Suggestions ------------------------------------------------------------------------

export class Suggestions {
  /** `onWait(true)` is called when someone asks before Jedi has loaded. */
  constructor(cm, assistant, { onWait }) {
    Object.assign(this, { cm, assistant, onWait });
    this.cache = null;
    cm.on("focus", () => assistant.start());
    cm.on("inputRead", (_, change) => {
      if (change.origin !== "+input" || change.text.length > 1) return;
      if (change.text[0] === ":") lineUpExcept(cm);
      const cursor = cm.getCursor();
      if (cm.state.completionActive || assistant.state !== "ready") return;
      if (shouldSuggest(cm.getLine(cursor.line).slice(0, cursor.ch), cm.getTokenTypeAt(cursor))) this.open();
    });
  }

  /** Ctrl+Space. */
  async ask() {
    if (this.assistant.state !== "ready") {
      this.assistant.start();
      this.onWait(this.assistant.state);
      await this.assistant.ready;
      this.onWait(this.assistant.state);
    }
    if (this.assistant.state === "ready" && this.cm.hasFocus()) this.open();
  }

  open() {
    this.fresh = true;
    this.cm.showHint({
      hint: (cm) => this.find(cm),
      completeSingle: false,
      closeCharacters: /[\s()[\]{};:>,=+\-*/%"'#]/,
      extraKeys: {
        // Enter on a word that's already finished means a new line.
        Enter: (cm, popup) => {
          const { widget } = cm.state.completionActive;
          const { from, to, list } = widget.data;
          if (list[widget.selectedHint].text !== cm.getRange(from, to)) { popup.pick(); return; }
          popup.close();
          newLine(cm);
        },
      },
    });
  }

  async find(cm) {
    const to = cm.getCursor();
    const line = cm.getLine(to.line);
    const word = /[A-Za-z_]\w*$/.exec(line.slice(0, to.ch))?.[0] ?? "";
    const from = { line: to.line, ch: to.ch - word.length };
    const before = cm.getRange({ line: 0, ch: 0 }, from);

    // While the same word grows, Jedi's first answer still covers it.
    const { cache } = this;
    let items = cache && cache.before === before && word.startsWith(cache.word) ? cache.items : null;
    if (!items) {
      items = await this.assistant.complete(cm.getValue(), to.line + 1, to.ch);
      if (!items) return null;
      this.cache = { before, word, items };
    }

    const code = before + cm.getRange(to, { line: cm.lineCount(), ch: 0 });
    const ranked = rank(items, word, code);
    if (!ranked.length || (ranked.length === 1 && ranked[0].name === word)) return null;
    const list = ranked.map((item) => ({ text: item.name, item, render: (row) => draw(row, item, word) }));
    const data = { list, from, to };
    // The list is built again for each letter, but should only unfold once.
    CodeMirror.on(data, "shown", () => {
      if (this.fresh && !prefersStill()) {
        cm.state.completionActive?.widget?.hints.animate({ opacity: [0, 1], transform: ["translateY(-4px)", "none"] }, { duration: 120, easing: "ease-out" });
      }
      this.fresh = false;
    });
    this.explain(data);
    return data;
  }

  /** Beside the list, show how to call whichever suggestion is selected. */
  explain(data) {
    const box = document.createElement("div");
    box.className = "suggest-help";
    box.setAttribute("aria-hidden", "true");
    let current = null;
    CodeMirror.on(data, "select", async ({ item }, row) => {
      current = item;
      box.remove();
      const help = await this.assistant.describe(item.index, item.name);
      const popup = row.parentNode;
      if (!help || current !== item || !popup?.isConnected || !(help.calls.length || help.text)) return;
      const calls = document.createElement("code");
      calls.textContent = help.calls.join("\n");
      box.replaceChildren(calls, help.text);
      document.body.append(box);
      const { top, left, right } = popup.getBoundingClientRect();
      const fits = right + 4 + box.offsetWidth <= window.innerWidth;
      box.style.left = `${fits ? right + 4 : Math.max(4, left - 4 - box.offsetWidth)}px`;
      box.style.top = `${Math.min(top, window.innerHeight - box.offsetHeight - 4)}px`;
    });
    const remove = () => { current = null; box.remove(); };
    CodeMirror.on(data, "close", remove);
    CodeMirror.on(data, "update", remove);
  }
}

function draw(row, { name, kind, at }, word) {
  const label = document.createElement("span");
  label.className = "suggest-name";
  const strong = document.createElement("b");
  strong.textContent = name.slice(at, at + word.length);
  label.append(name.slice(0, at), strong, name.slice(at + word.length));
  const type = document.createElement("span");
  type.className = "suggest-kind";
  type.textContent = kind;
  row.append(label, type);
}
