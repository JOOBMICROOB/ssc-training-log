import { useMemo, useState } from "react";
import { addDays, kcalText, kgText, litres, planOn, range, signed } from "../../../lib/nutrition/calc";
import { flags, logState, report, targetOn, type Flag, type Report } from "../../../lib/nutrition/insights";
import { weeklyOf } from "../../../lib/nutrition/weekly";
import { avg7, weeklyRate } from "../../../lib/nutrition/weight";
import { phaseLabel, type Plan } from "../../../lib/nutrition/types";
import { meetCountdown } from "../../../lib/data/meets";
import type { Tone } from "../../athlete/nutrition/ui";
import { Avatar } from "../Avatar";
import { Icon } from "../Icon";
import type { ClientRow } from "../coachData";
import { firstName, Tabs, day, today as now, useCoach, viewOf, type View } from "./shared";

type Row = View & { plan: Plan | null; flags: Flag[]; r: Report; dots: ("full" | "part" | "none")[]; weight: number | null; pct: number | null };
type Show = "all" | "look";
/** Who needs a look first. Logging before numbers: an average of two days says nothing. */
export function Overview({ clients, others = [], onOpen }: { clients: ClientRow[]; /** followed by the nutritionist, without the module */ others?: ClientRow[]; onOpen: (athleteId: string) => void }) {
  const c = useCoach(), today = now(), [days, setDays] = useState<"7" | "28">("7"), [show, setShow] = useState<Show>("all"), v = c.snapshot();
  const rows = useMemo(() => clients.map((cl): Row | null => {
    const it = viewOf(c, cl);
    if (!it) return null;
    const w = avg7(it.data.weights, today), rate = weeklyRate(it.data.weights, today);
    return { ...it, plan: planOn(it.data.plans, today), flags: [...c.asks(it.userId).slice(-1).map((n) => ({ id: "coach", weight: 92, text: `Note from ${n.author_name.split(" ")[0]}` })), ...(it.live.checkinOn && weeklyOf(it.live.guide.checkin, it.person.settings.weeks, today)?.state === "overdue" ? [{ id: "weekly", weight: 58, text: "Nutrition check-in overdue" }] : []), ...flags(it.data, today), ...(!it.by && Object.keys(it.live.drafts).length ? [{ id: "draft", weight: 45, text: "Not published yet" }] : [])].sort((a, b) => b.weight - a.weight), r: report(it.data, addDays(today, -+days), addDays(today, -1), today), dots: range(addDays(today, -7), addDays(today, -1)).map((d) => logState(it.data.totals.get(d), targetOn(it.data, d))), weight: w, pct: rate != null && w ? (rate / w) * 100 : null };
  }).filter((x): x is Row => !!x).sort((a, b) => (b.flags[0]?.weight ?? 0) - (a.flags[0]?.weight ?? 0) || a.client.name.localeCompare(b.client.name)), [c, v, clients, days, today]);
  const look = rows.filter((r) => (r.flags[0]?.weight ?? 0) >= 50), unread = rows.reduce((s, r) => s + r.person.notes.filter((n) => n.from_athlete && !n.seen_at).length, 0);
  const list = show === "look" ? look : rows;
  const logged = rows.filter((r) => r.dots.filter((d) => d === "full").length >= 5).length;
  return (
    <div className="cc-page">
      <div className="cc-head-row cn-hero">
        <div><h1>Nutrition</h1><p className="cc-sub">Who needs a look comes first. Averages only use days that were really logged.</p></div>
        <div className="cc-stats">
          {([[rows.length, "Athletes", ""], [logged, "Logged 5+ of 7 days", "good"], [look.length, "Need a look", "look"], [unread, "New from athletes", "news"]] as const).map(([n, k, t]) => <div key={k} className={`cc-stat${n ? ` ${t}` : ""}`}><span className="cc-stat-k">{k}</span><span className="cc-stat-v">{n}</span></div>)}
        </div>
      </div>
      <div className="cc-filters">
        <div className="cc-chips">{([["all", `Everyone`], ["look", `Need a look (${look.length})`]] as [Show, string][]).map(([k, t]) => <button key={k} className="cc-chip" aria-current={show === k} onClick={() => setShow(k)}>{t}</button>)}</div>
        <Tabs label="Averages over" value={days} options={[["7", "Last 7 days"], ["28", "Last 4 weeks"]]} onPick={setDays} />
      </div>
      {c.failed && <p className="cn-warn" role="alert">The nutrition data couldn't be read. Check your connection and press refresh.</p>}
      {!c.loaded && !c.failed ? <p className="cc-sub" style={{ marginTop: 26 }}>Loading…</p> : !rows.length ? <div className="cc-panel" style={{ marginTop: 26, maxWidth: 560 }}><div className="cc-side-k">No athletes with Nutrition yet</div><p className="cc-sub">Turn Nutrition on for an athlete: the head coach does it under Access.</p></div> : <>
        <div className="cn-row cn-head"><span>Athlete</span><span>Last 7 days</span><span>Calories</span><span>Protein</span><span className="cn-wide">Water</span><span>Weight</span><span>Worth a look</span></div>
        {list.map((r) => (
          <div key={r.client.athleteId} className="cn-row cn-item" role="button" tabIndex={0} aria-label={`Open ${r.client.name}`} onClick={() => onOpen(r.client.athleteId)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(r.client.athleteId); } }}>
            <div className="cc-person"><Avatar src={r.client.avatar} name={r.client.name} size={42} /><div><b>{r.client.name}</b><span className="cc-cell-s">{r.plan ? phaseLabel(r.plan.phase) : "No plan"}{r.by ? `, with ${firstName(r.by)}` : ""}{r.data.meet ? `, ${r.data.meet.name}, ${meetCountdown(r.data.meet, today)}` : ""}</span></div></div>
            <div><span className="cn-dots" role="img" aria-label={`${r.dots.filter((d) => d === "full").length} of 7 days logged`}>{r.dots.map((d, i) => <i key={i} className={d} title={`${day(addDays(today, i - 7), { weekday: "short", day: "numeric", month: "short" })}: ${d === "full" ? "logged" : d === "part" ? "half logged" : "nothing"}`} />)}</span><span className="cc-cell-s">{r.dots.filter((d) => d === "full").length} of 7 logged</span></div>
            <Cell tone="green" part={r.r.kcal != null && r.r.target ? r.r.kcal / r.r.target.kcal : null} u="kcal" v={r.r.kcal == null ? null : kcalText(r.r.kcal)} s={r.r.kcal == null ? "Too little logged" : r.r.target ? `of ${kcalText(r.r.target.kcal)}, on target ${r.r.kcalHit}/${r.r.withTarget}` : "No target"} />
            <Cell tone="blue" part={r.r.protein != null && r.r.target?.protein ? r.r.protein / r.r.target.protein : null} u="protein" v={r.r.protein == null ? null : `${Math.round(r.r.protein)} g`} s={r.r.protein == null ? "" : r.r.target ? `of ${Math.round(r.r.target.protein)} g, reached ${r.r.proteinHit}/${r.r.withTarget}` : ""} />
            <div className="cn-wide"><Cell tone="cyan" part={r.r.water != null && r.r.target?.water ? r.r.water / r.r.target.water : null} v={r.r.water == null ? null : litres(Math.round(r.r.water / 50) * 50)} s={r.r.target?.water ? `of ${litres(Math.round(r.r.target.water / 50) * 50)}` : ""} /></div>
            <Cell v={r.weight == null ? null : `${kgText(r.weight)} kg`} s={r.pct == null ? "No trend yet" : `${signed(r.pct)}% a week`} />
            <div>{r.flags.length ? r.flags.slice(0, 2).map((f) => <span key={f.id} className={`cn-flag${f.weight >= 95 ? " hot" : f.weight >= 50 ? " mid" : ""}`}>{f.text}</span>) : <span className="cn-flag fine"><Icon name="check" className="sm" />Going well</span>}{r.flags.length > 2 && <span className="cc-cell-s">and {r.flags.length - 2} more</span>}</div>
          </div>
        ))}
        {!list.length && <p className="cc-sub" style={{ marginTop: 22 }}>Nobody needs a look right now.</p>}
      </>}
      {others.length > 0 && <section className="cn-others"><h2>Training only</h2><p className="cc-cell-s">They don't log food in the app yet. The head coach turns that on under Access.</p><div className="cc-chips">{others.map((x) => <button key={x.athleteId} className="cc-chip" onClick={() => onOpen(x.athleteId)}>{x.name}</button>)}</div></section>}
    </div>
  );
}
/** `u`: said in words where the column headings are gone (phone). */
const Cell = ({ v, s, u, tone, part }: { v: string | null; s: string; u?: string; tone?: Tone; part?: number | null }) => <div className="n-num"><div className="cc-cell-k">{v ?? "—"}{u && <span className="cn-u"> {u}</span>}</div>{part != null && <span className={`cn-meter c-${tone}`} aria-hidden="true"><i style={{ width: `${Math.min(100, part * 100)}%` }} /></span>}<div className="cc-cell-s">{s}</div></div>;
