/** The dots on the drawing area: css/tokens.css has the same number. A pad and the
    gap beside it are a whole number of squares. */
export const SQUARE = 24;
export const squares = (pixels) => Math.ceil(pixels / SQUARE) * SQUARE;

export function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** The caption and body every figure on the canvas shares. */
export function frame(className) {
  const root = el("figure", `fig ${className}`);
  const caption = el("figcaption", "fig-caption");
  const name = el("span", "fig-name");
  const type = el("span", "fig-type");
  caption.append(name, type);
  const body = el("div", "fig-body");
  root.append(caption, body);
  return { root, name, type, body };
}

export const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A function's own shape: 1 to 4 for the first four, and a ring for the rest. */
export function badge(slot) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "badge");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#shape-${slot ?? "main"}`);
  svg.append(use);
  return svg;
}

/** How far down `node` is inside `host`, wherever it's scrolled to. offsetTop alone isn't enough: anything
    with a transform, such as a figure that's still sliding, becomes what its insides are measured from. */
export function topIn(node, host) {
  let top = 0;
  for (let at = node; at && at !== host; at = at.offsetParent) top += at.offsetTop;
  return top;
}
