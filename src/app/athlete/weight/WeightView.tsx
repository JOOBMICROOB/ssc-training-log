import { useMemo, useState } from "react";
import { removeWeighIn, saveWeighIn } from "../../../lib/data/athleteData";
import { meetCountdown } from "../../../lib/data/meets";
import { addDays, kgText, longDate, shortDate, signed } from "../../../lib/nutrition/calc";
import { avg7, changeOver, classOutlook, monthlyAverages, trendSeries, weeklyAverages, weeklyRate, type Weigh } from "../../../lib/nutrition/weight";
import { Empty, I, Num, Seg, Sheet, SheetHead, TrendChart, type Mark } from "../nutrition/ui";

/**
 * Bodyweight, the same in Training and in Nutrition: every weigh-in as a dot, the 7-day average
 * as the line that counts, the averages per week and month, and the list to correct a day.
 */
export type WeightData = {
  athleteId: string; today: string; weights: Weigh[];
  classLimit: number | null; className: string; meet: { name: string; date: string } | null;
  goal: { kg?: number | null; by?: string | null } | null; // from the nutrition plan
  startsOn: number; // first day of the week
  say: (text: string, undo?: () => void) => void;
};
type Range = "28" | "91" | "182" | "all";

/** Weight as a line, not as a number to worry about: the 7-day average leads everywhere. */
export function WeightView({ w: n }: { w: WeightData }) {
  const { weights: w, classLimit, className, meet, goal } = n, [range, setRange] = useState<Range>("91"), [weigh, setWeigh] = useState<string | null>(null), [per, setPer] = useState<"week" | "month">("week"), [all, setAll] = useState(false);
  const now = w.length ? avg7(w, n.today) ?? avg7(w, w[w.length - 1].date) : null, rate = weeklyRate(w, n.today);
  const from = w.length ? (range === "all" ? w[0].date : [addDays(n.today, 1 - +range), w[0].date].sort()[1]) : n.today, points = useMemo(() => trendSeries(w, from, n.today), [w, from, n.today]);
  const marks: Mark[] = [...(classLimit ? [{ value: classLimit, label: `${className}`, strong: true }] : []), ...(goal?.kg && goal.kg !== classLimit ? [{ value: +goal.kg, label: `Goal ${kgText(+goal.kg)}` }] : [])];
  const change = changeOver(w, from, n.today), rows = (per === "week" ? weeklyAverages(w, n.startsOn) : monthlyAverages(w)).reverse(), look = meet && classLimit ? classOutlook(w, classLimit, meet.date, n.today) : null, today = w.find((x) => x.date === n.today);
  if (!w.length) return <><Empty ic="scale" tone="blue" title="No weigh-ins yet"><p>Weigh a few mornings a week. One number says little, the average says a lot.</p><button className="n-btn" onClick={() => setWeigh(n.today)}>Log weight</button></Empty>{weigh && <WeighSheet w={n} date={weigh} onClose={() => setWeigh(null)} />}</>;
  return <>
    <div className="nu-hero n-between n-num" style={{ marginTop: 12, alignItems: "flex-end" }}>
      <div><div className="n-big" style={{ fontSize: 40 }}>{now == null ? "—" : kgText(now)} <small style={{ fontSize: 17, fontWeight: 500 }}>kg</small></div><span className="n-s">7-day average{today ? `, ${kgText(today.kg)} today` : ""}</span></div>
      <div style={{ textAlign: "right" }}><b style={{ fontWeight: 600 }}>{rate == null || now == null ? "" : `${signed((rate / now) * 100)}%`}</b><br /><span className="n-s">{rate == null ? "Trend after 2 weeks" : "a week"}</span></div>
    </div>
    <TrendChart points={points} marks={marks} fmt={(v) => `${kgText(v)} kg`} />
    <Seg label="Period" value={range} options={[["28", "4 weeks"], ["91", "3 months"], ["182", "6 months"], ["all", "All"]]} onPick={setRange} style={{ margin: "14px 0 12px" }} />
    {change != null && <p className="n-s n-num" style={{ marginBottom: 14 }}>{signed(change)} kg between {longDate(from)} and now.</p>}
    <button className={today ? "n-btn q" : "n-btn"} onClick={() => setWeigh(n.today)}>{today ? "Change today's weight" : "Log weight"}</button>

    {(classLimit || goal?.kg) && now != null && <div className="n-sec"><div className="n-head"><h2>{look ? meet!.name : "Where you stand"}</h2>{look && <span className="n-s n-num">{meetCountdown(meet!, n.today)}</span>}</div>
      <div className="n-two n-num">
        {classLimit && <div className="n-tot c-blue" style={goal?.kg && +goal.kg !== classLimit ? undefined : { gridColumn: "1 / -1" }}><span className="n-s">Class {className}</span><b>{kgText(Math.abs(now - classLimit))} <small>kg {now > classLimit ? "over" : "under"}</small></b></div>}
        {goal?.kg && +goal.kg !== classLimit && <div className="n-tot c-violet"><span className="n-s">Goal {kgText(+goal.kg)} kg{goal.by ? `, ${shortDate(goal.by)}` : ""}</span><b>{Math.abs(now - +goal.kg) < 0.05 ? "Reached" : <>{kgText(Math.abs(now - +goal.kg))} <small>kg to go</small></>}</b></div>}
      </div>
      {look && <p className="n-cue n-num" style={{ marginTop: 12, marginBottom: 0 }}>{look.pace === "in" ? "Your average is inside your class. Nothing to change for the scale."
        : look.pace === "ontrack" ? `At this pace your average is inside your class in ${look.reach == null || look.reach < 1.5 ? "about a week" : `about ${Math.round(look.reach)} weeks`}. No need to go faster.`
        : look.pace === "steady" ? `About ${kgText(Math.abs(look.neededRate!), 2)}% of your weight a week brings you to the limit by the meet. That is a calm pace.`
        : "This gap is bigger than a calm pace allows. Talk with your coach about the class for this meet, don't try to close it on your own."}</p>}</div>}

    <div className="n-sec"><div className="n-head"><h2>Averages</h2><Seg label="Per" value={per} options={[["week", "Week"], ["month", "Month"]]} onPick={setPer} style={{ width: 160 }} /></div>
      <table className="nu-table n-num"><thead><tr><th>{per === "week" ? "Week" : "Month"}</th><th>Average</th><th>Change</th></tr></thead><tbody>{rows.slice(0, all ? undefined : 6).map((b) => <tr key={b.key}><td>{b.label}<br /><span className="n-s">{b.count} weigh-in{b.count === 1 ? "" : "s"}</span></td><td><b style={{ fontWeight: 600 }}>{kgText(b.avg)}</b></td><td className="n-2">{b.change == null ? "" : signed(b.change)}</td></tr>)}</tbody></table>
      {rows.length > 6 && <button className="n-link" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}</div>
    <History weights={w} onOpen={setWeigh} />
    {weigh && <WeighSheet w={n} date={weigh} onClose={() => setWeigh(null)} />}
  </>;
}
function History({ weights, onOpen }: { weights: Weigh[]; onOpen: (d: string) => void }) {
  const [open, setOpen] = useState(false), rows = [...weights].reverse();
  return <div className="n-sec"><button className="n-row" aria-expanded={open} onClick={() => setOpen(!open)}><span className="t"><b>All weigh-ins</b><span className="n-s">{rows.length}, tap one to change it</span></span><I n="down" cls="go" /></button>
    {open && rows.slice(0, 200).map((x) => <button key={x.date} className="n-row sm n-num" onClick={() => onOpen(x.date)}><span className="t"><b>{shortDate(x.date)}</b>{x.at && <span className="n-s">{new Date(x.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>}</span><span className="v">{kgText(x.kg)} kg</span></button>)}</div>;
}

/** A weigh-in, for today or an earlier day. Training shows the same number. */
export function WeighSheet({ w: n, date: start, onClose }: { w: WeightData; date: string; onClose: () => void }) {
  const [date, setDate] = useState(start > n.today ? n.today : start), had = n.weights.find((w) => w.date === date);
  const last = [...n.weights].reverse().find((w) => w.date < date), [kg, setKg] = useState<number | null>(had?.kg ?? null), [time, setTime] = useState(had?.at ? new Date(had.at).toTimeString().slice(0, 5) : date === n.today ? new Date().toTimeString().slice(0, 5) : "07:00");
  const ok = kg != null && kg >= 30 && kg <= 300, jump = ok && last && Math.abs(kg - last.kg) > 4;
  const save = () => { if (kg != null && saveWeighIn(n.athleteId, date, Math.round(kg * 100) / 100, Math.min(Date.now(), Date.parse(`${date}T${time}:00`)))) n.say(`${kgText(kg)} kg saved`); };
  return (
    <Sheet label="Weight" onClose={onClose}>{(close) => <>
      <SheetHead title={had ? "Change weigh-in" : "Log weight"} sub={last ? `Last time ${kgText(last.kg)} kg, ${shortDate(last.date)}` : "Best in the morning, before breakfast"} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(save); }}>
        <div style={{ marginTop: 14 }}><Num key={date} big label="Weight" unit="kg" value={kg} onValue={setKg} autoFocus placeholder={last ? kgText(last.kg) : "0,0"} /></div>
        <div className="n-two"><label><span className="n-label">Day</span><input type="date" className="n-field" max={n.today} value={date} onChange={(e) => { const d = e.target.value; if (!d || d > n.today) return; setDate(d); setKg(n.weights.find((w) => w.date === d)?.kg ?? kg); }} /></label><label><span className="n-label">Time</span><input type="time" className="n-field" value={time} onChange={(e) => setTime(e.target.value || time)} /></label></div>
        {jump && <p className="nu-warn">That is {kgText(Math.abs(kg! - last!.kg))} kg {kg! > last!.kg ? "more" : "less"} than last time. Is it right?</p>}
        {kg != null && !ok && kg > 25 && <p className="nu-warn">Weight has to be between 30 and 300 kg.</p>}
        <button className="n-btn" style={{ marginTop: 18 }} disabled={!ok}>Save</button>
      </form>
      {had && <button className="n-quiet n-bad" onClick={() => close(() => { removeWeighIn(n.athleteId, date); n.say("Weigh-in removed", () => saveWeighIn(n.athleteId, had.date, had.kg, Date.now())); })}>Remove this weigh-in</button>}
    </>}</Sheet>
  );
}
