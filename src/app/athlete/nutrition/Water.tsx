import { T } from "../../../lib/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { litres } from "../../../lib/nutrition/calc";
import { waterGoal } from "../../../lib/nutrition/goal";
import { sparks } from "../motion";
import { GoalSheet, Locked } from "./GoalSheet";
import { dayFacts, dayName, useNutri } from "./state";
import { I, Num, Sheet, SheetHead, Tile } from "./ui";
import { waterIn, waterPart, type Water } from "./waterLevel";

const QUICK = [-250, 250, 500];
const GLASS = 250, HARD = 7; // m/s² on top of gravity: a real shake or a brisk walk, not a phone in the hand
/** iPhones only tell a page that they move after the athlete said yes, and only when asked from a tap. */
const askMotion = () => (window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined)?.requestPermission;
const MOTION = "ssc.water.motion";
const choice = () => { try { return localStorage.getItem(MOTION); } catch { return null; } }, motionOn = () => choice() === "1";
let asked = false, heard = false; // heard = this phone tells it without asking

export function useWater(date: string) {
  const n = useNutri(), ml = +(n.data.days.get(date)?.water_ml ?? 0), goal = waterGoal(n.data.plans, n.settings, dayFacts(n, date).target);
  return { ml, goal, reached: goal > 0 && ml >= goal, now: () => +(n.store.get("nutri_days", date)?.water_ml ?? 0), set: (x: number) => n.store.setDay(date, { water_ml: Math.max(0, Math.min(20000, Math.round(x))) }) };
}

/**
 * The water of the day as a button: every tap is a glass and the level rises. The surface is a
 * plain line; it only moves after a tap or when the phone is really moved about (waterLevel.ts).
 * Without a target every glass raises it too, without ever saying that it is enough.
 */
export function WaterButton({ date }: { date: string }) {
  const n = useNutri(), { ml, goal, reached, now, set } = useWater(date), box = useRef<HTMLDivElement>(null), shape = useRef<SVGPathElement>(null), water = useRef<Water | null>(null), [sheet, setSheet] = useState(false), was = useRef(reached);
  const part = waterPart(ml, goal);
  useLayoutEffect(() => {
    const w = (water.current = waterIn(box.current!, shape.current!, part)), again = () => requestAnimationFrame(w.draw), ro = new ResizeObserver(w.draw);
    ro.observe(box.current!); window.addEventListener("resize", again); // another width, or the page that turns
    return () => { w.stop(); ro.disconnect(); window.removeEventListener("resize", again); };
  }, []);
  useLayoutEffect(() => water.current!.to(part), [part]);
  useEffect(() => { if (reached && !was.current) sparks(box.current); was.current = reached; }, [reached]);
  useEffect(() => {
    const on = (e: DeviceMotionEvent) => {
      if (!asked) heard = true;
      if (choice() === "0") return;
      const a = e.acceleration, g = e.accelerationIncludingGravity, len = (v: DeviceMotionEventAcceleration) => Math.hypot(v.x ?? 0, v.y ?? 0, v.z ?? 0);
      if ((a?.x != null ? len(a) : g?.x != null ? Math.abs(len(g) - 9.81) : 0) > HARD) water.current?.stir(1.2);
    };
    window.addEventListener("devicemotion", on); return () => window.removeEventListener("devicemotion", on);
  }, []);
  const add = () => { water.current?.stir(); set(now() + GLASS); if (!asked && motionOn()) { asked = true; void askMotion()?.().catch(() => {}); } };
  const hold = useHold(() => { n.say(""); setSheet(true); });
  const tap = () => { add(); try { if (!localStorage.getItem(HINT)) { localStorage.setItem(HINT, "1"); n.say(T("Hold the water card for more options")); } } catch { /* only a hint */ } };
  return <>
    <div ref={box} className={`nu-wbtn c-cyan${hold.down ? " down" : ""}`} role="group" aria-label={T("Water")} {...hold.on}>
      <svg className="lvl" aria-hidden="true"><path ref={shape} /></svg>
      <button type="button" className="t n-num" aria-label={T`Add ${GLASS} ml of water, now ${litres(ml)}${goal ? ` ${T`of ${litres(goal)}`}` : ""}. Press and hold for the options`} onClick={tap}><b>{goal > 0 ? <>{litres(ml).replace(" L", "")}<small> / {litres(goal)}</small></> : litres(ml)}</b><span className="n-s">{reached ? <><I n="check" sm />{T("Target reached")}</> : <><I n="plus" sm />{GLASS} ml</>}</span></button>
      <button type="button" className="nu-sr" onClick={() => setSheet(true)}>{T("Water options")}</button>
    </div>
    {sheet && <WaterSheet date={date} onClose={() => setSheet(false)} />}
  </>;
}
const HINT = "ssc.water.hold";

