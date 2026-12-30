/**
 * A phone's keyboard lies over the page without telling the layout, so a sheet at the bottom of the screen disappears behind it.
 * While it is open the sheets take the part of the screen that is left (`--kb-top`, `--kb-h`, `--kb-gone` with `html.kb`, nutrition.css), and
 * the field that is being typed in scrolls into view. Only the React sheets (`Sheet` in ui.tsx) use it.
 */
let on = false;
const typing = () => { const a = document.activeElement; return a instanceof HTMLElement && a.matches("input:not([type=checkbox], [type=radio], [type=range], [type=file]), textarea, select, [contenteditable]") ? a : null; };
export function watchKeyboard() {
  const v = window.visualViewport;
  if (on || !v) return;
  on = true;
  const root = document.documentElement;
  let last = "";
  const read = () => {
    const field = typing(), hidden = window.innerHeight - v.height, open = !!field && !!field.closest("[data-nu-sheet]") && Math.abs(v.scale - 1) < 0.05 && hidden > 120;
    const now = open ? `${Math.round(v.offsetTop)}|${Math.round(v.height)}` : "";
    if (now === last) return;
    last = now; root.classList.toggle("kb", open);
    root.style.setProperty("--kb-top", `${Math.round(v.offsetTop)}px`); root.style.setProperty("--kb-h", `${Math.round(v.height)}px`); root.style.setProperty("--kb-gone", `${Math.max(0, Math.round(hidden - v.offsetTop))}px`);
    if (open) requestAnimationFrame(() => field.scrollIntoView({ block: "center" }));
  };
  v.addEventListener("resize", read); v.addEventListener("scroll", read);
  // Another field while it is already open; or it closes without the size changing first.
  document.addEventListener("focusin", () => { read(); const f = root.classList.contains("kb") ? typing() : null; if (f) requestAnimationFrame(() => f.scrollIntoView({ block: "center" })); });
  document.addEventListener("focusout", () => setTimeout(read, 60));
}
