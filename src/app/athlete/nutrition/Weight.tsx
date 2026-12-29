import { useMemo, useState } from "react";
import { meetCountdown } from "../../../lib/data/meets";
import { addDays, kgText, planOn, signed } from "../../../lib/nutrition/calc";
import { avg7, changeOver, classOutlook, monthlyAverages, trendSeries, weeklyAverages, weeklyRate } from "../../../lib/nutrition/weight";
import { WeighSheet } from "./DaySheets";
import { longDate, shortDate, useNutri } from "./state";
import { Trends } from "./Trends";
import { Empty, I, Seg, TrendChart, type Mark } from "./ui";

type Range = "28" | "91" | "182" | "all";
/** Weigh-ins and what they do over time, next to the averages of food and water. */
export function WeightTrends({ onDay }: { onDay: (d: string) => void }) {
  const [tab, setTab] = useState<"weight" | "trends">("weight");
  return <><h1>Weight & Trends</h1><Seg label="Show" value={tab} options={[["weight", "Weight"], ["trends", "Food and water"]]} onPick={setTab} style={{ margin: "16px 0 4px" }} />{tab === "weight" ? <Weight /> : <Trends onDay={onDay} />}</>;
}
/** Weight as a line, not as a number to worry about: the 7-day average leads everywhere. */
function Weight() {
  const n = useNutri(), { weights: w, classLimit, className, meet } = n.data, [range, setRange] = useState<Range>("91"), [weigh, setWeigh] = useState<string | null>(null), [per, setPer] = useState<"week" | "month">("week"), [all, setAll] = useState(false);
  const plan = planOn(n.data.plans, n.today), now = w.length ? avg7(w, n.today) ?? avg7(w, w[w.length - 1].date) : null, rate = weeklyRate(w, n.today);
  const from = w.length ? (range === "all" ? w[0].date : [addDays(n.today, 1 - +range), w[0].date].sort()[1]) : n.today, points = useMemo(() => trendSeries(w, from, n.today), [w, from, n.today]);
  const marks: Mark[] = [...(classLimit ? [{ value: classLimit, label: `${className}`, strong: true }] : []), ...(plan?.goal?.kg && plan.goal.kg !== classLimit ? [{ value: +plan.goal.kg, label: `Goal ${kgText(+plan.goal.kg)}` }] : [])];
  const change = changeOver(w, from, n.today), rows = (per === "week" ? weeklyAverages(w, n.side.startsOn) : monthlyAverages(w)).reverse(), look = meet && classLimit ? classOutlook(w, classLimit, meet.date, n.today) : null, today = w.find((x) => x.date === n.today);
  if (!w.length) return <><Empty ic="scale" tone="blue" title="No weigh-ins yet"><p>Weigh a few mornings a week. One number says little, the average says a lot.</p><button className="n-btn" onClick={() => setWeigh(n.today)}>Log weight</button></Empty>{weigh && <WeighSheet date={weigh} onClose={() => setWeigh(null)} />}</>;
  return <>
    <div className="nu-hero n-between n-num" style={{ marginTop: 12, alignItems: "flex-end" }}>
      <div><div className="n-big" style={{ fontSize: 40 }}>{now == null ? "—" : kgText(now)} <small style={{ fontSize: 17, fontWeight: 500 }}>kg</small></div><span className="n-s">7-day average{today ? `, ${kgText(today.kg)} today` : ""}</span></div>
      <div style={{ textAlign: "right" }}><b style={{ fontWeight: 600 }}>{rate == null || now == null ? "" : `${signed((rate / now) * 100)}%`}</b><br /><span className="n-s">{rate == null ? "Trend after 2 weeks" : "a week"}</span></div>
    </div>
    <TrendChart points={points} marks={marks} fmt={(v) => `${kgText(v)} kg`} />
    <Seg label="Period" value={range} options={[["28", "4 weeks"], ["91", "3 months"], ["182", "6 months"], ["all", "All"]]} onPick={setRange} style={{ margin: "14px 0 12px" }} />
    {change != null && <p className="n-s n-num" style={{ marginBottom: 14 }}>{signed(change)} kg between {longDate(from)} and now.</p>}
    <button className={today ? "n-btn q" : "n-btn"} onClick={() => setWeigh(n.today)}>{today ? "Change today's weight" : "Log weight"}</button>

    {(classLimit || plan?.goal?.kg) && now != null && <div className="n-sec"><div className="n-head"><h2>{look ? meet!.name : "Where you stand"}</h2>{look && <span className="n-s n-num">{meetCountdown(meet!, n.today)}</span>}</div>
      <div className="n-two n-num">
        {classLimit && <div className="n-tot c-blue" style={plan?.goal?.kg && +plan.goal.kg !== classLimit ? undefined : { gridColumn: "1 / -1" }}><span className="n-s">Class {className}</span><b>{kgText(Math.abs(now - classLimit))} <small>kg {now > classLimit ? "over" : "under"}</small></b></div>}
        {plan?.goal?.kg && +plan.goal.kg !== classLimit && <div className="n-tot c-violet"><span className="n-s">Goal {kgText(+plan.goal.kg)} kg{plan.goal.by ? `, ${shortDate(plan.goal.by)}` : ""}</span><b>{Math.abs(now - +plan.goal.kg) < 0.05 ? "Reached" : <>{kgText(Math.abs(now - +plan.goal.kg))} <small>kg to go</small></>}</b></div>}
      </div>
      {look && <p className="n-cue n-num" style={{ marginTop: 12, marginBottom: 0 }}>{look.pace === "in" ? "Your average is inside your class. Nothing to change for the scale."
        : look.pace === "ontrack" ? `At this pace your average is inside your class in ${look.reach == null || look.reach < 1.5 ? "about a week" : `about ${Math.round(look.reach)} weeks`}. No need to go faster.`
        : look.pace === "steady" ? `About ${kgText(Math.abs(look.neededRate!), 2)}% of your weight a week brings you to the limit by the meet. That is a calm pace.`
        : "This gap is bigger than a calm pace allows. Talk with your coach about the class for this meet, don't try to close it on your own."}</p>}</div>}

    <div className="n-sec"><div className="n-head"><h2>Averages</h2><Seg label="Per" value={per} options={[["week", "Week"], ["month", "Month"]]} onPick={setPer} style={{ width: 160 }} /></div>
      <table className="nu-table n-num"><thead><tr><th>{per === "week" ? "Week" : "Month"}</th><th>Average</th><th>Change</th></tr></thead><tbody>{rows.slice(0, all ? undefined : 6).map((b) => <tr key={b.key}><td>{b.label}<br /><span className="n-s">{b.count} weigh-in{b.count === 1 ? "" : "s"}</span></td><td><b style={{ fontWeight: 600 }}>{kgText(b.avg)}</b></td><td className="n-2">{b.change == null ? "" : signed(b.change)}</td></tr>)}</tbody></table>
      {rows.length > 6 && <button className="n-link" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}</div>
    <History onOpen={setWeigh} />
    {weigh && <WeighSheet date={weigh} onClose={() => setWeigh(null)} />}
  </>;
}
function History({ onOpen }: { onOpen: (d: string) => void }) {
  const { data } = useNutri(), [open, setOpen] = useState(false), rows = [...data.weights].reverse();
  return <div className="n-sec"><button className="n-row" aria-expanded={open} onClick={() => setOpen(!open)}><span className="t"><b>All weigh-ins</b><span className="n-s">{rows.length}, tap one to change it</span></span><I n="down" cls="go" /></button>
    {open && rows.slice(0, 200).map((x) => <button key={x.date} className="n-row sm n-num" onClick={() => onOpen(x.date)}><span className="t"><b>{shortDate(x.date)}</b>{x.at && <span className="n-s">{new Date(x.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>}</span><span className="v">{kgText(x.kg)} kg</span></button>)}</div>;
}
