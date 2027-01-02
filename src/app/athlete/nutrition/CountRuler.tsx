import { T } from "../../../lib/i18n";
import { useEffect, useLayoutEffect, useRef } from "react";
import { countAt, countText, NUMBERED, placeOf, STOPS, stepCount } from "../../../lib/nutrition/count";
import { reducedMotion } from "../motion";
import { NEEDLE } from "../slider";
import { appPoint, appRect } from "../upright";

/** The long lines are the numbers that can be chosen; between the wide ones a short line. */
const LINES = STOPS.flatMap(([, p], i) => { const next = STOPS[i + 1]; return [{ p, stop: true }, ...(next && next[1] - p > 0.05 ? [{ p: (p + next[1]) / 2, stop: false }] : [])]; });

/**
 * The ruler of Training (slider.ts, same look), for how many servings: not even, see count.ts. It sits in the sheet itself, and the
 * number can also come from outside (typed, a chip, − and +): then the needle goes there.
 */
export function CountRuler({ count, onCount, label, fine }: { count: number; onCount: (n: number) => void; /** what is counted, for a screen reader */ label: string; fine?: boolean }) {
  const box = useRef<HTMLDivElement>(null), held = useRef(-1), last = useRef(count), m = useRef({ shown: placeOf(1), want: placeOf(1), frame: 0, t: 0, width: 0 }).current;
  const draw = () => {
    const el = box.current; if (!el) return;
    el.querySelector<HTMLElement>(".needle")!.style.transform = `translateX(${m.shown * m.width}px)`;
    el.querySelectorAll<HTMLElement>(".ticks i").forEach((i, k) => { const up = Math.max(0, 1 - Math.abs(LINES[k].p - m.shown) / 0.56); i.style.transform = `scaleY(${(LINES[k].stop ? 0.24 : 0.16) + (LINES[k].stop ? 0.76 : 0.6) * up})`; i.style.opacity = String(Math.min(1, 0.3 + 2 * up)); });
  };
  const move = (t: number) => { const dt = Math.min(50, t - m.t); m.t = t; m.shown += (m.want - m.shown) * (1 - Math.exp(-dt / 48)); if (Math.abs(m.want - m.shown) < 0.0004) { m.shown = m.want; m.frame = 0; } else m.frame = requestAnimationFrame(move); draw(); };
  const go = (to: number) => { m.want = to; if (reducedMotion()) { m.shown = to; draw(); } else if (!m.frame) { m.t = performance.now(); m.frame = requestAnimationFrame(move); } };
  useLayoutEffect(() => {
    const t = box.current!.querySelector<HTMLElement>(".ticks")!, read = () => { if (t.offsetWidth) { m.width = t.offsetWidth; draw(); } }; read();
    const ro = new ResizeObserver(read); ro.observe(t); return () => { ro.disconnect(); cancelAnimationFrame(m.frame); m.frame = 0; };
  }, []);
  useEffect(() => { if (held.current === -1) go(placeOf(count)); }, [count]);
  const say = (n: number) => { if (n === last.current) return; last.current = n; try { navigator.vibrate?.(5); } catch { /* not supported */ } onCount(n); };
  last.current = count;
  const drag = (e: React.PointerEvent) => {
    const r = appRect(box.current!.querySelector(".ticks")!), at = countAt(Math.max(0, Math.min(1, (appPoint(e.nativeEvent).x - r.left) / r.width)));
    say(at.count); go(placeOf(at.count) + 4 * at.off ** 3 * at.gap); // stays near a number, then lets go to the next one
  };
  const drop = (e: React.PointerEvent) => { if (e.pointerId !== held.current) return; held.current = -1; box.current?.classList.remove("held"); go(placeOf(last.current)); };
  return (
    <div ref={box} className="n-ruler nu-count n-num" role="slider" tabIndex={0} aria-label={T`How many, ${label}`} aria-valuemin={STOPS[0][0]} aria-valuemax={30} aria-valuenow={Math.min(30, count)} aria-valuetext={`${countText(count)} × ${label}`}
      onPointerDown={(e) => { if (held.current !== -1 || e.button > 0) return; held.current = e.pointerId; (document.activeElement as HTMLElement | null)?.matches?.("input") && (document.activeElement as HTMLElement).blur(); try { box.current!.setPointerCapture(e.pointerId); } catch { /* gone already */ } box.current!.classList.add("held"); drag(e); }}
      onPointerMove={(e) => { if (e.pointerId === held.current) drag(e); }} onPointerUp={drop} onPointerCancel={drop}
      onKeyDown={(e) => { const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (way) { e.preventDefault(); onCount(stepCount(count, way as 1 | -1, fine)); } }}>
      <div className="ticks">{LINES.map((l) => <i key={l.p} className={l.stop ? "v" : ""} style={{ left: `${l.p * 100}%` }} />)}</div>
      <div className="needle"><span dangerouslySetInnerHTML={{ __html: NEEDLE }} /><b>{countText(count)}</b></div>
      <div className="nums">{NUMBERED.map((n) => <span key={n} style={{ left: `${placeOf(n) * 100}%` }}>{n}</span>)}</div>
    </div>
  );
}
