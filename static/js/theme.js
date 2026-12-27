// Loaded before the page draws, so the wrong theme never flashes up.
(() => {
  let saved = null;
  try { saved = localStorage.getItem("theme"); } catch { /* storage is blocked */ }
  const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";

  let colours = null;
  try { colours = localStorage.getItem("colours"); } catch { /* storage is blocked */ }
  document.documentElement.dataset.code = colours === "ayu" ? "ayu" : "one";
})();
