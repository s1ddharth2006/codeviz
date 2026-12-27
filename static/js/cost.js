// Shows a program's time and space under the code: the textbook answer for the
// ready-made ones, and a guess with its reasons for everything else. The guess
// comes from py/complexity.py.

const RAISED = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", ".": "·", n: "ⁿ", m: "ᵐ", k: "ᵏ" };

/** `O(n * 2^n)` as people write it: O(n × 2ⁿ). */
export const pretty = (text) =>
  text.replace(/\^(\d+(?:\.\d+)?|[nmk])/g, (_, up) => [...up].map((c) => RAISED[c]).join("")).replaceAll(" * ", " × ");

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export class CostPanel {
  /** `onLine(n)` is called when someone picks a line from the reasons. */
  constructor(root, { onLine }) {
    this.root = root;
    this.onLine = onLine;
    this.find = (id) => root.querySelector(`#cost-${id}`);
  }

  hide() { this.root.hidden = true; }

  set stale(value) { this.root.classList.toggle("is-stale", value); }

  show(time, space, tag, more) {
    this.root.hidden = false;
    this.stale = false;
    this.find("time").textContent = pretty(time);
    this.find("space").textContent = pretty(space);
    this.find("tag").textContent = tag;
    this.find("more").replaceChildren(...more);
  }

  /** A ready-made program, whose answer is known. */
  showKnown({ about, time, space }) {
    // `O(h), where h is the tree's height`: the short form goes on the strip.
    const short = (text) => text.split(/, |(?<=\)) (?=to |for |on )/)[0];
    const long = [["Time", time], ["Space", space]].filter(([, text]) => short(text) !== text);
    this.show(short(time), short(space), "About this", [
      el("p", about),
      ...long.map(([name, text]) => el("p", `${name}: ${pretty(text)}.`)),
      el("p", "These are the textbook answers. Change the code and run it, and the app will guess instead.", "cost-note"),
    ]);
  }

  showGuess(guess) {
    if (!guess) { this.hide(); return; }
    const more = [this.reasons("Why this time", guess.why_time, "Nothing here takes longer as the data grows.")];
    more.push(this.reasons("Why this space", guess.why_space, "Nothing here needs more room as the data grows."));
    if (guess.sizes.length) more.push(el("p", `Here, ${guess.sizes.join("; ")}.`));
    if (guess.functions.length > 1 || (guess.functions.length && guess.functions[0].time !== guess.time)) more.push(this.table(guess.functions));
    if (guess.rough) more.push(el("p", "Part of this code was hard to follow, so take this one with extra care."));
    more.push(el("p", "This is a guess from reading your code, and it can be wrong. Time is for the worst case. Space counts what the code makes, its result included, but not its input.", "cost-note"));
    this.show(guess.time, guess.space, "Guess: see why", more);
  }

  reasons(title, reasons, none) {
    const box = el("div");
    box.append(el("h3", title));
    if (!reasons.length) { box.append(el("p", none)); return box; }
    const list = el("ol");
    for (const { line, text } of reasons) {
      const item = el("li");
      const link = el("button", `Line ${line}`, "link");
      link.type = "button";
      link.addEventListener("click", () => this.onLine(line));
      item.append(link, pretty(text)); // it may start with a name from the code
      list.append(item);
    }
    box.append(list);
    return box;
  }

  table(functions) {
    const box = el("div");
    box.append(el("h3", "Each function"));
    const table = el("table");
    const head = table.createTHead().insertRow();
    for (const name of ["Name", "Time", "Space"]) head.append(el("th", name));
    const body = table.createTBody();
    for (const { name, time, space } of functions) {
      const row = body.insertRow();
      for (const text of [name, pretty(time), pretty(space)]) row.append(el("td", text));
    }
    box.append(table);
    return box;
  }
}
