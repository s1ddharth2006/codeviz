// The shape of a run: one block for each call, as long as it lasted and as high
// as it was deep.

const SLOTS = 4; // how many function colours a theme has

/** Which colour each function gets: 1 to 4 in the order they first run, then 0. */
export function functionSlots(steps) {
  const slots = new Map();
  for (const { stack } of steps) {
    for (const { func } of stack) {
      if (func !== "<module>" && !slots.has(func)) slots.set(func, slots.size < SLOTS ? slots.size + 1 : 0);
    }
  }
  return slots;
}

/** One {func, depth, from, to} for each unbroken stay on the stack. */
export function callBlocks(steps) {
  const blocks = [];
  let open = [];
  steps.forEach(({ stack, hidden = 0 }, i) => {
    const now = [];
    stack.forEach(({ id, func }, k) => {
      const depth = k ? k + hidden : 0; // calls too deep to record sit above the first
      let block = open[depth];
      if (block?.id !== id) blocks.push((block = { id, func, depth, from: i, to: i }));
      block.to = i;
      now[depth] = block;
    });
    open = now;
  });
  return blocks;
}

export const functionName = (func) => (func === "<module>" ? "Main program" : func === "<lambda>" ? "lambda" : func);
