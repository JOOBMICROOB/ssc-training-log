import { LOCALE, T } from "../../../lib/i18n";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { icon, type IconName } from "../icons";
import { parseNum } from "../../../lib/nutrition/calc";
import { reducedMotion, riseIn } from "../motion";
import { appPoint, appRect } from "../upright";
import { watchKeyboard } from "./keyboard";
import { trendPaths } from "../../../lib/nutrition/weight";
import { isVerified } from "../../../lib/nutrition/foods";

/** Small building blocks in the app's own look (look.css). */
export const I = ({ n, sm, cls = "" }: { n: IconName; sm?: boolean; cls?: string }) => <span className="nu-ic" dangerouslySetInnerHTML={{ __html: icon(n, `${sm ? "sm" : ""} ${cls}`) }} />;

/** An icon in a tile of its own colour. */
export type Tone = "green" | "blue" | "gold" | "violet" | "cyan" | "coral";
export const Tile = ({ n, tone }: { n: IconName; tone: Tone }) => <span className={`c-ic c-${tone}`}><I n={n} /></span>;

/** Each meal its own icon and colour, for athlete and coach; a meal someone made up gets the plate. */
const MEAL_LOOK: Record<string, [IconName, Tone]> = { breakfast: ["rise", "gold"], snack_am: ["apple", "coral"], lunch: ["sun", "green"], snack_pm: ["apple", "coral"], snack_pre: ["bar", "blue"], dinner: ["moon", "violet"], snack_late: ["apple", "coral"], snacks: ["apple", "coral"] };
export const mealLook = (id: string): [IconName, Tone] => MEAL_LOOK[id] ?? ["food", "blue"];

/** The small check next to a product of which a coach held the values next to the label. */
export const Verified = ({ f, text }: { f?: Parameters<typeof isVerified>[0]; text?: boolean }) => (isVerified(f) ? <span className="n-ver" role="img" aria-label={T("Verified Product")} title={T("Verified Product")}><i><I n="check" /></i>{text && T("Verified Product")}</span> : null);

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
    setTimeout(() => { onClose(); then?.(); }, reducedMotion() ? 0 : 230);
  };
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const all = document.querySelectorAll("[data-nu-sheet]"); // only the top one
      if (all[all.length - 1] === box.current) close();
    };
    watchKeyboard();
    if (!full) riseIn(box.current);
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
  <div className="n-head" style={{ alignItems: "flex-start" }}><div style={{ minWidth: 0, flex: 1 }}><h2>{title}</h2>{sub && <p className="n-s">{sub}</p>}</div>{extra}<button className="n-round" aria-label={T("Close")} onClick={onClose}><I n="x" /></button></div>
);
export function Seg<T extends string>({ value, options, onPick, label, style }: { value: T; options: [T, string][]; onPick: (v: T) => void; label: string; style?: CSSProperties }) {
  return <div className="n-seg" role="group" aria-label={label} style={style}>{options.map(([v, t]) => <button key={v} type="button" className={v === value ? "on" : ""} aria-pressed={v === value} onClick={() => onPick(v)}>{t}</button>)}</div>;
}
export const Empty = ({ ic, title, children, tone = "blue" }: { ic: IconName; title: string; children?: ReactNode; tone?: Tone }) => <div className="n-empty"><span className={`n-round nu-em c-${tone}`}><I n={ic} /></span><h2>{title}</h2>{children}</div>;

