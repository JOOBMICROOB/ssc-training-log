import { reducedMotion } from "./motion";

/** From here the menu starts to give way, and at FULL it is as small as it gets (pixels per millisecond). */
const STILL = 0.12, FULL = 2, LESS = 0.1, DROP = 3;

/** How small the menu wants to be at this speed: 0 = its own size, 1 = smallest. No steps, and soft at both ends. */
export function wanted(speed: number): number {
  const t = Math.min(1, Math.max(0, (Math.abs(speed) - STILL) / (FULL - STILL)));
  return t * t * (3 - 2 * t);
}
/** One frame on from `now` towards `want`, the same on a screen of 60 and of 120 frames. Back is calmer than away. */
export const nextSize = (now: number, want: number, ms: number): number => now + (want - now) * (1 - Math.exp(-ms / (want > now ? 110 : 190)));

/**
 * The athlete's menu (the coach's phone bar has `shrinkOnScroll`): it follows the speed of the page itself, every frame a bit,
 * instead of jumping between two sizes. When the page slows down it has already grown back.
 */
export function followScroll(nav: HTMLElement, pages: string): () => void {
  const row = nav.querySelector<HTMLElement>(".row")!;
  let y = 0, seen = 0, size = 0, speed = 0, at = 0, of: Element | null = null, lastEvent = 0, frame = 0;
  const step = (now: number) => {
    const ms = Math.min(50, Math.max(1, now - at));
    at = now;
    speed += ((y - seen) / ms - speed) * (1 - Math.exp(-ms / 60)); // one late frame is no change of speed
    seen = y;
    size = nextSize(size, wanted(speed), ms);
    if (size < 0.002 && now - lastEvent > 120) { size = speed = 0; frame = 0; row.style.transform = ""; return; }
    row.style.transform = `translate3d(0,${(size * DROP).toFixed(2)}px,0) scale(${(1 - size * LESS).toFixed(4)})`;
    frame = requestAnimationFrame(step);
  };
  const on = (e: Event) => {
    const el = e.target;
    if (!(el instanceof Element && el.matches(pages) && nav.parentElement?.contains(el) && !el.closest(".n-ghost")) || reducedMotion()) return;
    y = el.scrollTop;
    lastEvent = performance.now();
    if (el !== of || !frame) { of = el; seen = y; } // another page, or the first move: no speed yet
    if (!frame) { at = lastEvent; frame = requestAnimationFrame(step); }
  };
  document.addEventListener("scroll", on, { capture: true, passive: true });
  return () => { document.removeEventListener("scroll", on, true); cancelAnimationFrame(frame); row.style.transform = ""; };
}