/** Letting go after a hold gives a click on whatever is under the finger by then: the edge of the sheet that just opened, which would close it. */
function swallowRelease() {
  const click = (e: Event) => { e.stopPropagation(); e.preventDefault(); }, up = () => setTimeout(() => document.removeEventListener("click", click, true), 60);
  document.addEventListener("click", click, true);
  for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up, { capture: true, once: true });
}
/** Holding for a moment, anywhere on the card. A finger that moves is scrolling, and a tap stays a tap. */
function useHold(open: () => void) {
  const timer = useRef(0), from = useRef<[number, number] | null>(null), [down, setDown] = useState(false);
  const stop = () => { clearTimeout(timer.current); from.current = null; setDown(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return { down, on: {
    onPointerDown: (e: React.PointerEvent) => { if (e.button || !e.isPrimary) return; from.current = [e.clientX, e.clientY]; setDown(true); clearTimeout(timer.current); timer.current = window.setTimeout(() => { stop(); swallowRelease(); open(); }, 480); },
    onPointerMove: (e: React.PointerEvent) => { const f = from.current; if (f && Math.hypot(e.clientX - f[0], e.clientY - f[1]) > 8) stop(); },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop, onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  } };
}

/** Water while logging food: an amount on top of what is there, on the same day and in the same number. */
export function AddWater({ date, onAdded }: { date: string; onAdded: () => void }) {
  const n = useNutri(), { ml, goal, now, set } = useWater(date), [open, setOpen] = useState(false), [v, setV] = useState<number | null>(null), ok = v != null && v > 0 && v <= 5000;
  const add = () => { const x = Math.round(v!); set(now() + x); onAdded(); n.say(T`${x} ml water added`, () => set(now() - x)); };
  return <>
    <button className="n-row sm" onClick={() => { setV(null); setOpen(true); }}><Tile n="drop" tone="cyan" /><span className="t"><b>{T("Add water")}</b><span className="n-s n-num">{litres(ml)}{goal ? ` ${T`of ${litres(goal)}`}` : ""} {dayName(date, n.today).toLowerCase()}</span></span><I n="plus" cls="go" /></button>
    {open && <Sheet label={T("Add water")} onClose={() => setOpen(false)}>{(close) => <>
      <SheetHead title={T("Add water")} sub={`${litres(ml)}${goal ? ` ${T`of ${litres(goal)}`}` : ""} ${dayName(date, n.today).toLowerCase()}`} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(add); }}><div style={{ marginTop: 14 }}><Num big autoFocus label={T("Water to add")} unit="ml" value={v} onValue={setV} placeholder="0" /></div>
        <div className="nu-chips">{[250, 330, 500].map((x) => <button key={x} type="button" className={v === x ? "on" : ""} aria-pressed={v === x} onClick={() => setV(x)}>{x} ml</button>)}</div>
        <button className="n-btn" disabled={!ok}>{T("Add water")}</button></form>
    </>}</Sheet>}
  </>;
}

/** The water of the day: three buttons that count at once, and the total to type in. */
export function WaterSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const n = useNutri(), { ml, goal, reached, now, set } = useWater(date), [v, setV] = useState<number | null>(ml), [moves, setMoves] = useState(motionOn), [aim, setAim] = useState(false);
  useEffect(() => setV(ml), [ml]);
  if (aim) return <GoalSheet onClose={onClose} />;
  const left = goal - ml;
  return (
    <Sheet label={T("Water")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("Water")} sub={dayName(date, n.today)} onClose={() => close()} />
      <div className="nu-wnow c-cyan n-num" role="status"><b>{litres(ml)}</b><span className="n-s">{!goal ? T("today, no target") : reached ? <><I n="check" sm />{T`Target of ${litres(goal)} reached`}</> : T`${litres(left)} to go, target ${litres(goal)}`}</span>
        <span className="n-track" role="img" aria-label={goal ? T`${Math.min(100, Math.round((ml / goal) * 100))}% of the target` : litres(ml)}><i style={{ width: `${waterPart(ml, goal) * 100}%` }} /></span></div>
      <div className="nu-wquick n-num">{QUICK.map((x) => <button key={x} type="button" disabled={x < 0 && ml <= 0} onClick={() => set(now() + x)}>{x < 0 ? "−" : "+"}{Math.abs(x)} ml</button>)}</div>
      <form className="nu-wset" onSubmit={(e) => { e.preventDefault(); close(() => set(v ?? 0)); }}><Num label={T("Total of the day")} unit="ml" value={v} onValue={setV} /><button className="n-btn" disabled={(v ?? 0) === ml || (v ?? 0) > 20000}>{T("Save")}</button></form>
      {n.goalLocked ? <Locked what={T("water goal")} /> : <button type="button" className="n-quiet" onClick={() => setAim(true)}>{goal ? T("Change my water goal") : T("Set a water goal")}</button>}
      {askMotion() && navigator.maxTouchPoints > 0 && (!heard || choice() != null) && <button type="button" className="n-quiet" aria-pressed={moves} onClick={() => { const on = !moves; setMoves(on); try { localStorage.setItem(MOTION, on ? "1" : "0"); } catch { /* only a nicety */ } if (on) { asked = true; void askMotion()!().then((r) => { if (r !== "granted") setMoves(false); }).catch(() => setMoves(false)); } }}>{moves ? T("Water moves with your phone: on") : T("Let the water move with your phone")}</button>}
    </>}</Sheet>
  );
}