/** A number field that takes comma or point and only reports real numbers. */
export function Num({ value, onValue, label, unit, placeholder, big, autoFocus, bad, onDone }: { value: number | null; onValue: (n: number | null) => void; label: string; unit?: string; placeholder?: string; big?: boolean; autoFocus?: boolean; bad?: boolean; /** the field was left */ onDone?: () => void }) {
  const show = (n: number | null) => (n == null || Number.isNaN(n) ? "" : String(Math.round(n * 100) / 100).replace(".", ","));
  const [text, setText] = useState(show(value)), typing = useRef(false), id = useId();
  useEffect(() => { if (!typing.current || parseNum(text) !== value) if (!(typing.current && value == null)) setText(show(value)); }, [value]);
  return (
    <label className={big ? "nu-num big" : "nu-num"} htmlFor={id}>
      {!big && <span className="n-label">{label}</span>}
      <span className={`nu-numbox${bad ? " bad" : ""}`}>
        <input id={id} className="n-field n-num" inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={bad} autoFocus={autoFocus} placeholder={placeholder} value={text}
          onFocus={(e) => { typing.current = true; e.currentTarget.select(); }} onBlur={() => { typing.current = false; setText(show(value)); onDone?.(); }}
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
  return u ? createPortal(<div key={u.id} className="nu-undo" role="status"><span>{u.text}</span>{u.undo && <button onClick={() => { u.undo!(); onGone(); }}>{T("Undo")}</button>}</div>, document.body) : null;
}

/* ----------------------------------------------------------------- charts --- */
const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(340);
  useEffect(() => { const el = ref.current; if (!el) return; const read = () => setW(Math.max(220, el.clientWidth)); read(); const ro = new ResizeObserver(read); ro.observe(el); return () => ro.disconnect(); }, []);
  return [ref, w] as const;
};
const short = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
const niceStep = (span: number, n: number) => { const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!; };
export const niceTicks = (lo: number, hi: number, n = 3) => { const s = niceStep(Math.max(hi - lo, 0.1), n), out: number[] = []; for (let v = Math.ceil(lo / s) * s; v <= hi + 1e-9; v += s) out.push(Math.round(v * 100) / 100); return out; };

/** Follow a finger or the mouse: which of `n` points is nearest. */
function useScrub(n: number, left: number, width: number) {
  const [at, setAt] = useState<number | null>(null);
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = appRect(e.currentTarget), x = ((appPoint(e).x - r.left) / r.width) * (left + width + 4) - left; setAt(Math.max(0, Math.min(n - 1, n < 2 ? 0 : Math.round((x / width) * (n - 1))))); };
  return { at: at != null && at < n ? at : null, on: { onPointerDown: move, onPointerMove: move, onPointerLeave: () => setAt(null), onPointerCancel: () => setAt(null) } };
}

