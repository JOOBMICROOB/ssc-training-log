import { useState } from "react";
import { removeWeighIn, saveWeighIn } from "../../../lib/data/athleteData";
import { kgText } from "../../../lib/nutrition/calc";
import { shortDate, useNutri } from "./state";
import { Num, Sheet, SheetHead } from "./ui";

/** A weigh-in, for today or an earlier day. Training shows the same number. */
export function WeighSheet({ date: start, onClose }: { date: string; onClose: () => void }) {
  const n = useNutri(), [date, setDate] = useState(start > n.today ? n.today : start), had = n.data.weights.find((w) => w.date === date);
  const last = [...n.data.weights].reverse().find((w) => w.date < date), [kg, setKg] = useState<number | null>(had?.kg ?? null), [time, setTime] = useState(had?.at ? new Date(had.at).toTimeString().slice(0, 5) : date === n.today ? new Date().toTimeString().slice(0, 5) : "07:00");
  const ok = kg != null && kg >= 30 && kg <= 300, jump = ok && last && Math.abs(kg - last.kg) > 4;
  const save = () => { if (kg != null && saveWeighIn(n.athleteId, date, Math.round(kg * 100) / 100, Math.min(Date.now(), Date.parse(`${date}T${time}:00`)))) n.say(`${kgText(kg)} kg saved`); };
  return (
    <Sheet label="Weight" onClose={onClose}>{(close) => <>
      <SheetHead title={had ? "Change weigh-in" : "Log weight"} sub={last ? `Last time ${kgText(last.kg)} kg, ${shortDate(last.date)}` : "Best in the morning, before breakfast"} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(save); }}>
        <div style={{ marginTop: 14 }}><Num key={date} big label="Weight" unit="kg" value={kg} onValue={setKg} autoFocus placeholder={last ? kgText(last.kg) : "0,0"} /></div>
        <div className="n-two"><label><span className="n-label">Day</span><input type="date" className="n-field" max={n.today} value={date} onChange={(e) => { const d = e.target.value; if (!d || d > n.today) return; setDate(d); setKg(n.data.weights.find((w) => w.date === d)?.kg ?? kg); }} /></label><label><span className="n-label">Time</span><input type="time" className="n-field" value={time} onChange={(e) => setTime(e.target.value || time)} /></label></div>
        {jump && <p className="nu-warn">That is {kgText(Math.abs(kg! - last!.kg))} kg {kg! > last!.kg ? "more" : "less"} than last time. Is it right?</p>}
        {kg != null && !ok && kg > 25 && <p className="nu-warn">Weight has to be between 30 and 300 kg.</p>}
        <button className="n-btn" style={{ marginTop: 18 }} disabled={!ok}>Save</button>
      </form>
      {had && <button className="n-quiet n-bad" onClick={() => close(() => { removeWeighIn(n.athleteId, date); n.say("Weigh-in removed", () => saveWeighIn(n.athleteId, had.date, had.kg, Date.now())); })}>Remove this weigh-in</button>}
    </>}</Sheet>
  );
}
