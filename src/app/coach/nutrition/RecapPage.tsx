import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { addDays, fineText, kcalText, kgText, litres, planOn, signed, weekStart } from "../../../lib/nutrition/calc";
import { rangeOf } from "../../../lib/nutrition/guide";
import { DAY_TYPE_LABEL, phaseLabel, type CheckinField, type Endurance } from "../../../lib/nutrition/types";
import { weekText } from "../../../lib/nutrition/weekly";
import { activityName, answerText, averageText, CHECKIN, whyKey } from "../../athlete/nutrition/checkin";
import { soft } from "../../athlete/softText";
import { Avatar } from "../Avatar";
import type { ClientRow } from "../coachData";
import { Icon } from "../Icon";
import { Menu, MenuItem, MenuLine } from "../Menu";
import { slideToToday } from "../openOnToday";
import { usePhone } from "../phone";
import { Modal } from "../ProgramModals";
import { fmtRange } from "../programView";
import { Diary } from "./AthleteNutrition";
import { PlanWindow } from "./PlanWindow";
import { askedIn, avgMark, answerMark, hitMark, landing, MACROS, runsOn, sentFor, spansOf, weekOf, type Macro, type Mark, type RecapDay, type WeekAt } from "./recap";
import { day, today as now, useCoach, viewOf, type View } from "./shared";

/**
 * The week of an athlete as the program page of Training shows a week: the weeks in a bar, the averages on top, the days next
 * to each other with what was filled in. Only reads. What the coach set is behind one button, where Training has Exercises.
 */
type Layout = "one" | "rows";
const LAYOUT_KEY = "ssc.coach.recapLayout", COLOR_KEY = "ssc.coach.recapColor";
const keep = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* fine */ } }, kept = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const NAME: Record<Macro, string> = { kcal: "Calories", protein: "Protein", carbs: "Carbs", fat: "Fat" }, UNIT: Record<Macro, string> = { kcal: "kcal", protein: "g", carbs: "g", fat: "g" };
const LEGEND: [Mark, string][] = [["good", "Within 15%"], ["near", "Up to 30% off"], ["off", "More than 30% off"]];