/** Drawn again only when `by` changes, so following a finger moves nothing but the cross and the dot. */
const Once = ({ by, draw }: { by: unknown[]; draw: () => ReactNode }) => useMemo(draw, by);
export type Mark = { value: number; label: string; strong?: boolean };
/** Daily weigh-ins as quiet dots, the 7-day average as the line that counts. */
export function TrendChart({ points, marks = [], fmt, height = 190, zoom }: { points: { date: string; trend: number | null; kg: number | null; est?: boolean }[]; marks?: Mark[]; fmt: (n: number) => string; height?: number; /** the chosen period: another one comes in softly */ zoom?: string }) {
  const [ref, w] = useWidth(), L = 38, W = w - L - 6, TOP = 12, H = height - TOP - 24;
  const vals = points.flatMap((p) => [p.trend, p.kg]).filter((v): v is number => v != null);
  const s = useScrub(points.length, L, W);
  if (!vals.length) return <div ref={ref} className="nu-chart nu-none" style={{ height: height + 28, display: "grid", placeItems: "center" }}>{T("No weigh-ins in this period.")}</div>;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  // A class limit or goal is only drawn in when it is near; far away it would flatten everything.
  const near = marks.filter((m) => m.value > lo - 5 && m.value < hi + 5);
  for (const m of near) { lo = Math.min(lo, m.value); hi = Math.max(hi, m.value); }
  const pad = Math.max(0.4, (hi - lo) * 0.1); lo -= pad; hi += pad;
  const x = (i: number) => L + (points.length < 2 ? W / 2 : (i / (points.length - 1)) * W), y = (v: number) => TOP + ((hi - v) / (hi - lo)) * H;
  // The average is a full line; across a period without weigh-ins it goes on as dashes, so nobody takes it for measured.
  const { d, est } = trendPaths(points, (i, v) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
  const p = s.at != null ? points[s.at] : null;
  // A label sits at the side where the line is furthest away from it.
  const known = vals.length ? points.filter((q) => q.trend != null) : [], third = Math.max(1, Math.ceil(known.length / 4));
  const room = (list: typeof known, v: number) => Math.min(...list.map((q) => Math.min(Math.abs(q.trend! - v), q.kg == null ? 9 : Math.abs(q.kg - v)))), leftSide = (v: number) => !!known.length && room(known.slice(0, third), v) > room(known.slice(-third), v);
  return (
    <div ref={ref} className="nu-chart">
      <div className="nu-tip n-num" aria-hidden={!p}>{p ? <><b>{short(p.date)}</b><span>{p.trend == null ? T("No average") : p.est ? T`About ${fmt(p.trend)}, estimated` : T`Average ${fmt(p.trend)}`}</span><span>{p.kg != null ? T`Scale ${fmt(p.kg)}` : T("Not weighed")}</span></> : <><span className="k"><i className="ln" />{T("7-day average")}</span><span className="k"><i className="dt" />{T("Weigh-in")}</span>{est && <span className="k"><i className="ln est" />{T("Estimated")}</span>}</>}</div>
      <svg viewBox={`0 0 ${w} ${height}`} width={w} height={height} role="img" aria-label={T`Weight from ${short(points[0].date)} to ${short(points[points.length - 1].date)}`} {...s.on}>
        <Once by={[points, zoom, w, height, marks.map((m) => `${m.value}${m.label}`).join()]} draw={() => <g key={zoom} className={zoom ? "in" : undefined}>{niceTicks(lo, hi).map((v) => <g key={v}><line x1={L} x2={w - 6} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 7} y={y(v) + 4} textAnchor="end">{String(v).replace(".", ",")}</text></g>)}
        {near.map((m, i) => { const above = near.some((o, j) => j !== i && Math.abs(y(o.value) - y(m.value)) < 14 && (o.value < m.value || (o.value === m.value && j > i))); return <g key={m.label}><line x1={L} x2={w - 6} y1={y(m.value)} y2={y(m.value)} className={m.strong ? "mark s" : "mark"} /><text x={leftSide(m.value) ? L + 4 : w - 8} y={y(m.value) + (above || i === 0 ? -5 : 14)} textAnchor={leftSide(m.value) ? "start" : "end"} className="ml">{m.label}</text></g>; })}
        {points.map((q, i) => q.kg != null && <circle key={q.date} cx={x(i)} cy={y(q.kg)} r={points.length > 120 ? 1.6 : 2.6} className="dot" style={{ animationDelay: `${Math.round((i / points.length) * 620)}ms` }} />)}
        {est && <path d={est} className="est" />}<path d={d} pathLength={1} className="line" /></g>} />
        {p && <><line x1={0} x2={0} y1={TOP} y2={TOP + H} className="cross" style={{ transform: `translateX(${x(s.at!)}px)` }} />{p.trend != null && <circle r={5} className="hit" style={{ transform: `translate(${x(s.at!)}px, ${y(p.trend)}px)` }} />}</>}
        <text x={L} y={height - 5}>{short(points[0].date)}</text><text x={w - 6} y={height - 5} textAnchor="end">{short(points[points.length - 1].date)}</text>
      </svg>
    </div>
  );
}
/** One bar a day, each with its own target as a small line. Half logged days are pale. */
export type Bar = { key: string; label: string; title: string; value: number; target: number | null; pale?: boolean; note?: string };
export function DayBars({ bars, fmt, unit, height = 150, onPick }: { bars: Bar[]; fmt: (n: number) => string; unit: string; height?: number; onPick?: (key: string) => void }) {
  const [ref, w] = useWidth(), L = 38, W = w - L - 4, TOP = 8, H = height - TOP - 22, s = useScrub(bars.length, L, W);
  const max = Math.max(1, ...bars.flatMap((b) => [b.value, b.target ?? 0])) * 1.06, slot = W / Math.max(1, bars.length), gap = slot > 20 ? 8 : 2, bw = Math.min(34, Math.max(2, slot - gap));
  const cx = (i: number) => L + slot * (i + 0.5), y = (v: number) => TOP + H - (v / max) * H, every = Math.ceil(bars.length / 7);
  const at = s.at == null ? null : Math.min(bars.length - 1, s.at), b = at != null ? bars[at] : null;
  if (!bars.some((q) => q.value > 0 || q.target)) return <div ref={ref} className="nu-none">{T("Nothing logged in this period.")}</div>;
  return (
    <div ref={ref} className="nu-chart">
      <div className="nu-tip n-num" aria-hidden={!b}>{b ? <><b>{b.title}</b><span>{b.value ? `${fmt(b.value)} ${unit}` : T("Nothing logged")}</span>{b.target != null && <span>{T`Target ${fmt(b.target)}`}</span>}{b.note && <span>{b.note}</span>}</> : <><span className="k"><i className="br" />{T("Logged")}</span>{bars.some((q) => q.target != null) && <span className="k"><i className="ln ink" />{T("Target")}</span>}{bars.some((q) => q.pale) && <span className="k"><i className="br pale" />{T("Half logged")}</span>}</>}</div>
      <svg viewBox={`0 0 ${w} ${height}`} width={w} height={height} role="img" aria-label={T`${unit} per day`} {...s.on} onClick={() => b && onPick?.(b.key)}>
        {niceTicks(0, max, 3).map((v) => <g key={v}><line x1={L} x2={w - 4} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 7} y={y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
        {bars.map((q, i) => { const top = y(q.value), h = TOP + H - top, r = Math.min(4, bw / 2, h); return <g key={q.key} opacity={at != null && at !== i ? 0.55 : 1}>
          {q.value > 0 && <path d={`M${cx(i) - bw / 2} ${TOP + H}V${top + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${TOP + H}z`} className={q.pale ? "bar pale" : "bar"} />}
          {q.target != null && <line x1={cx(i) - slot / 2 + (slot > 20 ? 2 : 0)} x2={cx(i) + slot / 2 - (slot > 20 ? 2 : 0)} y1={y(q.target)} y2={y(q.target)} className="tgt" />}
          {i % every === 0 && <text x={cx(i)} y={height - 5} textAnchor="middle">{q.label}</text>}</g>; })}
      </svg>
    </div>
  );
}
/** Label, number against target, and a bar that simply stops when it is full. */
/** Without a goal the bar shows which part of the calories this is (`share`), so it is never an empty line. */
export function MacroLine({ name, value, target, unit = "g", tone, tick, share }: { name: string; value: number; target: number | null; unit?: string; tone?: Tone; tick?: boolean; share?: number }) {
  const pct = target ? Math.min(100, (value / target) * 100) : share ?? 0;
  return <div className={`nu-macro${tone ? ` c-${tone}` : ""}`} data-macro={name}><span><span className="nm">{name}{tick && pct >= 100 && <I n="check" sm />}</span><b className="n-num">{Math.round(value)}{target != null && <small> / {Math.round(target)} {unit}</small>}{target == null && <small> {unit}{share != null && `, ${share}%`}</small>}</b></span><span className="n-track"><i style={{ width: `${pct}%` }} /></span></div>;
}

/** Boxes to tap, more than one is fine: the look of the weekly check-in of Training. */
export function Topics({ names, picked, onPick, label }: { names: string[]; picked: string[]; onPick: (l: string[]) => void; label: string }) {
  return <div className="nx-topics" role="group" aria-label={label}>{names.map((t) => { const on = picked.includes(t); return <button key={t} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => onPick(on ? picked.filter((x) => x !== t) : [...picked, t])}>{T(t)}</button>; })}</div>;
}
