/**
 * An installed Android app can be told that the page is as high as the whole screen, while the phone's own bar with buttons lies over the
 * bottom of it: then the menu is behind that bar. There the app takes the height that is really seen (`--seen`, `html.droid`,
 * athlete-shell.css). An iPhone doesn't have this and keeps its own rule.
 */
export function watchSeenHeight(): () => void {
  if (!/Android/i.test(navigator.userAgent)) return () => {};
  const root = document.documentElement; let last = 0, wide = 0;
  const read = () => {
    const h = Math.round(window.innerHeight), w = window.innerWidth, a = document.activeElement;
    // Some browsers make the page itself shorter for the keyboard: the app keeps its size then.
    if (h < 200 || h === last || (w === wide && last - h > 120 && !!a?.matches("input, textarea, select, [contenteditable]"))) return;
    last = h; wide = w; root.style.setProperty("--seen", `${h}px`);
  };
  root.classList.add("droid"); read();
  window.addEventListener("resize", read); window.addEventListener("orientationchange", read);
  return () => { window.removeEventListener("resize", read); window.removeEventListener("orientationchange", read); root.classList.remove("droid"); root.style.removeProperty("--seen"); };
}
