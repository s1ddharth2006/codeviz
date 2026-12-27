// The editor's cursor, which glides, and the way new letters settle in.

import { prefersStill } from "./motion.js";

const SETTLE = 320; // as long as the letter-in animation in app.css
const LONGEST = 4000; // characters: more than this just appears

/**
 * CodeMirror draws a new cursor every time it moves, so nothing carries over to
 * animate. This keeps one element per cursor and sends it to wherever CodeMirror
 * has drawn its own, which is hidden. On phones the browser draws the cursor.
 */
export class Caret {
  constructor(cm) {
    const { cursorDiv, lineSpace } = cm.display;
    this.cursors = cursorDiv;
    this.layer = document.createElement("div");
    this.layer.className = "carets";
    lineSpace.append(this.layer);
    new MutationObserver(() => this.follow()).observe(cursorDiv, { childList: true });
  }

  follow() {
    const wanted = this.cursors.querySelectorAll(".CodeMirror-cursor:not(.CodeMirror-secondarycursor)");
    const { children } = this.layer;
    while (children.length > wanted.length) children[children.length - 1].remove();
    wanted.forEach(({ style }, i) => {
      const caret = children[i] ?? this.layer.appendChild(Object.assign(document.createElement("div"), { className: "caret" }));
      const at = `translate(${style.left}, ${style.top})`;
      if (caret._at === at && caret._height === style.height) return;
      caret.style.transform = caret._at = at;
      caret.style.height = caret._height = style.height;
      // Solid while it's moving: the pulse starts again from the beginning.
      for (const animation of caret.getAnimations()) if (animation.animationName === "caret-pulse") animation.currentTime = 0;
    });
  }
}

/** New letters arrive in the accent colour and cool into their own. */
export function settleLetters(cm) {
  // On phones the browser edits this text itself, and redrawing it mid-word upsets the keyboard.
  if (cm.getOption("inputStyle") === "contenteditable") return;
  let arrivals = [];
  let nextId = 0;

  cm.on("change", (_, { from, text, origin }) => {
    const typed = text.join("");
    if (["setValue", "undo", "redo"].includes(origin) || !typed.trim() || typed.length > LONGEST || prefersStill()) return;
    const last = text.length - 1;
    const to = { line: from.line + last, ch: text[last].length + (last ? 0 : from.ch) };
    const className = `letters-${nextId++}`;
    arrivals.push({ className, born: performance.now(), mark: cm.markText(from, to, { className: `is-typed ${className}` }) });
    setTimeout(() => cm.operation(() => {
      const now = performance.now();
      arrivals = arrivals.filter(({ mark, born }) => {
        if (now - born < SETTLE) return true;
        mark.clear();
        return false;
      });
    }), SETTLE + 20);
  });

  // CodeMirror redraws the whole line for each letter, which would start the last few
  // again. Put each back to where it had got to.
  cm.on("update", () => {
    const now = performance.now();
    for (const { className, born } of arrivals) {
      for (const letter of cm.display.lineDiv.getElementsByClassName(className)) {
        for (const animation of letter.getAnimations()) animation.currentTime = now - born;
      }
    }
  });
}

/** A program that's just been opened comes in line by line. */
export function cascade(cm) {
  if (prefersStill()) return;
  [...cm.display.lineDiv.children].forEach((line, i) => {
    line.animate(
      { opacity: [0, 1], transform: ["translateX(-8px)", "none"] },
      { duration: 280, delay: Math.min(i, 30) * 11, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)", fill: "backwards" },
    );
  });
}
