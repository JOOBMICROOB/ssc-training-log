import { LOCALE, T, upper } from "../../../lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { addDays, daysBetween, kcalText, kgText, litres, range, signed, weekStart } from "../../../lib/nutrition/calc";
import { waterGoal } from "../../../lib/nutrition/goal";
import { logState, maintenance, report, targetOn } from "../../../lib/nutrition/insights";
import { changeOver } from "../../../lib/nutrition/weight";
import type { CheckinField } from "../../../lib/nutrition/types";
import { averageText, CHECKIN } from "./checkin";
import { longDate, shortDate, useNutri } from "./state";
import { DayBars, Empty, I, Seg, type Bar } from "./ui";

type Span = "week" | "month" | "block";
type What = "kcal" | "protein" | "water";
/** Averages over a period, next to what was planned. Only days that were really logged count. */
export function Trends({ onDay }: { onDay: (d: string) => void }) {
  const n = useNutri(), { today, side } = n, [span, setSpan] = useState<Span>("week"), [back, setBack] = useState(() => (daysBetween(weekStart(today, side.startsOn), today) < 2 ? 1 : 0)) /* early in the week: last week says more */, [what, setWhat] = useState<What>("kcal"), [table, setTable] = useState(false);
  const blocks = side.blocks.filter((b) => b.from <= today).reverse();
  const [from, to, name] = useMemo((): [string, string, string] => {
    if (span === "week") { const s = addDays(weekStart(today, side.startsOn), -7 * back); return [s, addDays(s, 6), back === 0 ? T("This week") : back === 1 ? T("Last week") : `${longDate(s)} – ${longDate(addDays(s, 6))}`]; }
    if (span === "block" && blocks.length) { const b = blocks[Math.min(back, blocks.length - 1)]; return [b.from, b.to, b.name ? b.name[0] + b.name.slice(1).toLowerCase() : T("Block")]; }
    const d = new Date(`${today.slice(0, 7)}-01T12:00`); d.setMonth(d.getMonth() - back); const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; d.setMonth(d.getMonth() + 1);
    return [s, addDays(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`, -1), upper(new Date(`${s}T12:00`).toLocaleDateString(LOCALE, { month: "long", year: "numeric" }))];
  }, [span, back, today, blocks.length]);
  useEffect(() => { void n.store.ensureFrom(from); }, [from]);
  const r = useMemo(() => report(n.data, from, to, today), [n.data, from, to, today]), days = range(from, to);
  const val = (d: string) => (what === "water" ? n.data.days.get(d)?.water_ml ?? 0 : n.data.totals.get(d)?.[what] ?? 0);
  const bars: Bar[] = days.map((d) => { const t = targetOn(n.data, d), s = logState(n.data.totals.get(d), t); return { key: d, label: span === "week" ? new Date(`${d}T12:00`).toLocaleDateString(LOCALE, { weekday: "narrow" }) : String(+d.slice(8)), title: shortDate(d), value: val(d), target: what === "water" ? waterGoal(n.data.plans, n.settings, t) || null : t ? t[what] : null, pale: what !== "water" && (s === "part" || d === today), note: what !== "water" && d === today ? T("Still going") : what !== "water" && s === "part" ? T("Half logged, left out of averages") : undefined }; });
  const fmt = (v: number) => (what === "water" ? (v / 1000).toFixed(1).replace(".", ",") : kcalText(v)), unit = what === "kcal" ? "kcal" : what === "protein" ? "g" : "L", dW = span === "week" ? r.weightChange : changeOver(n.data.weights, from, to < today ? to : today), m = maintenance(n.data, today);
  const checks = Object.entries(r.checkin) as [CheckinField, number][];
  if (!n.entries.length && !n.data.days.size) return <><Empty ic="chart" tone="violet" title={T("Nothing to show yet")}><p>{T("Log a few days and your averages appear here.")}</p></Empty></>;
  return <>
    <Seg label={T("Period")} value={span} options={[["week", T("Week")], ["month", T("Month")], ...(blocks.length ? [["block", T("Block")] as [Span, string]] : [])]} onPick={(s) => { setSpan(s); setBack(0); }} style={{ margin: "10px 0 6px" }} />
    <div className="n-between"><button className="n-round" style={{ background: "none" }} aria-label={T("Earlier")} disabled={span === "block" && back >= blocks.length - 1} onClick={() => setBack(back + 1)}><I n="back" /></button><b className="n-sub">{name}</b><button className="n-round" style={{ background: "none", opacity: back ? 1 : 0.3 }} aria-label={T("Later")} disabled={!back} onClick={() => setBack(back - 1)}><I n="go" /></button></div>
    <Seg label={T("Show")} value={what} options={[["kcal", T("Calories")], ["protein", T("Protein")], ["water", T("Water")]]} onPick={setWhat} style={{ margin: "8px 0 12px" }} />
    <div className={what === "kcal" ? "c-green" : what === "protein" ? "c-blue" : "c-cyan"}>{table ? <table className="nu-table n-num"><thead><tr><th>{T("Day")}</th><th>{unit}</th><th>{T("Target")}</th></tr></thead><tbody>{bars.map((b) => <tr key={b.key}><td>{b.title}{b.note && <span className="n-s"> {b.note.toLowerCase()}</span>}</td><td>{b.value ? fmt(b.value) : "—"}</td><td className="n-2">{b.target ? fmt(b.target) : "—"}</td></tr>)}</tbody></table> : <DayBars bars={bars} fmt={fmt} unit={unit} onPick={span === "week" ? onDay : undefined} />}</div>
    <button className="n-link" onClick={() => setTable(!table)}>{table ? T("Show the graph") : T("Show as a table")}</button>

    <div className="n-sec" style={{ marginTop: 18 }}><div className="n-head"><h2>{T("On average")}</h2><span className="n-s n-num">{T`${r.counted} of ${r.days} days logged`}</span></div>
      {r.counted ? <table className="nu-table n-num"><thead><tr><th /><th>{T("Eaten")}</th><th>{T("Target")}</th></tr></thead><tbody>{([[T("Calories"), r.kcal, r.target?.kcal, "kcal"], [T("Protein"), r.protein, r.target?.protein, "g"], [T("Carbs"), r.carbs, r.target?.carbs, "g"], [T("Fat"), r.fat, r.target?.fat, "g"]] as const).map(([k, a, t, u]) => <tr key={k}><td>{k}</td><td><b style={{ fontWeight: 600 }}>{kcalText(a!)}</b> <span className="n-s">{u}</span></td><td className="n-2">{t ? kcalText(t) : "—"}</td></tr>)}<tr><td>{T("Water")}</td><td><b style={{ fontWeight: 600 }}>{r.water ? litres(Math.round(r.water / 50) * 50) : "—"}</b></td><td className="n-2">{r.target?.water || n.settings.waterGoal ? litres(Math.round((r.target?.water || waterGoal(n.data.plans, n.settings, null)) / 50) * 50) : "—"}</td></tr></tbody></table> : <p className="n-lead">{T("No finished days in this period yet. Today counts once it is over.")}</p>}
      {r.withTarget > 0 && <div className="n-two n-num" style={{ marginTop: 16 }}><div className="n-tot c-green"><span className="n-s">{T("Calories on target")}</span><b>{r.kcalHit} <small>{T`of ${r.withTarget} days`}</small></b></div><div className="n-tot c-blue"><span className="n-s">{T("Protein reached")}</span><b>{r.proteinHit} <small>{T`of ${r.withTarget} days`}</small></b></div></div>}
      {r.withTarget > 0 && <p className="n-s" style={{ marginTop: 10 }}>{T("On target is within 10% of your calories. Protein counts from 90%.")}</p>}
    </div>
    {r.training && r.rest && <div className="n-sec"><div className="n-head"><h2>{T("Training and rest days")}</h2></div><table className="nu-table n-num"><thead><tr><th /><th>{T("Calories")}</th><th>{T("Carbs")}</th></tr></thead><tbody><tr><td>{T("Training days")}<br /><span className="n-s">{r.training.n}</span></td><td>{kcalText(r.training.kcal)}</td><td>{Math.round(r.training.carbs)} g</td></tr><tr><td>{T("Rest days")}<br /><span className="n-s">{r.rest.n}</span></td><td>{kcalText(r.rest.kcal)}</td><td>{Math.round(r.rest.carbs)} g</td></tr></tbody></table></div>}
    {(r.weight != null || checks.length > 0) && <div className="n-sec"><div className="n-head"><h2>{T("Next to it")}</h2></div>
      {r.weight != null && <div className="n-row n-num"><span className="t"><b>{T("Weight")}</b><span className="n-s">{T`${r.weighIns} weigh-in${r.weighIns === 1 ? "" : "s"}${dW != null ? `, ${signed(dW)} kg ${span === "week" ? T("on the week before") : T("over this period")}` : ""}`}</span></span><span className="v">{kgText(r.weight)} kg</span></div>}
      {checks.map(([k, v]) => <div key={k} className="n-row n-num"><span className="t"><b>{CHECKIN[k]?.short ?? CHECKIN[k]?.name ?? k}</b></span><span className="v">{averageText(k, v)}</span></div>)}</div>}
    <div className="n-sec"><div className="n-head"><h2>{T("What you burn, roughly")}</h2></div>{"kcal" in m ? <><div className="n-big n-num">± {kcalText(m.kcal)} <small style={{ fontSize: 15, fontWeight: 500 }}>{T("kcal a day")}</small></div><p className="n-s">{T`An estimate from what you ate and what your weight did over ${m.days} logged days. Water and salt make it move, so read it as a range of a few hundred.`}</p></> : <p className="n-lead">{T`This needs four steady weeks. Now: ${m.missing}.`}</p>}</div>
  </>;
}
