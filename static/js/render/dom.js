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
