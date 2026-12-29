import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, amountText, daysBetween, fineText, itemNutrients, kcalText, kgText, litres, nextPlan, NUTRIENT_KEYS, NUTRIENT_LABEL, planOn, range, signed, sum, uid, weekStart } from "../../../lib/nutrition/calc";
import { flags, logState, maintenance, report, targetOn, typeOn, weekText } from "../../../lib/nutrition/insights";
import { DAY_TYPE_LABEL, DEFAULT_MEALS, phaseLabel, type CheckinField, type DayType, type Entry, type Note, type Plan, type Targets } from "../../../lib/nutrition/types";
import { avg7, changeOver, classOutlook, trendSeries, weeklyAverages, weeklyRate } from "../../../lib/nutrition/weight";
import { meetCountdown } from "../../../lib/data/meets";
import { notifyAthlete } from "../../../lib/auth/coachAuth";
import { CHECKIN } from "../../athlete/nutrition/checkin";
import { DayBars, TrendChart, mealLook, type Bar, type Mark, type Tone } from "../../athlete/nutrition/ui";
import { showToast } from "../../athlete/toast";
import { Avatar } from "../Avatar";
import type { ClientRow } from "../coachData";
import { Icon } from "../Icon";
import { PlanEditor } from "./PlanEditor";
import { From, Tabs, day, longDay, today as now, useCoach, viewOf, type View } from "./shared";

type Span = "week" | "4weeks" | "block";
type What = "kcal" | "protein" | "carbs" | "fat" | "water";
const TONE: Record<What, Tone> = { kcal: "green", protein: "blue", carbs: "gold", fat: "violet", water: "cyan" };
const Key = ({ t }: { t: What }) => <i className={`cn-key c-${TONE[t]}`} aria-hidden="true" />;

