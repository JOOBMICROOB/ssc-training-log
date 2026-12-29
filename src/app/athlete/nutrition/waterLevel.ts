import { reducedMotion } from "../motion";

/**
 * The water in the button, drawn as ONE shape (surface and body together): no masks, no layers that
 * grow from nothing, which iPhones draw blurred or with a seam. The level flows to where it has to
 * be; a tap adds to the movement that is there, so tapping on never makes it jump. At rest nothing runs.
 */
export type Water = { to: (part: number) => void; stir: (much?: number) => void; draw: () => void; stop: () => void };

const LONG = 92, HIGH = 4.5; // px: from wave to wave, and the most it can rise

/** How full the button is. Without a target every glass still raises it, a little less each time: it never says "enough". */
export const waterPart = (ml: number, goal: number) => (goal > 0 ? Math.min(1, ml / goal) : 0.1 + 0.8 * (1 - Math.exp(-ml / 1500)));

/** The outline: `side` is where the ground is, as the page may be turned back (upright.ts). */
export function waterPath(w: number, h: number, part: number, high: number, phase: number, side: "down" | "left" | "right" = "down"): string {
  const along = side === "down" ? w : h, deep = side === "down" ? h : w, level = Math.max(0, Math.min(1, part)) * deep;
  if (level <= 0) return "";
  const a = Math.min(high, level / 2), n = Math.max(2, Math.ceil(along / 6)), at = (s: number, up: number) => {
    const x = side === "down" ? s : side === "left" ? up : w - up, y = side === "down" ? h - up : s;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  let d = `M${at(0, 0)}`;
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * along, t = (s / LONG) * Math.PI * 2;
    d += `L${at(s, level + (a > 0.05 ? a * (0.7 * Math.sin(t + phase) + 0.3 * Math.sin(t * 1.7 - phase * 1.3)) : 0))}`;
  }
  return `${d}L${at(along, 0)}Z`;
}

export function waterIn(box: HTMLElement, path: SVGPathElement, start: number): Water {
  let level = start, goal = start, high = 0, phase = 0, id = 0, last = 0;
  const draw = () => {
    const c = document.documentElement.classList;
    path.setAttribute("d", waterPath(box.clientWidth, box.clientHeight, level, high, phase, c.contains("turn-l") ? "left" : c.contains("turn-r") ? "right" : "down"));
  };
  const step = (now: number) => {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    level += (goal - level) * (1 - Math.exp(-dt * 5));
    high *= Math.exp(-dt * 1.5);
    phase += dt * 6;
    const rest = Math.abs(goal - level) < 0.002 && high < 0.12;
    if (rest) { level = goal; high = 0; }
    draw();
    id = rest ? 0 : requestAnimationFrame(step);
  };
  const run = () => {
    if (reducedMotion()) { level = goal; high = 0; draw(); return; }
    if (id && performance.now() - last > 400) { cancelAnimationFrame(id); id = 0; } // the phone dropped it while the app was away
    if (!id) { last = performance.now(); id = requestAnimationFrame(step); }
  };
  draw();
  return {
    to: (part) => { if (part !== goal) { goal = part; run(); } },
    stir: (much = 3) => { high = Math.min(HIGH, high + much); run(); },
    draw,
    stop: () => { cancelAnimationFrame(id); id = 0; },
  };
}
