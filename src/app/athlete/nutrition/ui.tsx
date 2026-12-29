import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { icon, type IconName } from "../icons";
import { parseNum } from "../../../lib/nutrition/calc";
import { reducedMotion } from "../motion";
import { appPoint, appRect } from "../upright";

/** Small building blocks in the app's own look (look.css). */
export const I = ({ n, sm, cls = "" }: { n: IconName; sm?: boolean; cls?: string }) => <span className="nu-ic" dangerouslySetInnerHTML={{ __html: icon(n, `${sm ? "sm" : ""} ${cls}`) }} />;

/** An icon in a tile of its own colour. */
export type Tone = "green" | "blue" | "gold" | "violet" | "cyan" | "coral";
export const Tile = ({ n, tone }: { n: IconName; tone: Tone }) => <span className={`c-ic c-${tone}`}><I n={n} /></span>;

/** Each meal its own icon and colour, for athlete and coach; a meal someone made up gets the plate. */
const MEAL_LOOK: Record<string, [IconName, Tone]> = { breakfast: ["rise", "gold"], snack_am: ["apple", "coral"], lunch: ["sun", "green"], snack_pm: ["apple", "coral"], dinner: ["moon", "violet"], snack_late: ["apple", "coral"], snacks: ["apple", "coral"] };
export const mealLook = (id: string): [IconName, Tone] => MEAL_LOOK[id] ?? ["food", "blue"];

/** A few sparks from the middle of `el`: a goal that was just reached. */
export function sparks(el: Element | null) {
  if (!el || reducedMotion() || typeof el.animate !== "function") return;
  const r = appRect(el), box = document.createElement("div");
  box.style.cssText = `position:fixed;left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;z-index:9998;pointer-events:none`;
  box.setAttribute("aria-hidden", "true"); document.body.appendChild(box);
  ["green", "blue", "gold", "violet", "cyan", "coral"].flatMap((c) => [c, c, c]).forEach((c, i, all) => {
    const s = document.createElement("i"), a = (i / all.length) * 2 * Math.PI, far = 54 + ((i * 37) % 48), w = 6 + (i % 3) * 2;
    s.style.cssText = `position:absolute;width:${w}px;height:${i % 2 ? w : w * 1.8}px;border-radius:${i % 2 ? "50%" : "2px"};background:var(--c-${c})`;
    box.appendChild(s);
    s.animate([{ transform: "translate(-50%,-50%) scale(.3)", opacity: 1 }, { transform: `translate(${Math.cos(a) * far}px,${Math.sin(a) * far}px) rotate(${i * 50}deg)`, opacity: 1, offset: 0.55, easing: "ease-in" }, { transform: `translate(${Math.cos(a) * far * 1.1}px,${Math.sin(a) * far + 46}px) rotate(${i * 90}deg) scale(.6)`, opacity: 0 }], { duration: 760, easing: "cubic-bezier(.16,1,.3,1)", fill: "forwards" });
  });
  setTimeout(() => box.remove(), 800);
  try { navigator.vibrate?.(14); } catch { /* not supported */ }
}

/** Opens and closes with a small movement; what is closed can't be reached with the keyboard either. */
export const Fold = ({ open, children }: { open: boolean; children: ReactNode }) => <div className={`nu-fold${open ? " open" : ""}`}><div>{children}</div></div>;
const folds = new Map<string, boolean>(); // stays as it was left while the app is open
export function useFold(key: string, first = true): [boolean, (open: boolean) => void] {
  const [, draw] = useState(0);
  return [folds.get(key) ?? first, (open) => { folds.set(key, open); draw((x) => x + 1); }];
}

/** A number that counts on to its new value. The real value is in the page at once for a screen reader. */
export function Count({ value, fmt }: { value: number; fmt: (n: number) => string }) {
  const [shown, setShown] = useState(value), from = useRef(value);
  useEffect(() => {
    const a = from.current, b = value; from.current = value;
    if (a === b || reducedMotion() || document.hidden) { setShown(b); return; }
    const t0 = performance.now(); let id = 0;
    const step = (t: number) => { const k = Math.min(1, Math.max(0, t - t0) / 420); setShown(k === 1 ? b : a + (b - a) * (1 - (1 - k) ** 3)); if (k < 1) id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(id); setShown(b); };
  }, [value]);
  return <>{fmt(shown)}</>;
}

