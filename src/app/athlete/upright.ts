/**
 * The app stays upright on a phone, however it is held. An installed Android app does that by
 * itself (the manifest); iPhones and browser tabs turn the page along, so there it is turned
 * back: the whole page, with its sheets and messages, keeps its place on the phone. Only what
 * measures the screen itself has to ask here where something is.
 */
type Turn = 0 | 90 | -90;
let turn: Turn = 0;

function held(): Turn {
  // Tablets and computers may turn: there is room for it.
  if (Math.min(screen.width, screen.height) > 520 || !navigator.maxTouchPoints) return 0;
  const old = (window as { orientation?: number }).orientation, angle = typeof old === "number" ? old : screen.orientation?.angle ?? 0;
  if (angle === 90) return -90;
  if (angle === -90 || angle === 270) return 90;
  return angle === 0 && screen.width > screen.height ? -90 : 0; // a wide screen that calls itself upright
}

export function keepUpright(): () => void {
  const root = document.documentElement;
  const read = () => { turn = held(); root.classList.toggle("turned", turn !== 0); root.classList.toggle("turn-l", turn === -90); root.classList.toggle("turn-r", turn === 90); };
  read();
  window.addEventListener("orientationchange", read); window.addEventListener("resize", read); screen.orientation?.addEventListener?.("change", read);
  return () => {
    window.removeEventListener("orientationchange", read); window.removeEventListener("resize", read); screen.orientation?.removeEventListener?.("change", read);
    turn = 0; root.classList.remove("turned", "turn-l", "turn-r");
  };
}

/** A touch or a point on the screen, as the app sees it: x across, y down. */
export function appPoint(p: { clientX: number; clientY: number }, t: Turn = turn): { x: number; y: number } {
  return t === -90 ? { x: window.innerHeight - p.clientY, y: p.clientX } : t === 90 ? { x: p.clientY, y: window.innerWidth - p.clientX } : { x: p.clientX, y: p.clientY };
}
export function appRect(el: Element, t: Turn = turn): { left: number; top: number; width: number; height: number } {
  const r = el.getBoundingClientRect();
  if (!t) return r;
  const a = appPoint({ clientX: r.left, clientY: r.top }, t), b = appPoint({ clientX: r.right, clientY: r.bottom }, t);
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: r.height, height: r.width };
}