export function Recap({ client, onPlanPage }: { client: ClientRow; /** to the athlete's page, where the plan is changed */ onPlanPage: () => void }) {
  const c = useCoach(), ver = c.snapshot(), today = now(), phone = usePhone(), v = useMemo(() => viewOf(c, client), [c, ver, client]);
  useEffect(() => { if (v) void c.open(v.userId); }, [v?.userId]);
  const spans = useMemo(() => (v ? spansOf(v.side, today, v.live.from) : []), [v, today]), home = spans.length ? landing(spans, today) : null;
  const [spanId, setSpanId] = useState<string | null>(null), [from, setFrom] = useState<string | null>(null), [layout, setLayout] = useState<Layout>(() => (kept(LAYOUT_KEY) === "rows" ? "rows" : "one")), [color, setColor] = useState(() => kept(COLOR_KEY) !== "0");
  const [shut, setShut] = useState<Set<string>>(new Set()), [plan, setPlan] = useState(false), [meals, setMeals] = useState<string | null>(null), bar = useRef<HTMLDivElement>(null);
  const span = spans.find((s) => s.id === spanId) ?? home?.span, week = span && (span.weeks.find((w) => w.from === from) ?? (span === home!.span ? home!.week : span.weeks[span.weeks.length - 1]));
  useEffect(() => { if (meals && v) { const s = weekStart(meals, v.side.startsOn); void c.lines(v.userId, s, addDays(s, 6)); } }, [meals, v?.userId]);
  useLayoutEffect(() => { const box = bar.current, on = box?.querySelector<HTMLElement>('[aria-current="true"]'); if (box && on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2; }, [week?.from, layout]);
  useLayoutEffect(() => { if (layout === "one") slideToToday(".cn-recap .cc-view-today"); }, [layout, !!v]);
  if (!v || !span || !week || !home) return <div className="cc-page"><p className="cc-sub">This athlete has no account in the cloud yet.</p></div>;
  const running = (w: WeekAt) => w.from <= today && today <= w.to, at = span.weeks.indexOf(week), p = planOn(v.data.plans, today);
  const look = (w: WeekAt) => { setSpanId(span.id); setFrom(w.from); if (layout === "rows") { setShut((s) => { const n = new Set(s); n.delete(w.from); return n; }); requestAnimationFrame(() => document.querySelector(`.cn-recap [data-week="${w.from}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" })); } };
  const label = (w: WeekAt) => (w.name ? soft(w.name) : running(w) ? "This week" : fmtRange(w.from)), under = (w: WeekAt) => (w.name ? (running(w) ? "This week" : fmtRange(w.from)) : running(w) ? fmtRange(w.from) : w.to === addDays(home.week.from, -1) ? "Last week" : `${Math.round((Date.parse(home.week.from) - Date.parse(w.from)) / 6048e5)} weeks ago`);
  const planDay = layout === "one" && !running(week) ? week.to : today;
  return (
    <div className="cc-page cc-prog cn-recap">
      <div className="cc-head-row"><h1 className="cc-prog-h1"><Avatar src={client.avatar} name={client.name} size={40} />{client.name}</h1><p className="cc-sub">{p ? phaseLabel(p.phase) : "No plan yet"}</p></div>
      <div className="cc-prog-bar">
        <select className="cc-day-select cc-prog-block" aria-label="Block" value={span.id} onChange={(e) => { setSpanId(e.target.value); setFrom(null); }}>{spans.map((s) => <option key={s.id} value={s.id}>{soft(s.name)}{s.id === "recent" ? "" : `, from ${day(s.weeks[0].from)}`}</option>)}</select>
        <Menu className="cc-chip" title="View options" button={<>View<Icon name="down" className="sm" /></>}>{(close) => <>
          {([["one", "One week at a time"], ["rows", "All weeks under each other"]] as const).map(([k, text]) => <MenuItem key={k} checked={layout === k} onClick={() => { close(); keep(LAYOUT_KEY, k); setLayout(k); }}>{text}</MenuItem>)}
          <MenuLine /><MenuItem checked={color} hint="How close everything is to the plan" onClick={() => { keep(COLOR_KEY, color ? "0" : "1"); setColor(!color); }}>Colour code</MenuItem>
        </>}</Menu>
      </div>
      <div className="cc-wkbar">
        <button className="cc-more" aria-label="Previous week" disabled={at <= 0} onClick={() => look(span.weeks[at - 1])}><Icon name="down" className="sm cc-left" /></button>
        <div className="cc-wkbar-list" ref={bar}>{span.weeks.map((w) => <button key={w.from} aria-current={w === week && layout === "one"} className={running(w) ? "cc-now" : undefined} onClick={() => look(w)}><b>{label(w)}</b><small>{under(w)}</small></button>)}</div>
        <button className="cc-more" aria-label="Next week" disabled={at >= span.weeks.length - 1} onClick={() => look(span.weeks[at + 1])}><Icon name="down" className="sm cc-right" /></button>
        {(layout === "one" ? !running(week) : !span.weeks.some(running)) && <button className="cc-xbtn cc-wkbar-back" onClick={() => { setSpanId(null); setFrom(null); }}>Back to this week</button>}
        <div className="cc-wkbar-tools"><button className="cc-xbtn" aria-haspopup="dialog" aria-pressed={plan} title="The plan and the guidelines" onClick={() => setPlan(true)}><Icon name="book" className="sm" /><span>Plan</span></button></div>
      </div>
      {color && <div className="cc-mg-legend">{LEGEND.map(([m, t]) => <span key={m} className="cc-mg-key" data-mark={m}><i />{t}</span>)}</div>}
      <div key={layout === "one" ? week.from : `${layout}${span.id}`} className={`cc-wk-stack${color ? " cn-coded" : ""}`}>
        {layout === "rows" && span.weeks.length > 1 && <div className="cc-wk-block cn-whole"><Head v={v} title={soft(span.name)} from={span.weeks[0].from} to={span.weeks[span.weeks.length - 1].to} /></div>}
        {(layout === "one" ? [week] : span.weeks).map((w) => <Week key={w.from} v={v} w={w} title={w.name ? soft(w.name) : running(w) ? "This week" : `Week of ${day(w.from)}`} now={running(w)} phone={phone} open={!shut.has(w.from)} onFold={layout === "rows" ? () => setShut((s) => { const n = new Set(s); if (!n.delete(w.from)) n.add(w.from); return n; }) : undefined} onMeals={setMeals} />)}
      </div>
      {plan && <PlanWindow v={v} date={planDay} past={planDay !== today && planOn(v.data.plans, planDay)?.id !== p?.id} onChange={onPlanPage} onClose={() => setPlan(false)} />}
      {meals && <div className="cn-wide-modal cn-daywin"><Modal title={client.name} onClose={() => setMeals(null)}><Diary v={v} date={meals} onDate={setMeals} /><div className="cc-modal-foot"><button className="cc-mini cc-mini-solid" onClick={() => setMeals(null)}>Close</button></div></Modal></div>}
    </div>
  );
}

/** The averages of a week, or of the whole block. */
function Head({ v, title, from, to, now: on, onFold, open }: { v: View; title: string; from: string; to: string; now?: boolean; onFold?: () => void; open?: boolean }) {
  const today = now(), w = useMemo(() => weekOf(v.data, v.live.guide, from, to, today), [v, from, to, today]), r = w.avg, c = r.checkin;
  const Box = ({ name, mark, children, sub }: { name: string; mark?: Mark | null; children: React.ReactNode; sub?: string }) => <div className="cc-wk-metric" data-mark={mark ?? undefined}><div className="cc-wk-metric-lift">{name}</div><div className="cc-wk-metric-row"><span>{children}</span></div>{sub && <small>{sub}</small>}</div>;
  return (
    <div className="cc-wk-head">
      <div className="cc-wk-id"><div className="cc-wk-title"><span>{title}</span>{on && <span className="cc-now-badge">On now</span>}</div>
        <div className="cc-wk-dates"><span>{day(from)} – {day(to)}</span><span>{r.days ? `${r.counted} of ${r.days} days fully logged` : "Just started"}</span></div></div>
      {onFold && <div className="cc-wk-act"><button type="button" className={`cc-more cc-wk-fold${open ? " cc-on" : ""}`} aria-expanded={open} aria-label={open ? "Hide the days" : "Show the days"} onClick={onFold}><Icon name="down" /></button></div>}
      <div className="cc-wk-metrics n-num">
        {MACROS.map((k) => <Box key={k} name={NAME[k]} mark={avgMark(r, k)} sub={w.of ? `${w.hits[k]} of ${w.of} days in range` : undefined}>{r[k] == null ? "—" : kcalText(r[k]!)}{r.target && r[k] != null && <em> / {kcalText(r.target[k])} {UNIT[k]}</em>}</Box>)}
        <Box name="Water" mark={avgMark(r, "water")}>{r.water ? litres(Math.round(r.water / 100) * 100) : "—"}{r.water && r.target?.water ? <em> / {litres(Math.round(r.target.water / 100) * 100)}</em> : null}</Box>
        <Box name="Weight" sub={r.weightChange == null ? undefined : `${signed(r.weightChange)} kg on before`}>{r.weight == null ? "—" : <>{kgText(r.weight)}<em> kg</em></>}</Box>
        {c.sleep_hours != null && <Box name="Sleep" mark={answerMark("sleep_hours", c.sleep_hours)}>{kgText(c.sleep_hours)}<em> hours</em></Box>}
        {c.steps != null && <Box name="Steps">{averageText("steps", c.steps)}</Box>}
      </div>
    </div>
  );
}

const BADGE = { ahead: "", today: "Today", none: "Not logged", part: "Half logged", full: "" } as const;
function Week({ v, w, title, now: on, phone, open, onFold, onMeals }: { v: View; w: WeekAt; title: string; now: boolean; phone: boolean; open: boolean; onFold?: () => void; onMeals: (date: string) => void }) {
  const today = now(), box = useRef<HTMLDivElement>(null), r = useMemo(() => weekOf(v.data, v.live.guide, w.from, w.to, today), [v, w.from, w.to, today]), groups = useMemo(() => askedIn(v.data, r.days.map((d) => d.date)), [v, r]);
  const runs = v.live.sessions.filter((s): s is Endurance => s.kind === "endurance"), fiber = r.days.some((d) => d.value.fiber != null), trains = r.days.some((d) => v.side.session(d.date)), cardio = r.days.some((d) => runsOn(runs, d.date).length), weighed = r.days.some((d) => v.data.weights.some((x) => x.date === d.date));
  const note = v.live.notes.find((n) => n.week === w.from), ahead = on ? v.live.notes.find((n) => n.week === addDays(w.from, 7)) : undefined, sent = sentFor(v.live.settings.weeks, w), words = v.client.name.split(" ")[0];
  return (
    <div className={`cc-wk-block${on ? " cc-wk-current" : ""}`} data-week={w.from} ref={box}>
      <Head v={v} title={title} from={w.from} to={w.to} now={on} onFold={onFold} open={open} />
      {open && <>
        {(note || ahead || sent) && <div className="cn-weekwords">{note && <div className="cc-ext-line"><span className="t"><b>{words} about this week, beforehand</b><q>{note.text}</q></span></div>}{sent && <div className="cc-ext-line"><span className="t"><b>Nutrition check-in of {day(sent.due)}</b><q>{weekText(sent)}</q></span></div>}{ahead && <div className="cc-ext-line"><span className="t"><b>{words} about next week</b><q>{ahead.text}</q></span></div>}</div>}
        {phone && <div className="cc-daystrip" role="group" aria-label="Go to a day">{r.days.map((d) => <button key={d.date} type="button" className={`${d.state === "full" ? "done" : d.state === "part" ? "part" : ""}${d.date === today ? " now" : ""}`} aria-label={`${day(d.date, { weekday: "long" })}${d.state === "full" ? ", logged" : d.state === "part" ? ", half logged" : ""}`} onClick={() => box.current?.querySelector(`[data-day="${d.date}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" })}>{day(d.date, { weekday: "short" }).slice(0, 2)}<i /></button>)}</div>}
        <div className="cc-wk-days">{r.days.map((d) => <DayCard key={d.date} v={v} d={d} groups={groups} runs={runsOn(runs, d.date)} has={{ fiber, trains, cardio, weighed }} onMeals={() => onMeals(d.date)} />)}</div>
      </>}
    </div>
  );
}

