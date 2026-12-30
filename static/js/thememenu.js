// The theme menu.

import { prefersStill } from "./motion.js";
import { el } from "./render/dom.js";
import { THEMES } from "./themes.js";

const WIDTH = 468;
const MARGIN = 12;

// A few words of real code, so each theme shows how it treats them.
const SAMPLE = [
  [["for", "keyword"], [" n "], ["in", "keyword"], [" nums:"]],
  [["  "], ["print", "function"], ["("], ["\"hi\"", "string"], [", "], ["42", "number"], [")"]],
];

function option({ id, name }) {
  const choice = el("div", "theme-choice");
  const label = el("label", "theme-option");
  label.dataset.theme = id; // so it wears its own colours
  const radio = Object.assign(el("input", "sr-only"), { type: "radio", name: "theme", value: id });
  const sample = el("span", "theme-sample");
  sample.setAttribute("aria-hidden", "true");
  for (const line of SAMPLE) {
    const row = el("span", "theme-line");
    for (const [text, kind] of line) row.append(kind ? el("span", `theme-${kind}`, text) : text);
    sample.append(row);
  }
  const strip = el("span", "theme-strip");
  strip.append(...Array.from({ length: 5 }, () => el("i")));
  label.append(radio, sample, strip, el("span", "theme-name", name));
  choice.append(label);
  return choice;
}

export class ThemeMenu {
  /** `button` opens `panel`, a popover. `onPick(id)` hears each choice. */
  constructor(button, panel, { onPick }) {
    // theme.js wears whatever was saved, before it can know which themes there are.
    const { dataset } = document.documentElement;
    if (!THEMES.some(({ id }) => id === dataset.theme)) dataset.theme = "chalkboard";
    for (const [title, dark] of [["Light", false], ["Dark", true]]) {
      const group = el("div", "theme-group");
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", `${title} themes`);
      group.append(...THEMES.filter((theme) => theme.dark === dark).map(option));
      panel.append(el("h2", "theme-title", title), group);
    }
    placeMenu(button, panel, WIDTH, () => panel.querySelector(`input[value="${CSS.escape(document.documentElement.dataset.theme)}"]`));
    panel.addEventListener("change", ({ target }) => {
      const { left, top, width, height } = target.closest(".theme-option").getBoundingClientRect();
      wear(target.value, left + width / 2, top + height / 2);
      onPick(target.value);
    });
  }
}

/** Open `panel` under its button, on the choice that's in use. */
export function placeMenu(button, panel, wide, current) {
  panel.addEventListener("beforetoggle", (event) => {
    if (event.newState !== "open") return;
    const at = button.getBoundingClientRect();
    const page = document.documentElement.clientWidth;
    const width = Math.min(wide, page - 2 * MARGIN);
    panel.style.width = `${width}px`;
    panel.style.top = `${at.bottom + 18}px`;
    // Under the button's right-hand side, but never off the edge of a phone.
    panel.style.left = `${Math.max(MARGIN, Math.min(at.right, page - MARGIN) - width)}px`;
    const now = current();
    if (now) now.checked = true;
  });
  panel.addEventListener("toggle", (event) => { if (event.newState === "open") (current() ?? panel.querySelector("input")).focus(); });
}

/** Put a theme on, spreading out from x, y where the browser can. */
function wear(id, x, y) {
  const root = document.documentElement;
  const change = () => {
    // Everything changes at once, not each part fading at its own speed.
    root.classList.add("is-switching");
    root.dataset.theme = id;
    root.getBoundingClientRect();
    requestAnimationFrame(() => root.classList.remove("is-switching"));
  };
  if (!document.startViewTransition || prefersStill()) { change(); return; }
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(change).ready.then(
    () => root.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
      { duration: 480, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
    ),
    () => {}, // another theme was picked before this one had finished
  );
}