/** Bottom sheet. `close` passed to the children slides it out before it is removed. */
export function Sheet({ onClose, children, label, full }: { onClose: () => void; children: (close: (then?: () => void) => void) => ReactNode; label: string; full?: boolean }) {
  const [closing, setClosing] = useState(false), done = useRef(false), box = useRef<HTMLDivElement>(null);
  const close = (then?: () => void) => {
    if (done.current) return;
    done.current = true; setClosing(true);
    setTimeout(() => { onClose(); then?.(); }, reducedMotion() ? 0 : 170);
  };
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const all = document.querySelectorAll("[data-nu-sheet]"); // only the top one
      if (all[all.length - 1] === box.current) close();
    };
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); if (!(before instanceof HTMLInputElement)) before?.focus?.({ preventScroll: true }); }; // a field would pop the keyboard up again
  }, []);
  return createPortal(
    full
      ? <div ref={box} data-nu-sheet="" className={`n n-shade nu-full${closing ? " closing" : ""}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>{children(close)}</div>
      : <div ref={box} data-nu-sheet="" className={`n-shade nu-shade${closing ? " closing" : ""}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(e) => { if (e.target === e.currentTarget) close(); }}><div className="n-sheet">{children(close)}</div></div>,
    document.body,
  );
}
export const SheetHead = ({ title, sub, onClose, extra }: { title: string; sub?: ReactNode; onClose: () => void; extra?: ReactNode }) => (
  <div className="n-head" style={{ alignItems: "flex-start" }}><div style={{ minWidth: 0, flex: 1 }}><h2>{title}</h2>{sub && <p className="n-s">{sub}</p>}</div>{extra}<button className="n-round" aria-label="Close" onClick={onClose}><I n="x" /></button></div>
);
export function Seg<T extends string>({ value, options, onPick, label, style }: { value: T; options: [T, string][]; onPick: (v: T) => void; label: string; style?: CSSProperties }) {
  return <div className="n-seg" role="group" aria-label={label} style={style}>{options.map(([v, t]) => <button key={v} type="button" className={v === value ? "on" : ""} aria-pressed={v === value} onClick={() => onPick(v)}>{t}</button>)}</div>;
}
export const Empty = ({ ic, title, children, tone = "blue" }: { ic: IconName; title: string; children?: ReactNode; tone?: Tone }) => <div className="n-empty"><span className={`n-round nu-em c-${tone}`}><I n={ic} /></span><h2>{title}</h2>{children}</div>;

/** A number field that takes comma or point and only reports real numbers. */
export function Num({ value, onValue, label, unit, placeholder, big, autoFocus, optional, bad }: { value: number | null; onValue: (n: number | null) => void; label: string; unit?: string; placeholder?: string; big?: boolean; autoFocus?: boolean; optional?: boolean; bad?: boolean }) {
  const show = (n: number | null) => (n == null || Number.isNaN(n) ? "" : String(Math.round(n * 100) / 100).replace(".", ","));
  const [text, setText] = useState(show(value)), typing = useRef(false), id = useId();
  useEffect(() => { if (!typing.current || parseNum(text) !== value) if (!(typing.current && value == null)) setText(show(value)); }, [value]);
  return (
    <label className={big ? "nu-num big" : "nu-num"} htmlFor={id}>
      {!big && <span className="n-label">{label}{optional && <span className="n-s"> optional</span>}</span>}
      <span className={`nu-numbox${bad ? " bad" : ""}`}>
        <input id={id} className="n-field n-num" inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={bad} autoFocus={autoFocus} placeholder={placeholder} value={text}
          onFocus={(e) => { typing.current = true; e.currentTarget.select(); }} onBlur={() => { typing.current = false; setText(show(value)); }}
          onChange={(e) => { const t = e.target.value.replace(/[^\d.,]/g, ""); setText(t); onValue(parseNum(t)); }} />
        {unit && <span className="u">{unit}</span>}
      </span>
    </label>
  );
}

/** Undo bar at the bottom: adding is one tap, so taking it back has to be one too. */
export type Undo = { text: string; undo?: () => void; id: number };
export function UndoBar({ u, onGone }: { u: Undo | null; onGone: () => void }) {
  useEffect(() => { if (!u) return; const t = setTimeout(onGone, 5000); return () => clearTimeout(t); }, [u?.id]);
  return u ? createPortal(<div key={u.id} className="nu-undo" role="status"><span>{u.text}</span>{u.undo && <button onClick={() => { u.undo!(); onGone(); }}>Undo</button>}</div>, document.body) : null;
}

