import { LOCALE, T } from "../../../lib/i18n";
import { useMemo, useState } from "react";
import { removeWeighIn, saveWeighIn } from "../../../lib/data/athleteData";
import { meetCountdown } from "../../../lib/data/meets";
import { addDays, kgText, parseNum, shortDate, signed } from "../../../lib/nutrition/calc";
import { avg7, classOutlook, firstPeriod, monthlyAverages, periodDays, periodText, periodsFor, trendSeries, weeklyAverages, weeklyRate, type Period, type TrainingBlock, type Weigh } from "../../../lib/nutrition/weight";
import { Empty, I, Num, Seg, Sheet, SheetHead, Tile, TrendChart, type Mark } from "../nutrition/ui";

/**
 * Bodyweight, the same in Training and in Nutrition: every weigh-in as a dot, the 7-day average
 * as the line that counts, the averages per week and month, and the list to correct a day.
 */
export type WeightData = {
  athleteId: string; today: string; weights: Weigh[];
  classLimit: number | null; className: string; meet: { name: string; date: string } | null;
  goal: { kg?: number | null; by?: string | null } | null; // from the nutrition plan
  startsOn: number; // first day of the training week
  blocks: TrainingBlock[];
  say: (text: string, undo?: () => void) => void;
};

/** Weight as a line, not as a number to worry about: the 7-day average leads everywhere. */
export function WeightView({ w: n }: { w: WeightData }) {
  const { weights: w, classLimit, className, meet, goal } = n, [picked, setRange] = useState<Period | null>(null), [weigh, setWeigh] = useState<string | null>(null), [per, setPer] = useState<"week" | "month">("week"), [all, setAll] = useState(false);
  const now = w.length ? avg7(w, n.today) ?? avg7(w, w[w.length - 1].date) : null, rate = weeklyRate(w, n.today);
  const periods = periodsFor(n), range = picked && periods.some(([p]) => p === picked) ? picked : firstPeriod(w, n), { from, to } = periodDays(range, w, n), points = useMemo(() => trendSeries(w, from, to, n.today), [w, from, to, n.today]);
  const marks: Mark[] = [...(classLimit ? [{ value: classLimit, label: `${className}`, strong: true }] : []), ...(goal?.kg && goal.kg !== classLimit ? [{ value: +goal.kg, label: T`Goal ${kgText(+goal.kg)}` }] : [])];
  const rows = (per === "week" ? weeklyAverages(w, n.startsOn) : monthlyAverages(w)).reverse(), look = meet && classLimit ? classOutlook(w, classLimit, meet.date, n.today) : null, today = w.find((x) => x.date === n.today);
  if (!w.length) return <><Empty ic="scale" tone="blue" title={T("No weigh-ins yet")}><p>{T("Weigh a few mornings a week. One number says little, the average says a lot.")}</p></Empty><WeighCard w={n} /></>;
  return <>
    <div className="nu-hero n-between n-num" style={{ marginTop: 12, alignItems: "flex-end" }}>
      <div><div className="n-big" style={{ fontSize: 40 }}>{now == null ? "—" : kgText(now)} <small style={{ fontSize: 17, fontWeight: 500 }}>kg</small></div><span className="n-s">{T`7-day average${today ? T`, ${kgText(today.kg)} today` : ""}`}</span></div>
      <div style={{ textAlign: "right" }}><b style={{ fontWeight: 600 }}>{rate == null || now == null ? "" : `${signed((rate / now) * 100)}%`}</b><br /><span className="n-s">{rate == null ? T("Trend after 2 weeks") : T("a week")}</span></div>
    </div>
    <TrendChart zoom={range} points={points} marks={marks} fmt={(v) => `${kgText(v)} kg`} />
    <Seg label={T("Period")} value={range} options={periods} onPick={setRange} style={{ margin: "14px 0 12px" }} />
    <p className="n-s n-num" style={{ minHeight: 19, marginBottom: 14 }}>{periodText(range, w, n)}</p>
    <WeighCard w={n} />

    {(classLimit || goal?.kg) && now != null && <div className="n-sec"><div className="n-head"><h2>{look ? meet!.name : T("Where you stand")}</h2>{look && <span className="n-s n-num">{meetCountdown(meet!, n.today)}</span>}</div>
      <div className="n-two n-num">
        {classLimit && <div className="n-tot c-blue" style={goal?.kg && +goal.kg !== classLimit ? undefined : { gridColumn: "1 / -1" }}><span className="n-s">{T`Class ${className}`}</span><b>{kgText(Math.abs(now - classLimit))} <small>kg {now > classLimit ? T("over") : T("under")}</small></b></div>}
        {goal?.kg && +goal.kg !== classLimit && <div className="n-tot c-violet"><span className="n-s">{T`Goal ${kgText(+goal.kg)} kg${goal.by ? `, ${shortDate(goal.by)}` : ""}`}</span><b>{Math.abs(now - +goal.kg) < 0.05 ? T("Reached") : <>{kgText(Math.abs(now - +goal.kg))} <small>{T("kg to go")}</small></>}</b></div>}
      </div>
      {look && <p className="n-cue n-num" style={{ marginTop: 12, marginBottom: 0 }}>{look.pace === "in" ? T("Your average is inside your class. Nothing to change for the scale.")
        : look.pace === "ontrack" ? T`At this pace your average is inside your class in ${look.reach == null || look.reach < 1.5 ? T("about a week") : T`about ${Math.round(look.reach)} weeks`}. No need to go faster.`
        : look.pace === "steady" ? T`About ${kgText(Math.abs(look.neededRate!), 2)}% of your weight a week brings you to the limit by the meet. That is a calm pace.`
        : T("This gap is bigger than a calm pace allows. Talk with your coach about the class for this meet, don't try to close it on your own.")}</p>}</div>}

    <div className="n-sec"><div className="n-head"><h2>{T("Averages")}</h2><Seg label={T("Per")} value={per} options={[["week", T("Week")], ["month", T("Month")]]} onPick={setPer} style={{ width: 160 }} /></div>
      <table className="nu-table n-num"><thead><tr><th>{per === "week" ? T("Week") : T("Month")}</th><th>{T("Average")}</th><th>{T("Change")}</th></tr></thead><tbody>{rows.slice(0, all ? undefined : 6).map((b) => <tr key={b.key}><td>{b.label}<br /><span className="n-s">{T`${b.count} weigh-in${b.count === 1 ? "" : "s"}`}</span></td><td><b style={{ fontWeight: 600 }}>{kgText(b.avg)}</b></td><td className="n-2">{b.change == null ? "" : signed(b.change)}</td></tr>)}</tbody></table>
      {rows.length > 6 && <button className="n-link" onClick={() => setAll(!all)}>{all ? T("Show less") : T("Show all")}</button>}</div>
    <History weights={w} onOpen={setWeigh} />
    {weigh && <WeighSheet w={n} date={weigh} onClose={() => setWeigh(null)} />}
  </>;
}
function History({ weights, onOpen }: { weights: Weigh[]; onOpen: (d: string) => void }) {
  const [open, setOpen] = useState(false), rows = [...weights].reverse();
  return <div className="n-sec"><button className="n-row" aria-expanded={open} onClick={() => setOpen(!open)}><span className="t"><b>{T("All weigh-ins")}</b><span className="n-s">{T`${rows.length}, tap one to see it`}</span></span><I n="down" cls="go" /></button>
    {open && rows.map((x) => <button key={x.date} className="n-row sm n-num" onClick={() => onOpen(x.date)}><span className="t"><b>{shortDate(x.date)}</b>{x.at && <span className="n-s">{new Date(x.at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}</span>}</span><span className="v">{kgText(x.kg)} kg</span></button>)}</div>;
}

const clock = (at?: number) => (at ? new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }) : "");
/** A day that is weighed is done, and closed: it only opens again with Edit Weigh-In. */
const Weighed = ({ x, today }: { x: Weigh; today: string }) => (
  <div className="n-row box nu-weighed n-num"><Tile n="scale" tone="blue" /><span className="t"><b>{kgText(x.kg)} kg</b><span className="n-s">{x.date === today ? T("Today") : shortDate(x.date)}{x.at ? `, ${clock(x.at)}` : ""}</span></span><span className="nu-state"><I n="lock" sm />{T("Completed")}</span></div>
);

