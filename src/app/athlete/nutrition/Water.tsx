import { useEffect, useRef, useState, type CSSProperties } from "react";
import { litres } from "../../../lib/nutrition/calc";
import { reducedMotion } from "../motion";
import { dayFacts, dayName, useNutri } from "./state";
import { I, Num, Sheet, SheetHead, sparks } from "./ui";

const GLASS = 250, HARD = 7; // m/s² on top of gravity: a real shake or a brisk walk, not a phone in the hand
/** iPhones only tell a page that they move after the athlete said yes, and only when asked from a tap. */
const askMotion = () => (window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined)?.requestPermission;
const MOTION = "ssc.water.motion";
const choice = () => { try { return localStorage.getItem(MOTION); } catch { return null; } }, motionOn = () => choice() === "1";
let asked = false, heard = false; // heard = this phone tells it without asking

export function useWater(date: string) {
  const n = useNutri(), ml = +(n.data.days.get(date)?.water_ml ?? 0), goal = +(dayFacts(n, date).target?.water ?? 0);
  return { ml, goal, reached: goal > 0 && ml >= goal, now: () => +(n.store.get("nutri_days", date)?.water_ml ?? 0), set: (x: number) => n.store.setDay(date, { water_ml: Math.max(0, Math.min(20000, Math.round(x))) }) };
}

/**
 * The water of the day as a button: every tap is a glass and the level rises. The surface is a
 * plain line; it only ripples after a tap or when the phone is really moved about.
 */
export function WaterButton({ date }: { date: string }) {
  const { ml, goal, reached, now, set } = useWater(date), box = useRef<HTMLDivElement>(null), wave = useRef<HTMLElement>(null), busy = useRef<Animation | null>(null), [sheet, setSheet] = useState(false), was = useRef(reached);
  const ripple = (again = false) => {
    if (!wave.current || reducedMotion() || (!again && busy.current?.playState === "running")) return;
    busy.current?.cancel();
    busy.current = wave.current.animate([{ transform: "translateX(0) scaleY(0)" }, { transform: "translateX(-40px) scaleY(1)", offset: 0.18 }, { transform: "translateX(-168px) scaleY(0)" }], { duration: 2400, easing: "ease-out" });
  };
  useEffect(() => { if (reached && !was.current) sparks(box.current); was.current = reached; }, [reached]);
  useEffect(() => {
    const on = (e: DeviceMotionEvent) => {
      if (!asked) heard = true;
      if (choice() === "0") return;
      const a = e.acceleration, g = e.accelerationIncludingGravity, len = (v: DeviceMotionEventAcceleration) => Math.hypot(v.x ?? 0, v.y ?? 0, v.z ?? 0);
      if ((a?.x != null ? len(a) : g?.x != null ? Math.abs(len(g) - 9.81) : 0) > HARD) ripple();
    };
    window.addEventListener("devicemotion", on); return () => window.removeEventListener("devicemotion", on);
  }, []);
  const add = () => { ripple(true); set(now() + GLASS); if (!asked && motionOn()) { asked = true; void askMotion()?.().catch(() => {}); } };
  return <>
    <div ref={box} className="nu-wbtn c-cyan" role="group" aria-label="Water">
      {goal > 0 && <span className="lvl" aria-hidden="true" style={{ "--p": Math.min(1, ml / goal) } as CSSProperties}><i ref={wave} /></span>}
      <button type="button" className="t n-num" aria-label={`Add ${GLASS} ml of water, now ${litres(ml)}${goal ? ` of ${litres(goal)}` : ""}`} onClick={add}><b>{litres(ml)}{goal > 0 && <small> / {litres(goal)}</small>}</b><span className="n-s">{reached ? <><I n="check" sm />Target reached</> : <><I n="plus" sm />{GLASS} ml</>}</span></button>
      <button type="button" className="ed" aria-label="Change the amount of water" onClick={() => setSheet(true)}><I n="more" /></button>
    </div>
    {sheet && <WaterSheet date={date} onClose={() => setSheet(false)} />}
  </>;
}

export function WaterSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const n = useNutri(), { ml, goal, set } = useWater(date), [v, setV] = useState<number | null>(ml), [moves, setMoves] = useState(motionOn);
  return (
    <Sheet label="Water" onClose={onClose}>{(close) => <>
      <SheetHead title="Water" sub={goal ? `Target ${litres(goal)}` : undefined} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); close(() => set(v ?? 0)); }}><div style={{ marginTop: 14 }}><Num big label={`Water, ${dayName(date, n.today).toLowerCase()}`} unit="ml" value={v} onValue={setV} /></div>
        <div className="nu-chips">{[-250, 330, 500].map((x) => <button key={x} type="button" disabled={(v ?? 0) + x < 0} onClick={() => setV((v ?? 0) + x)}>{x < 0 ? "−" : "+"} {Math.abs(x)} ml</button>)}</div><button className="n-btn">Save</button></form>
      {askMotion() && navigator.maxTouchPoints > 0 && (!heard || choice() != null) && <button type="button" className="n-quiet" aria-pressed={moves} onClick={() => { const on = !moves; setMoves(on); try { localStorage.setItem(MOTION, on ? "1" : "0"); } catch { /* only a nicety */ } if (on) { asked = true; void askMotion()!().then((r) => { if (r !== "granted") setMoves(false); }).catch(() => setMoves(false)); } }}>{moves ? "Water moves with your phone: on" : "Let the water move with your phone"}</button>}
    </>}</Sheet>
  );
}