/* ----------------------------------------------------------------- charts --- */
const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(340);
  useEffect(() => { const el = ref.current; if (!el) return; const read = () => setW(Math.max(220, el.clientWidth)); read(); const ro = new ResizeObserver(read); ro.observe(el); return () => ro.disconnect(); }, []);
  return [ref, w] as const;
};
const short = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const niceStep = (span: number, n: number) => { const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!; };
export const niceTicks = (lo: number, hi: number, n = 3) => { const s = niceStep(Math.max(hi - lo, 0.1), n), out: number[] = []; for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(Math.round(v * 100) / 100); return out; };

/** Follow a finger or the mouse: which of `n` points is nearest. */
function useScrub(n: number, left: number, width: number) {
  const [at, setAt] = useState<number | null>(null);
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = appRect(e.currentTarget), x = ((appPoint(e).x - r.left) / r.width) * (left + width + 4) - left; setAt(Math.max(0, Math.min(n - 1, n < 2 ? 0 : Math.round((x / width) * (n - 1))))); };
  return { at: at != null && at < n ? at : null, on: { onPointerDown: move, onPointerMove: move, onPointerLeave: () => setAt(null), onPointerCancel: () => setAt(null) } };
}

export type Mark = { value: number; label: string; strong?: boolean };
/** Daily weigh-ins as quiet dots, the 7-day average as the line that counts. */
export function TrendChart({ points, marks = [], fmt, height = 190 }: { points: { date: string; trend: number | null; kg: number | null }[]; marks?: Mark[]; fmt: (n: number) => string; height?: number }) {
  const [ref, w] = useWidth(), L = 38, W = w - L - 6, T = 12, H = height - T - 24;
  const vals = points.flatMap((p) => [p.trend, p.kg]).filter((v): v is number => v != null);
  const s = useScrub(points.length, L, W);
  if (!vals.length) return <div ref={ref} />;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  // A class limit or goal is only drawn in when it is near; far away it would flatten everything.
  const near = marks.filter((m) => m.value > lo - 5 && m.value < hi + 5);
  for (const m of near) { lo = Math.min(lo, m.value); hi = Math.max(hi, m.value); }
  const pad = Math.max(0.4, (hi - lo) * 0.1); lo -= pad; hi += pad;
  const x = (i: number) => L + (points.length < 2 ? W / 2 : (i / (points.length - 1)) * W), y = (v: number) => T + ((hi - v) / (hi - lo)) * H;
  // Break the line where nothing was measured for more than a week.
  let d = "", pen = false;
  points.forEach((p, i) => { if (p.trend == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(p.trend).toFixed(1)}`; pen = true; });
  const p = s.at != null ? points[s.at] : null;
  // A label sits at the side where the line is furthest away from it.
  const known = vals.length ? points.filter((q) => q.trend != null) : [], third = Math.max(1, Math.ceil(known.length / 4));
  const room = (list: typeof known, v: number) => Math.min(...list.map((q) => Math.min(Math.abs(q.trend! - v), q.kg == null ? 9 : Math.abs(q.kg - v)))), leftSide = (v: number) => !!known.length && room(known.slice(0, third), v) > room(known.slice(-third), v);
  return (
    <div ref={ref} className="nu-chart">
      <div className="nu-tip n-num" aria-hidden={!p}>{p ? <><b>{short(p.date)}</b><span>{p.trend != null ? `Average ${fmt(p.trend)}` : "No average"}</span><span>{p.kg != null ? `Scale ${fmt(p.kg)}` : "Not weighed"}</span></> : <><span className="k"><i className="ln" />7-day average</span><span className="k"><i className="dt" />Weigh-in</span></>}</div>
      <svg viewBox={`0 0 ${w} ${height}`} width={w} height={height} role="img" aria-label={`Weight from ${short(points[0].date)} to ${short(points[points.length - 1].date)}`} {...s.on}>
        {niceTicks(lo, hi).map((v) => <g key={v}><line x1={L} x2={w - 6} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 7} y={y(v) + 4} textAnchor="end">{String(v).replace(".", ",")}</text></g>)}
        {near.map((m, i) => { const above = near.some((o, j) => j !== i && Math.abs(y(o.value) - y(m.value)) < 14 && (o.value < m.value || (o.value === m.value && j > i))); return <g key={m.label}><line x1={L} x2={w - 6} y1={y(m.value)} y2={y(m.value)} className={m.strong ? "mark s" : "mark"} /><text x={leftSide(m.value) ? L + 4 : w - 8} y={y(m.value) + (above || i === 0 ? -5 : 14)} textAnchor={leftSide(m.value) ? "start" : "end"} className="ml">{m.label}</text></g>; })}
        {points.map((q, i) => q.kg != null && <circle key={q.date} cx={x(i)} cy={y(q.kg)} r={points.length > 120 ? 1.6 : 2.6} className="dot" />)}
        <path d={d} className="line" />
        {p && <><line x1={x(s.at!)} x2={x(s.at!)} y1={T} y2={T + H} className="cross" />{p.trend != null && <circle cx={x(s.at!)} cy={y(p.trend)} r={5} className="hit" />}</>}
        <text x={L} y={height - 5}>{short(points[0].date)}</text><text x={w - 6} y={height - 5} textAnchor="end">{short(points[points.length - 1].date)}</text>
      </svg>
    </div>
  );
}
/** One bar a day, each with its own target as a small line. Half logged days are pale. */
export type Bar = { key: string; label: string; title: string; value: number; target: number | null; pale?: boolean; note?: string };
export function DayBars({ bars, fmt, unit, height = 150, onPick }: { bars: Bar[]; fmt: (n: number) => string; unit: string; height?: number; onPick?: (key: string) => void }) {
  const [ref, w] = useWidth(), L = 38, W = w - L - 4, T = 8, H = height - T - 22, s = useScrub(bars.length, L, W);
  const max = Math.max(1, ...bars.flatMap((b) => [b.value, b.target ?? 0])) * 1.06, slot = W / Math.max(1, bars.length), gap = slot > 20 ? 8 : 2, bw = Math.min(34, Math.max(2, slot - gap));
  const cx = (i: number) => L + slot * (i + 0.5), y = (v: number) => T + H - (v / max) * H, every = Math.ceil(bars.length / 7);
  const at = s.at == null ? null : Math.min(bars.length - 1, s.at), b = at != null ? bars[at] : null;
  if (!bars.some((q) => q.value > 0 || q.target)) return <div ref={ref} className="nu-none">Nothing logged in this period.</div>;
  return (
    <div ref={ref} className="nu-chart">
      <div className="nu-tip n-num" aria-hidden={!b}>{b ? <><b>{b.title}</b><span>{b.value ? `${fmt(b.value)} ${unit}` : "Nothing logged"}</span>{b.target != null && <span>Target {fmt(b.target)}</span>}{b.note && <span>{b.note}</span>}</> : <><span className="k"><i className="br" />Logged</span>{bars.some((q) => q.target != null) && <span className="k"><i className="ln ink" />Target</span>}{bars.some((q) => q.pale) && <span className="k"><i className="br pale" />Half logged</span>}</>}</div>
      <svg viewBox={`0 0 ${w} ${height}`} width={w} height={height} role="img" aria-label={`${unit} per day`} {...s.on} onClick={() => b && onPick?.(b.key)}>
        {niceTicks(0, max, 3).map((v) => <g key={v}><line x1={L} x2={w - 4} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 7} y={y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
        {bars.map((q, i) => { const top = y(q.value), h = T + H - top, r = Math.min(4, bw / 2, h); return <g key={q.key} opacity={at != null && at !== i ? 0.55 : 1}>
          {q.value > 0 && <path d={`M${cx(i) - bw / 2} ${T + H}V${top + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${T + H}z`} className={q.pale ? "bar pale" : "bar"} />}
          {q.target != null && <line x1={cx(i) - slot / 2 + (slot > 20 ? 2 : 0)} x2={cx(i) + slot / 2 - (slot > 20 ? 2 : 0)} y1={y(q.target)} y2={y(q.target)} className="tgt" />}
          {i % every === 0 && <text x={cx(i)} y={height - 5} textAnchor="middle">{q.label}</text>}</g>; })}
      </svg>
    </div>
  );
}
/** Label, number against target, and a bar that simply stops when it is full. */
export function MacroLine({ name, value, target, unit = "g", tone, tick }: { name: string; value: number; target: number | null; unit?: string; tone?: Tone; tick?: boolean }) {
  const pct = target ? Math.min(100, (value / target) * 100) : 0;
  return <div className={`nu-macro${tone ? ` c-${tone}` : ""}`} data-macro={name}><span><span className="nm">{name}{tick && pct >= 100 && <I n="check" sm />}</span><b className="n-num">{Math.round(value)}{target != null && <small> / {Math.round(target)} {unit}</small>}{target == null && <small> {unit}</small>}</b></span><span className="n-track"><i style={{ width: `${pct}%` }} /></span></div>;
}
