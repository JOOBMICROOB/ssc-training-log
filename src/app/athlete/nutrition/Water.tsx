import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { litres } from "../../../lib/nutrition/calc";
import { waterGoal } from "../../../lib/nutrition/goal";
import { sparks } from "../motion";
import { GoalSheet, Locked } from "./GoalSheet";
import { dayFacts, dayName, useNutri } from "./state";
import { I, Num, Sheet, SheetHead } from "./ui";
import { waterIn, waterPart, type Water } from "./waterLevel";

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
  const { ml, goal, reached, now, set } = useWater(date), box = useRef<HTMLDivElement>(null), shape = useRef<SVGPathElement>(null), water = useRef<Water | null>(null), [sheet, setSheet] = useState(false), was = useRef(reached);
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
  return <>
    <div ref={box} className="nu-wbtn c-cyan" role="group" aria-label="Water">
      <svg className="lvl" aria-hidden="true"><path ref={shape} /></svg>
      <button type="button" className="t n-num" aria-label={`Add ${GLASS} ml of water, now ${litres(ml)}${goal ? ` of ${litres(goal)}` : ""}`} onClick={add}><b>{goal > 0 ? <>{litres(ml).replace(" L", "")}<small> / {litres(goal)}</small></> : litres(ml)}</b><span className="n-s">{reached ? <><I n="check" sm />Target reached</> : <><I n="plus" sm />{GLASS} ml</>}</span></button>
      <button type="button" className="ed" aria-label="Change the amount of water" onClick={() => setSheet(true)}><I n="more" /></button>
    </div>
    {sheet && <WaterSheet date={date} onClose={() => setSheet(false)} />}
  </>;
}

export function WaterSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const n = useNutri(), { ml, goal, set } = useWater(date), [v, setV] = useState<number | null>(ml), [moves, setMoves] = useState(motionOn), [aim, setAim] = useState(false);
  if (aim) return <GoalSheet onClose={onClose} />;
  return (
    <Sheet label="Water" onClose={onClose}>{(close) => <>
      <SheetHead title="Water" sub={goal ? `Target ${litres(goal)}` : undefined} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); close(() => set(v ?? 0)); }}><div style={{ marginTop: 14 }}><Num big label={`Water, ${dayName(date, n.today).toLowerCase()}`} unit="ml" value={v} onValue={setV} /></div>
        <div className="nu-chips">{[-250, 330, 500].map((x) => <button key={x} type="button" disabled={(v ?? 0) + x < 0} onClick={() => setV((v ?? 0) + x)}>{x < 0 ? "−" : "+"} {Math.abs(x)} ml</button>)}</div><button className="n-btn">Save</button></form>
      {n.goalLocked ? <Locked what="water goal" /> : <button type="button" className="n-quiet" onClick={() => setAim(true)}>{goal ? "Change my water goal" : "Set a water goal"}</button>}
      {askMotion() && navigator.maxTouchPoints > 0 && (!heard || choice() != null) && <button type="button" className="n-quiet" aria-pressed={moves} onClick={() => { const on = !moves; setMoves(on); try { localStorage.setItem(MOTION, on ? "1" : "0"); } catch { /* only a nicety */ } if (on) { asked = true; void askMotion()!().then((r) => { if (r !== "granted") setMoves(false); }).catch(() => setMoves(false)); } }}>{moves ? "Water moves with your phone: on" : "Let the water move with your phone"}</button>}
    </>}</Sheet>
  );
}