export function AthleteNutrition({ client }: { client: ClientRow }) {
  const c = useCoach(), v = c.snapshot(), today = now(), it = useMemo(() => viewOf(c, client), [c, v, client]);
  useEffect(() => { if (it) void c.open(it.userId); }, [it?.userId]);
  if (!it) return <div className="cc-page"><p className="cc-sub">This athlete has no account in the cloud yet.</p></div>;
  const plan = planOn(it.data.plans, today), list = flags(it.data, today).filter((f) => f.id !== "message");
  return (
    <div className="cc-page">
      <div className="cc-head-row cn-hero">
        <div className="cc-person"><Avatar src={client.avatar} name={client.name} size={60} /><div><h1>{client.name}</h1><p className="cc-sub">{plan ? phaseLabel(plan.phase) : "No plan yet"}{it.data.className ? `, class ${it.data.className}` : ""}{it.data.meet ? `, ${it.data.meet.name} ${meetCountdown(it.data.meet, today)}` : ""}</p></div></div>
        {list.length > 0 && <div className="cn-flags">{list.slice(0, 4).map((f) => <span key={f.id} className={`cn-flag${f.weight >= 95 ? " hot" : f.weight >= 50 ? " mid" : ""}`}>{f.text}</span>)}</div>}
      </div>
      <div className="cn-page">
        <div className="cn-main"><Intake v={it} /><WeightPanel v={it} /></div>
        <div className="cn-side"><PlanPanel v={it} /><NotesPanel v={it} /></div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ what was eaten --- */
function Intake({ v }: { v: View }) {
  const c = useCoach(), today = now(), so = v.side.startsOn, [span, setSpan] = useState<Span>("week"), [back, setBack] = useState(() => (daysBetween(weekStart(today, so), today) < 2 ? 1 : 0)) /* early in the week: last week says more */, [what, setWhat] = useState<What>("kcal"), [open, setOpen] = useState(today);
  const blocks = useMemo(() => v.side.blocks.filter((b) => b.from <= today).reverse(), [v, today]);
  const [from, to, name] = useMemo((): [string, string, string] => {
    if (span === "block" && blocks.length) { const b = blocks[Math.min(back, blocks.length - 1)]; return [b.from, b.to, b.name ? b.name[0] + b.name.slice(1).toLowerCase() : "Block"]; }
    const n = span === "week" ? 7 : 28, s = addDays(weekStart(today, so), -(n - 7) - n * back);
    return [s, addDays(s, n - 1), span === "week" && back < 2 ? (back ? "Last week" : "This week") : `${day(s)} – ${day(addDays(s, n - 1))}`];
  }, [span, back, today, blocks, so]);
  const r = useMemo(() => report(v.data, from, to, today), [v, from, to, today]), days = range(from, to), text = weekText(r);
  const val = (d: string) => (what === "water" ? +(v.person.days.get(d)?.water_ml ?? 0) : v.person.totals.get(d)?.[what] ?? 0);
  const bars: Bar[] = days.map((d) => { const t = targetOn(v.data, d), s = logState(v.person.totals.get(d), t); return { key: d, label: span === "week" ? day(d, { weekday: "short" }) : String(+d.slice(8)), title: day(d, { weekday: "short", day: "numeric", month: "short" }), value: val(d), target: t ? t[what] || null : null, pale: what !== "water" && (s === "part" || d === today), note: what === "water" ? undefined : d === today ? "Still going" : s === "part" ? "Half logged, left out of averages" : undefined }; });
  const step = (n: number) => { const b = Math.max(0, back + n); setBack(b); };
  // Another period: open its last day that has something in it.
  useEffect(() => { if (open < from || open > to) setOpen([...days].reverse().find((d) => d <= today && v.person.totals.get(d)?.items) ?? (to < today ? to : today)); }, [from, to]);
  useEffect(() => { const s = weekStart(open, so); void c.lines(v.userId, s, addDays(s, 6)); }, [open, v.userId, so]);
  const copy = () => { void navigator.clipboard?.writeText(`${v.client.name}, ${name.toLowerCase()}\n${text.join("\n")}`).then(() => showToast("Report copied")).catch(() => showToast("Copying isn't allowed here")); };
  const checks = [...new Set(days.flatMap((d) => Object.keys(v.person.days.get(d)?.checkin ?? {})))] as CheckinField[], early = from < v.person.from;
  return <>
    <section className="cn-card">
      <div className="cn-between"><div className="cn-h"><h2>Intake</h2><From who="athlete" /></div><Tabs label="Period" value={span} options={[["week", "Week"], ["4weeks", "4 weeks"], ...(blocks.length ? [["block", "Block"] as [Span, string]] : [])]} onPick={(s) => { setSpan(s); setBack(0); }} /></div>
      <div className="cn-between cn-nav"><div className="cn-step"><button className="cc-more" aria-label="Earlier" disabled={span === "block" && back >= blocks.length - 1} onClick={() => step(1)}><Icon name="back" className="sm" /></button><b>{name}</b><button className="cc-more" aria-label="Later" disabled={!back} onClick={() => step(-1)}><Icon name="go" className="sm" /></button></div><Tabs label="Show" value={what} options={[["kcal", "Calories"], ["protein", "Protein"], ["carbs", "Carbs"], ["fat", "Fat"], ["water", "Water"]]} onPick={setWhat} /></div>
      <div className={`c-${TONE[what]}`}><DayBars bars={bars} height={190} unit={what === "kcal" ? "kcal" : what === "water" ? "L" : "g"} fmt={(x) => (what === "water" ? (x / 1000).toFixed(1).replace(".", ",") : kcalText(x))} onPick={(d) => d <= today && setOpen(d)} /></div>
      {early && <p className="cc-cell-s">Older than six months isn't loaded here.</p>}
      <div className="cn-split">
        <table className="cn-table n-num"><thead><tr><th>Average a day</th><th>Eaten</th><th>Target</th></tr></thead><tbody>
          {([["Calories", r.kcal, r.target?.kcal, "", "kcal"], ["Protein", r.protein, r.target?.protein, " g", "protein"], ["Carbs", r.carbs, r.target?.carbs, " g", "carbs"], ["Fat", r.fat, r.target?.fat, " g", "fat"], ["Fibre", r.fiber, null, " g", null]] as const).map(([k, a, t, u, w]) => <tr key={k}><td>{w ? <Key t={w} /> : <i className="cn-key" aria-hidden="true" />}{k}</td><td><b>{a == null ? "—" : `${kcalText(a)}${u}`}</b></td><td>{t ? `${kcalText(t)}${u}` : "—"}</td></tr>)}
          <tr><td><Key t="water" />Water</td><td><b>{r.water ? litres(Math.round(r.water / 50) * 50) : "—"}</b></td><td>{r.target?.water ? litres(Math.round(r.target.water / 50) * 50) : "—"}</td></tr>
        </tbody></table>
        <div><div className="cn-between"><b className="cn-k">In words</b><button className="cc-xbtn" onClick={copy}><Icon name="copy" className="sm" />Copy</button></div>{text.map((x) => <p key={x} className="cn-say">{x}</p>)}</div>
      </div>
      {checks.length > 0 && <Checkins v={v} days={span === "week" ? days : days.filter((d) => d <= today).slice(-7)} fields={(Object.keys(CHECKIN) as CheckinField[]).filter((f) => checks.includes(f))} avg={r.checkin} />}
    </section>
    <Diary v={v} date={open} onDate={setOpen} />
  </>;
}
function Checkins({ v, days, fields, avg }: { v: View; days: string[]; fields: CheckinField[]; avg: Partial<Record<CheckinField, number>> }) {
  const show = (f: CheckinField, x: number) => (CHECKIN[f].low ? String(x) : x > 999 ? kcalText(x) : fineText(x));
  return <div className="cn-checks"><b className="cn-k">Check-ins</b><span className="cc-cell-s"> From 1 to 5 as the athlete felt it. Not a medical check.</span><div className="cn-scroll"><table className="cn-table n-num"><thead><tr><th />{days.map((d) => <th key={d}>{day(d, { weekday: "short" })}</th>)}<th>Average</th></tr></thead><tbody>
    {fields.map((f) => <tr key={f}><td>{CHECKIN[f].name}</td>{days.map((d) => { const x = v.person.days.get(d)?.checkin?.[f]; return <td key={d} className={x == null ? "none" : ""}>{x == null ? "·" : show(f, +x)}</td>; })}<td><b>{avg[f] == null ? "—" : CHECKIN[f].low ? kgText(avg[f]!) : show(f, avg[f]!)}</b></td></tr>)}
  </tbody></table></div></div>;
}

function Diary({ v, date, onDate }: { v: View; date: string; onDate: (d: string) => void }) {
  const today = now(), list = v.person.entries.get(date), slots = v.person.settings.meals?.length ? v.person.settings.meals : DEFAULT_MEALS, target = targetOn(v.data, date), type = typeOn(v.data, date), d = v.person.days.get(date), [more, setMore] = useState(false);
  const meals = [...slots, ...[...new Set((list ?? []).map((e) => e.meal))].filter((m) => !slots.some((s) => s.id === m)).map((id) => ({ id, name: DEFAULT_MEALS.find((m) => m.id === id)?.name ?? "Other" }))].map((m) => ({ ...m, items: (list ?? []).filter((e) => e.meal === m.id).sort((a, b) => a.sort - b.sort) })).filter((m) => m.items.length);
  const all = sum(list ?? []), line = (n: ReturnType<typeof sum>) => <><td>{kcalText(n.kcal)}</td><td>{fineText(n.protein)}</td><td>{fineText(n.carbs)}</td><td>{fineText(n.fat)}</td></>;
  return (
    <section className="cn-card">
      <div className="cn-between"><div className="cn-h"><h2>Diary</h2><From who="athlete" /></div><div className="cn-step"><button className="cc-more" aria-label="Day before" onClick={() => onDate(addDays(date, -1))}><Icon name="back" className="sm" /></button><b>{date === today ? "Today" : day(date, { weekday: "long", day: "numeric", month: "long" })}</b><button className="cc-more" aria-label="Day after" disabled={date >= today} onClick={() => onDate(addDays(date, 1))}><Icon name="go" className="sm" /></button></div></div>
      <p className="cc-cell-s">{[type ? DAY_TYPE_LABEL[type] + (d?.day_type ? ", chosen by the athlete" : "") : "", d?.water_ml ? `${litres(+d.water_ml)} water` : "No water logged", v.data.weights.find((w) => w.date === date) ? `${kgText(v.data.weights.find((w) => w.date === date)!.kg)} kg on the scale` : ""].filter(Boolean).join(" · ")}</p>
      {!list ? <p className="cn-say">Loading…</p> : !list.length ? <p className="cn-say">Nothing logged on this day.</p> : <>
        <div className="cn-scroll"><table className="cn-table cn-diary n-num"><thead><tr><th>Food</th><th><Key t="kcal" />kcal</th><th><Key t="protein" />Protein</th><th><Key t="carbs" />Carbs</th><th><Key t="fat" />Fat</th></tr></thead>
          {meals.map((m) => <tbody key={m.id}><tr className="meal"><td><span className="cn-meal"><span className={`c-ic c-${mealLook(m.id)[1]}`}><Icon name={mealLook(m.id)[0]} /></span>{m.name}</span></td>{line(sum(m.items))}</tr>{m.items.map((e: Entry) => <tr key={e.id}><td>{e.name}<span className="cc-cell-s">{e.brand ? `${e.brand}, ` : ""}{amountText(e)}</span></td>{line(itemNutrients(e))}</tr>)}</tbody>)}
          <tfoot><tr><td>Total</td>{line(all)}</tr>{target && <tr className="tgt"><td>Target</td><td>{kcalText(target.kcal)}</td><td>{Math.round(target.protein)}</td><td>{Math.round(target.carbs)}</td><td>{Math.round(target.fat)}</td></tr>}</tfoot></table></div>
        <button className="cn-link" onClick={() => setMore(!more)}>{more ? "Hide other nutrients" : "Other nutrients"}</button>
        {more && <p className="cn-say n-num">{NUTRIENT_KEYS.slice(4).map((k) => `${NUTRIENT_LABEL[k]} ${fineText(all[k] ?? 0)} g`).join(" · ")}. A product without these on its label counts as zero.</p>}
      </>}
    </section>
  );
}

/* ----------------------------------------------------------------- bodyweight --- */
function WeightPanel({ v }: { v: View }) {
  const today = now(), [r, setR] = useState<"28" | "91" | "182">("91"), w = v.data.weights, plan = planOn(v.data.plans, today);
  const from = [addDays(today, 1 - +r), w[0]?.date ?? today].sort()[1], points = useMemo(() => trendSeries(w, from, today), [w, from, today]);
  const last = w[w.length - 1], mean = avg7(w, today) ?? (last ? avg7(w, last.date) : null), rate = weeklyRate(w, today), change = changeOver(w, from, today), look = v.data.meet && v.data.classLimit ? classOutlook(w, v.data.classLimit, v.data.meet.date, today) : null, m = maintenance(v.data, today), rows = weeklyAverages(w, v.side.startsOn).reverse().slice(0, 6);
  const goal = plan?.goal?.kg ? +plan.goal.kg : null, marks: Mark[] = [...(v.data.classLimit ? [{ value: v.data.classLimit, label: v.data.className, strong: true }] : []), ...(goal && goal !== v.data.classLimit ? [{ value: goal, label: `Goal ${kgText(goal)}` }] : [])];
  return (
    <section className="cn-card">
      <div className="cn-between"><div className="cn-h"><h2>Bodyweight</h2><From who="athlete" /></div><Tabs label="Period" value={r} options={[["28", "4 weeks"], ["91", "3 months"], ["182", "6 months"]]} onPick={setR} /></div>
      {!w.length ? <p className="cn-say">No weigh-ins yet.</p> : <>
        <div className="cn-facts n-num">
          <div><b>{mean == null ? "—" : kgText(mean)}</b><span>kg, 7-day average</span></div>
          <div><b>{rate == null || !mean ? "—" : `${signed((rate / mean) * 100)}%`}</b><span>a week, last 3 weeks</span></div>
          <div><b>{change == null ? "—" : signed(change)}</b><span>kg since {day(from)}</span></div>
          {look && <div><b>{kgText(Math.abs(look.over))}</b><span>kg {look.over > 0 ? "over" : "under"} {v.data.className}, {meetCountdown(v.data.meet!, today)}</span></div>}
        </div>
        <TrendChart points={points} marks={marks} fmt={(x) => `${kgText(x)} kg`} height={230} />
        {look && look.over > 0 && <p className={look.pace === "fast" ? "cn-warn" : "cn-info"}>{look.pace === "ontrack" ? `At this pace the average is inside the class in ${look.reach == null || look.reach < 1.5 ? "about a week" : `about ${Math.round(look.reach)} weeks`}.` : look.pace === "steady" ? `Needs about ${kgText(Math.abs(look.neededRate!), 2)}% bodyweight a week to be inside the class by the meet.` : `Would need ${kgText(Math.abs(look.neededRate!), 1)}% bodyweight a week. That is faster than a calm pace: consider the class above.`}</p>}
        <div className="cn-split">
          <table className="cn-table n-num"><thead><tr><th>Week</th><th>Average</th><th>Change</th></tr></thead><tbody>{rows.map((b) => <tr key={b.key}><td>{b.label}<span className="cc-cell-s">{b.count} weigh-in{b.count === 1 ? "" : "s"}</span></td><td><b>{kgText(b.avg)}</b></td><td>{b.change == null ? "" : signed(b.change)}</td></tr>)}</tbody></table>
          <div><b className="cn-k">Estimated maintenance</b>{"kcal" in m ? <><div className="cn-big n-num">± {kcalText(m.kcal)} <small>kcal a day</small></div><p className="cn-say">From {m.days} logged days and what the weight did. Read it as a range of a few hundred: water and salt move it too.</p></> : <p className="cn-say">Needs four steady weeks. Now: {m.missing}.</p>}</div>
        </div>
      </>}
    </section>
  );
}

/* ----------------------------------------------------------------------- plan --- */
const Row = ({ name, t }: { name: string; t: Targets }) => <tr><td>{name}</td><td><b>{kcalText(t.kcal)}</b></td><td>{Math.round(t.protein)}</td><td>{Math.round(t.carbs)}</td><td>{Math.round(t.fat)}</td></tr>;
function PlanTable({ p }: { p: Plan }) {
  const types = (["training", "heavy", "rest", "meet"] as DayType[]).filter((k) => p.targets[k]);
  return <table className="cn-table n-num"><thead><tr><th /><th><Key t="kcal" />kcal</th><th><Key t="protein" />Prot</th><th><Key t="carbs" />Carbs</th><th><Key t="fat" />Fat</th></tr></thead><tbody>{types.map((k) => <Row key={k} name={DAY_TYPE_LABEL[k].replace(" day", "")} t={p.targets[k]!} />)}{types.length < 2 && <Row name={types.length ? "Other" : "Every day"} t={p.targets.base} />}</tbody></table>;
}
function PlanPanel({ v }: { v: View }) {
  const c = useCoach(), today = now(), plan = planOn(v.data.plans, today), next = nextPlan(v.data.plans, today), old = v.data.plans.filter((p) => p !== plan && p.valid_from < (plan?.valid_from ?? today)).sort((a, b) => b.valid_from.localeCompare(a.valid_from)), [edit, setEdit] = useState<Plan | "new" | null>(null), [all, setAll] = useState(false);
  const fresh = (p: Plan) => p.valid_from >= today;
  const remove = async (p: Plan) => { if (!confirm("Remove this plan? The one before it stays in place.")) return; const bad = await c.savePlan({ ...p, deleted: true }); showToast(bad ?? "Plan removed"); };
  const Card = ({ p, title }: { p: Plan; title: string }) => <div className="cn-plan"><div className="cn-between"><b>{title}</b><span className="cn-tag">{phaseLabel(p.phase)}</span></div><p className="cc-cell-s">{p.label ? `${p.label}, from` : "From"} {longDay(p.valid_from)}{p.goal?.kg ? `, goal ${kgText(+p.goal.kg)} kg${p.goal.by ? ` by ${day(p.goal.by)}` : ""}` : ""}</p><PlanTable p={p} />{p.targets.base.water > 0 && <p className="cc-cell-s n-num">Water {litres(+p.targets.base.water)}</p>}{p.message && <p className="cn-say">{p.message}</p>}{fresh(p) && <div className="cn-acts"><button className="cc-xbtn" onClick={() => setEdit(p)}>Change</button><button className="cc-xbtn" onClick={() => void remove(p)}>Remove</button></div>}</div>;
  return (
    <section className="cc-panel">
      <div className="cn-h"><h2>Plan</h2><From who="coach" /></div>
      {plan ? <Card p={plan} title="Now" /> : <p className="cn-say">No plan yet. Without one the athlete can log, but has no targets.</p>}
      {next && <Card p={next} title="Next" />}
      <button className="cc-mini cc-mini-solid cn-full" onClick={() => setEdit("new")}>{v.data.plans.length ? "New plan" : "Make the first plan"}</button>
      {old.length > 0 && <><button className="cn-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide earlier plans" : `Earlier plans (${old.length})`}</button>{all && old.map((p) => <Card key={p.id} p={p} title={longDay(p.valid_from)} />)}</>}
      {edit && <PlanEditor v={v} edit={edit === "new" ? undefined : edit} onClose={(msg) => { setEdit(null); if (msg) { showToast(msg); void notifyAthlete(v.client.athleteId, "Your nutrition plan is updated", "Open Nutrition to see your new targets."); } }} />}
    </section>
  );
}

/* ---------------------------------------------------------------------- notes --- */
function NotesPanel({ v }: { v: View }) {
  const c = useCoach(), [tab, setTab] = useState<"message" | "private">("message"), [text, setText] = useState(""), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null);
  const list = v.person.notes.filter((n) => n.kind === tab).sort((a, b) => a.created_at.localeCompare(b.created_at)), un = v.person.notes.filter((n) => n.from_athlete && !n.seen_at).length;
  useEffect(() => { if (tab === "message" && un) void c.seen(v.userId); }, [un, tab, v.userId]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [list.length, tab]);
  const send = async () => {
    const t = text.trim(); if (!t || busy) return;
    setBusy(true);
    const n: Note = { id: uid(), user_id: v.userId, author: c.me.userId, author_name: c.me.name.slice(0, 80), from_athlete: false, kind: tab, text: t.slice(0, 4000), created_at: new Date().toISOString(), seen_at: null, deleted: false, client_at: 0 }, bad = await c.saveNote(n);
    setBusy(false);
    if (bad) { showToast(bad); return; }
    setText("");
    if (tab === "message") void notifyAthlete(v.client.athleteId, "Message from your nutrition coach", "Open Nutrition to read it.");
  };
  return (
    <section className="cc-panel">
      <div className="cn-between"><Tabs label="Notes" value={tab} options={[["message", "Messages"], ["private", "Coach notes"]]} onPick={setTab} />{tab === "private" && <From who="private" />}</div>
      <div className="cn-notes" ref={box}>{!list.length && <p className="cn-say">{tab === "message" ? "No messages yet." : "Only nutrition coaches of this athlete can read these."}</p>}
        {list.map((n) => <div key={n.id} className={`cn-bub${n.from_athlete ? "" : " me"}`}><p>{n.text}</p><span className="cc-cell-s">{n.from_athlete ? v.client.name.split(" ")[0] : n.author === c.me.userId ? "You" : n.author_name}, {new Date(n.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}{!n.from_athlete && tab === "message" && n.seen_at ? ", seen" : ""}{n.author === c.me.userId && <button className="cn-link" onClick={() => { if (confirm("Remove this note?")) void c.saveNote({ ...n, deleted: true }).then((bad) => bad && showToast(bad)); }}>Remove</button>}</span></div>)}</div>
      <textarea className="cc-db-search" rows={3} maxLength={4000} aria-label={tab === "message" ? "Message to the athlete" : "Note for coaches"} placeholder={tab === "message" ? `Message to ${v.client.name.split(" ")[0]}` : "Note for yourself and other nutrition coaches"} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="cc-mini cn-full" disabled={!text.trim() || busy} onClick={() => void send()}>{tab === "message" ? "Send" : "Save note"}</button>
    </section>
  );
}
