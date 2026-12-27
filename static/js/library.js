// The panel for choosing an algorithm: topics down the side, what's in one of them
// beside it, and a search that looks through them all.

import { find } from "./finder.js";
import { prefersStill } from "./motion.js";
import { el, plural } from "./render/dom.js";

const ICONS = {
  "Custom code": "code", "Arrays and strings": "arrays", "Searching and sorting": "sorting", "Stacks and queues": "stacks",
  "Linked lists": "linked", "Doubly linked lists": "doubly", "Trees and heaps": "trees", Graphs: "graphs", "Shortest paths": "paths",
  "Recursion and backtracking": "recursion", "Dynamic programming": "dynamic", Greedy: "greedy", "Number problems": "numbers",
};

function topicIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#t-${ICONS[name] ?? "code"}`);
  svg.append(use);
  return svg;
}

export class Library {
  /** `entries()` lists what there is: {id, title, group, about, cost}. `current()` is the id that's open. */
  constructor({ button, dialog, entries, current, onPick }) {
    Object.assign(this, { dialog, entries, current, onPick });
    const get = (name) => dialog.querySelector(`#library-${name}`);
    Object.assign(this, { search: get("search"), topics: get("topics"), list: get("list"), count: get("count") });
    button.addEventListener("click", () => this.open());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close(); // outside the panel
      const item = event.target.closest(".library-item");
      if (item) this.pick(item.dataset.id);
    });
    this.search.addEventListener("input", () => this.draw());
    this.topics.addEventListener("click", (event) => {
      const topic = event.target.closest(".library-topic");
      if (topic) this.choose(topic.dataset.topic);
    });
    dialog.addEventListener("keydown", (event) => this.key(event));
  }

  open() {
    this.all = this.entries();
    this.names = [...new Set(this.all.map((entry) => entry.group))];
    this.topic = this.all.find((entry) => entry.id === this.current())?.group ?? this.names[0];
    this.search.value = "";
    this.topics.replaceChildren(...this.names.map((name) => {
      const topic = el("button", "library-topic");
      Object.assign(topic, { type: "button", role: "tab" });
      topic.dataset.topic = name;
      topic.append(topicIcon(name), el("span", "library-name", name), el("span", "library-many", String(this.all.filter((entry) => entry.group === name).length)));
      return topic;
    }));
    this.dialog.showModal();
    this.draw(true);
    // On a phone, the search would bring the keyboard up over the list.
    if (matchMedia("(pointer: coarse)").matches) (this.list.querySelector("[aria-current]") ?? this.list.querySelector("button"))?.focus();
    else this.search.focus();
  }

  pick(id) {
    this.dialog.close();
    this.onPick(id);
  }

  choose(topic) {
    this.topic = topic;
    this.search.value = "";
    this.draw(true);
  }

  /** Show the chosen topic, or what the search finds. With `fresh`, its rows come in one by one. */
  draw(fresh = false) {
    const query = this.search.value.trim();
    const shown = query ? find(this.all, query) : this.all.filter((entry) => entry.group === this.topic);
    for (const topic of this.topics.children) {
      const chosen = !query && topic.dataset.topic === this.topic;
      topic.ariaSelected = String(chosen);
      topic.tabIndex = topic.dataset.topic === this.topic ? 0 : -1;
      if (chosen && fresh) topic.scrollIntoView({ block: "nearest", inline: "center" });
    }
    this.list.replaceChildren(...shown.map(({ id, title, group, about, cost }) => {
      const item = Object.assign(el("button", "library-item"), { type: "button" });
      item.dataset.id = id;
      if (id === this.current()) item.setAttribute("aria-current", "true");
      const words = el("span", "library-words");
      words.append(el("span", "library-title", title), el("span", "library-about", query ? `${group}. ${about}` : about));
      item.append(words, el("span", "library-cost", cost));
      return item;
    }));
    if (!shown.length) this.list.append(el("p", "library-none", `Nothing matches “${query}”. Try a shorter word, or a cost such as O(log n).`));
    this.list.scrollTop = 0;
    this.count.textContent = query ? plural(shown.length, "result") : "";
    if (fresh && !prefersStill()) {
      [...this.list.children].forEach((row, i) => row.animate(
        { opacity: [0, 1], transform: ["translateX(-10px)", "none"] },
        { duration: 220, delay: i * 18, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)", fill: "backwards" },
      ));
    }
  }

  key(event) {
    const { target, key } = event;
    const items = [...this.list.querySelectorAll(".library-item")];
    const at = items.indexOf(target);
    const topic = target.closest(".library-topic");
    const go = (element) => { element?.focus(); event.preventDefault(); };
    if (target === this.search) {
      if (key === "ArrowDown") go(items[0]);
      if (key === "Enter" && items[0]) { event.preventDefault(); this.pick(items[0].dataset.id); }
    } else if (topic) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[key];
      if (step) {
        const next = this.names[(this.names.indexOf(this.topic) + step + this.names.length) % this.names.length];
        this.choose(next);
        go(this.topics.querySelector('[tabindex="0"]'));
      } else if (key === "ArrowRight") go(items[0]);
    } else if (at !== -1) {
      if (key === "ArrowDown") go(items[at + 1] ?? items[0]);
      if (key === "ArrowUp") go(at ? items[at - 1] : this.search);
      if (key === "ArrowLeft") go(this.topics.querySelector('[tabindex="0"]'));
      if (key === "Home") go(items[0]);
      if (key === "End") go(items.at(-1));
    }
  }
}