/** Today's weigh-in: one card for the dashboard of Training and for the weight page of Training and Nutrition. */
export function WeighCard({ w: n }: { w: WeightData }) {
  const today = n.weights.find((x) => x.date === n.today), last = [...n.weights].reverse().find((x) => x.date < n.today), [kg, setKg] = useState<number | null>(null), [sheet, setSheet] = useState<"edit" | "log" | null>(null), [sure, setSure] = useState(false);
  const ok = kg != null && kg >= 30 && kg <= 300, jump = ok && last && Math.abs(kg - last.kg) > 4;
  const log = () => { if (!ok) return; if (jump && !sure) { setSure(true); return; } if (saveWeighIn(n.athleteId, n.today, Math.round(kg * 100) / 100)) { setKg(null); setSure(false); n.say(T`${kgText(kg)} kg saved`); } };
  return <div className="nu-weigh">
    {today ? <><Weighed x={today} today={n.today} /><button className="n-btn q" onClick={() => setSheet("edit")}><I n="edit" sm />{T("Edit Weigh-In")}</button></>
      : <><form onSubmit={(e) => { e.preventDefault(); log(); }}><span className="nu-num nu-numbox"><WeighField value={kg} onValue={(v) => { setKg(v); setSure(false); }} /><span className="u">kg</span></span><button className="n-btn" disabled={!ok}>{sure ? T("Yes, log") : T("Log")}</button></form>
        {sure && jump && <p className="nu-warn" role="alert">{T`That is ${kgText(Math.abs(kg - last.kg))} kg ${kg > last.kg ? T("more") : T("less")} than last time. Is it right?`}</p>}
        {kg != null && !ok && (kg > 300 || String(kg).length > 1) && <p className="nu-warn">{T("Weight has to be between 30 and 300 kg.")}</p>}</>}
    <button className="n-link" onClick={() => setSheet("log")}>{T("Log another day")}</button>
    {sheet && <WeighSheet w={n} date={sheet === "edit" ? n.today : addDays(n.today, -1)} edit={sheet === "edit"} onClose={() => setSheet(null)} />}
  </div>;
}
function WeighField({ value, onValue }: { value: number | null; onValue: (n: number | null) => void }) {
  const [text, setText] = useState("");
  return <input className="n-field n-num" inputMode="decimal" autoComplete="off" enterKeyHint="done" aria-label={T("Today's weight")} placeholder={T("Today's weight")} value={value == null && !/[.,]$/.test(text) ? "" : text} onChange={(e) => { const t = e.target.value.replace(/[^\d.,]/g, ""); setText(t); onValue(parseNum(t)); }} />;
}

