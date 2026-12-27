// Loaded before the page draws, so the wrong theme never flashes up.
(() => {
  const prefix = document.documentElement.dataset.store ?? "";
  let saved = null;
  try { saved = localStorage.getItem(`${prefix}theme`); } catch { /* storage is blocked */ }
  const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";

  let colours = null;
  try { colours = localStorage.getItem(`${prefix}colours`); } catch { /* storage is blocked */ }
  document.documentElement.dataset.code = colours === "ayu" ? "ayu" : "one";
})();
