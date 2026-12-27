// Loaded before the page draws, so the wrong theme or layout never flashes up.
(() => {
  const prefix = document.documentElement.dataset.store ?? "";
  const saved = (key) => { try { return localStorage.getItem(prefix + key); } catch { return null; } };
  let theme = saved("theme");
  if (!theme) theme = "chalkboard"; // the light in here is best in the dark
  // A choice from when light or dark and the code colours were separate.
  if (theme === "light" || theme === "dark") theme = `${saved("colours") === "ayu" ? "ayu" : "one"}-${theme}`;
  const root = document.documentElement;
  root.dataset.theme = theme;

  const layout = saved("layout") || "left";
  root.dataset.layout = layout;
  try {
    for (const [name, size] of Object.entries(JSON.parse(saved("sizes"))?.[layout] ?? {})) {
      if (size > 5 && size < 95) root.style.setProperty(`--size-${name}`, size);
    }
  } catch { /* nothing saved that makes sense */ }
})();