/** A weigh-in, for today or an earlier day. A day that has one is shown closed; `edit` opens it to correct it. */
export function WeighSheet({ w: n, date: start, edit, onClose }: { w: WeightData; date: string; edit?: boolean; onClose: () => void }) {
  const [date, setDate] = useState(start > n.today ? n.today : start), had = n.weights.find((w) => w.date === date), [editing, setEditing] = useState(!!edit);
  const timeOf = (d: string) => { const x = n.weights.find((w) => w.date === d); return x?.at ? new Date(x.at).toTimeString().slice(0, 5) : d === n.today ? new Date().toTimeString().slice(0, 5) : "07:00"; };
  const last = [...n.weights].reverse().find((w) => w.date < date), [kg, setKg] = useState<number | null>(had?.kg ?? null), [time, setTime] = useState(timeOf(date));
  const ok = kg != null && kg >= 30 && kg <= 300, jump = ok && last && Math.abs(kg - last.kg) > 4, changed = !had || (ok && Math.abs(kg - had.kg) > 0.004) || time !== timeOf(date);
  const save = () => { if (kg != null && saveWeighIn(n.athleteId, date, Math.round(kg * 100) / 100, Math.min(Date.now(), Date.parse(`${date}T${time}:00`)))) n.say(had ? T`Corrected to ${kgText(kg)} kg` : T`${kgText(kg)} kg saved`); };
  const day = <label><span className="n-label">{had ? T("Another day") : T("Day")}</span><input type="date" className="n-field" max={n.today} value={date} onChange={(e) => { const d = e.target.value; if (!d || d > n.today) return; setDate(d); setTime(timeOf(d)); setKg(n.weights.find((w) => w.date === d)?.kg ?? (had ? null : kg)); }} /></label>;
  return (
    <Sheet label={T("Weight")} onClose={onClose}>{(close) => had && !editing ? <>
      <SheetHead title={T("Weigh-in")} sub={T("Done for this day")} onClose={() => close()} />
      <div style={{ marginTop: 14 }}><Weighed x={had} today={n.today} /></div>
      {day}
      <button className="n-btn q" style={{ marginTop: 18 }} onClick={() => setEditing(true)}><I n="edit" sm />{T("Edit Weigh-In")}</button>
    </> : <>
      <SheetHead title={had ? T("Edit weigh-in") : T("Log weight")} sub={had ? T`${shortDate(date)}, now ${kgText(had.kg)} kg` : last ? T`Last time ${kgText(last.kg)} kg, ${shortDate(last.date)}` : T("Best in the morning, before breakfast")} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok && changed) close(save); }}>
        <div style={{ marginTop: 14 }}><Num key={date} big label={T("Weight")} unit="kg" value={kg} onValue={setKg} autoFocus placeholder={last ? kgText(last.kg) : "0,0"} /></div>
        <div className={had ? undefined : "n-two"}>{!had && day}<label><span className="n-label">{T("Time")}</span><input type="time" className="n-field" value={time} onChange={(e) => setTime(e.target.value || time)} /></label></div>
        {jump && <p className="nu-warn">{T`That is ${kgText(Math.abs(kg! - last!.kg))} kg ${kg! > last!.kg ? T("more") : T("less")} than last time. Is it right?`}</p>}
        {kg != null && !ok && kg > 25 && <p className="nu-warn">{T("Weight has to be between 30 and 300 kg.")}</p>}
        <button className="n-btn" style={{ marginTop: 18 }} disabled={!ok || !changed}>{!had ? T("Save") : ok && changed && Math.abs(kg - had.kg) > 0.004 ? T`Confirm: ${kgText(had.kg)} becomes ${kgText(kg)} kg` : T("Confirm correction")}</button>
      </form>
      {had && <button className="n-quiet n-bad" onClick={() => close(() => { removeWeighIn(n.athleteId, date); n.say(T("Weigh-in removed"), () => saveWeighIn(n.athleteId, had.date, had.kg, had.at)); })}>{T("Remove this weigh-in")}</button>}
    </>}</Sheet>
  );
}