/** One value: what it was, what it should be, and a colour. Every day has the same rows, so the eye can follow one across the week. */
function Row({ name, value, of, mark, title, arrow }: { name: string; value?: string | null; of?: string; mark?: Mark | null; title?: string; arrow?: "up" | "down" }) {
  return <div className={`cn-rv${value ? "" : " none"}`} data-mark={(value && mark) || undefined} title={title}><span>{name}</span><b>{arrow && (mark === "near" || mark === "off") && value ? <i aria-label={arrow === "up" ? "above" : "below"}>{arrow === "up" ? "↑" : "↓"}</i> : null}{value || "·"}{value && of && <em> {of}</em>}</b></div>;
}
function DayCard({ v, d, groups, runs, has, onMeals }: { v: View; d: RecapDay; groups: ReturnType<typeof askedIn>; runs: Endurance[]; has: { fiber: boolean; trains: boolean; cardio: boolean; weighed: boolean }; onMeals: () => void }) {
  const today = now(), a = v.data.days.get(d.date)?.checkin ?? {}, s = v.side.session(d.date), kg = v.data.weights.find((x) => x.date === d.date)?.kg, t = d.target, eaten = d.value.kcal != null, ahead = d.state === "ahead";
  const said = (Object.keys(CHECKIN) as CheckinField[]).filter((f) => a[whyKey(f)]).map((f) => ({ f, text: a[whyKey(f)]! })), m = (k: Macro) => ({ mark: d.mark[k], arrow: (t && d.value[k]! > t[k] ? "up" : "down") as "up" | "down", title: t && t[k] ? `Range ${rangeOf(t[k]).map(kcalText).join(" – ")} ${UNIT[k]}` : undefined });
  const body: Record<string, React.ReactNode> = {
    Training: <>{has.trains && <Row name="Session" value={s ? soft(s.name).replace(/ session$/i, "") : ahead ? null : "Rest"} />}{has.trains && <Row name="Session RPE" value={s && (s.rpe != null ? fineText(s.rpe) : s.part || (d.date < today && !s.done ? "Not done" : null))} />}{has.cardio && <Row name="Endurance" value={runs.length ? `${runs.length > 1 ? `${runs.length} sessions` : activityName(runs[0].activity)} ${fineText(runs.reduce((n, r) => n + +r.minutes, 0))}′` : null} title={runs.map((r) => `${activityName(r.activity)} ${fineText(+r.minutes)} min`).join(", ") || undefined} />}</>,
  };
  return (
    <div className={`cc-view-day${d.date === today ? " cc-view-today" : ""}${ahead ? " cn-ahead" : ""}`} data-day={d.date}>
      <div className="cc-view-day-head"><span className="cc-day-name">{day(d.date, { weekday: "long" })} · {day(d.date)}</span>
        <span className="cc-view-day-meta">{d.hit != null ? <span className="cn-hit4" data-mark={hitMark(d.hit)}>{d.hit}/4 in range</span> : BADGE[d.state] ? <span className="cn-hit4">{BADGE[d.state]}</span> : null}{d.type && <span>{DAY_TYPE_LABEL[d.type].replace(" day", "")}</span>}</span></div>
      <div className="cn-rg n-num"><h4>Food</h4>
        {MACROS.map((k) => <Row key={k} name={NAME[k]} value={d.value[k] == null ? null : kcalText(d.value[k]!)} of={t && t[k] ? `/ ${kcalText(t[k])}` : ""} {...m(k)} />)}
        {has.fiber && <Row name="Fiber" value={d.value.fiber == null ? null : `${Math.round(d.value.fiber)}`} of={d.fiberMin ? `/ ${fineText(d.fiberMin)}` : "g"} mark={d.mark.fiber} arrow="down" />}
        <Row name="Water" value={d.value.water ? fineText(d.value.water / 1000) : null} of={t?.water ? `/ ${fineText(t.water / 1000)} L` : "L"} mark={d.mark.water} arrow="down" />
        {has.weighed && <Row name="Weight" value={kg == null ? null : kgText(kg)} of="kg" />}
        {eaten && <button type="button" className="cn-seemeals" onClick={onMeals}>See the meals</button>}
      </div>
      {groups.map(([g, fields]) => { const more = fields.map((f) => { const x = a[f]; return <Row key={f} name={f === "cardio_kcal" ? "Cardio energy" : CHECKIN[f].short ?? CHECKIN[f].name} value={x == null ? null : answerText(f, +x)} of={CHECKIN[f].scale ? "/ 5" : CHECKIN[f].unit === "hours" ? "h" : CHECKIN[f].unit ?? ""} mark={x == null ? null : answerMark(f, +x)} title={x != null && CHECKIN[f].scale ? CHECKIN[f].scale![+x - 1] : undefined} />; }); return more.length || (g === "Training" && (has.trains || has.cardio)) ? <div key={g} className="cn-rg n-num"><h4>{g}</h4>{body[g]}{more}</div> : null; })}
      {(said.length > 0 || a.supp_note) && <div className="cn-rg cn-said">{said.map((x) => <p key={x.f}><span>{CHECKIN[x.f].short ?? CHECKIN[x.f].name}</span> “{x.text}”</p>)}{a.supp_note && <p><span>Supplements</span> “{a.supp_note}”</p>}</div>}
    </div>
  );
}
