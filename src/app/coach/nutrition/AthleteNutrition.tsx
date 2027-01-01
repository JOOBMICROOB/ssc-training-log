import { useEffect, useMemo, useRef, useState } from "react";
import { withOwnGoals } from "../../../lib/nutrition/goal";
import { addDays, amountText, daysBetween, fineText, itemNutrients, kcalText, kgText, litres, nextPlan, NUTRIENT_KEYS, NUTRIENT_LABEL, planOn, range, signed, sum, uid, weekStart } from "../../../lib/nutrition/calc";
import { flags, logState, maintenance, report, targetOn, typeOn, weekText } from "../../../lib/nutrition/insights";
import { DAY_TYPE_LABEL, DEFAULT_MEALS, phaseLabel, type DayType, type Entry, type Note, type Plan, type Targets } from "../../../lib/nutrition/types";
import { slotName } from "../../../lib/nutrition/mealPlans";
import { avg7, changeOver, classOutlook, firstPeriod, periodDays, periodsFor, trendSeries, weeklyAverages, weeklyRate, type Period } from "../../../lib/nutrition/weight";
import { meetCountdown } from "../../../lib/data/meets";
import { notifyAthlete } from "../../../lib/auth/coachAuth";
import { DayBars, TrendChart, mealLook, type Bar, type Mark, type Tone } from "../../athlete/nutrition/ui";
import { showToast } from "../../athlete/toast";
import { Avatar } from "../Avatar";
import type { ClientRow } from "../coachData";
import { Icon } from "../Icon";
import { CheckinPanel, WeekNotes } from "./CheckinPanel";
import { GuidePanel } from "./GuidePanel";
import { MealPlansPanel } from "./MealPlans";
import { PlanEditor } from "./PlanEditor";
import { setAthleteNutrition } from "../../../lib/auth/coachAuth";
import { draftNames } from "../../../lib/nutrition/drafts";
import { firstName, From, nutritionistOf, Tabs, day, longDay, today as now, useCoach, viewOf, Waiting, type View } from "./shared";

type Span = "week" | "4weeks" | "block";
type What = "kcal" | "protein" | "carbs" | "fat" | "water";
const TONE: Record<What, Tone> = { kcal: "green", protein: "blue", carbs: "gold", fat: "violet", water: "cyan" };
const Key = ({ t }: { t: What }) => <i className={`cn-key c-${TONE[t]}`} aria-hidden="true" />;

export function AthleteNutrition({ client, onChanged }: { client: ClientRow; onChanged?: () => Promise<unknown> }) {
  const c = useCoach(), v = c.snapshot(), today = now(), it = useMemo(() => viewOf(c, client), [c, v, client]);
  useEffect(() => { if (it) void c.open(it.userId); }, [it?.userId]);
  if (!it) return <div className="cc-page"><p className="cc-sub">This athlete has no account in the cloud yet.</p></div>;
  const plan = planOn(it.data.plans, today), list = flags(it.data, today).filter((f) => f.id !== "message" && f.id !== "week");
  return (
    <div className="cc-page">
      <div className="cc-head-row cn-hero">
        <div className="cc-person"><Avatar src={client.avatar} name={client.name} size={60} /><div><h1>{client.name}</h1><p className="cc-sub">{plan ? phaseLabel(plan.phase) : "No plan yet"}{it.data.className ? `, class ${it.data.className}` : ""}{it.data.meet ? `, ${it.data.meet.name} ${meetCountdown(it.data.meet, today)}` : ""}</p></div></div>
        {list.length > 0 && <div className="cn-flags">{list.slice(0, 4).map((f) => <span key={f.id} className={`cn-flag${f.weight >= 95 ? " hot" : f.weight >= 50 ? " mid" : ""}`}>{f.text}</span>)}</div>}
      </div>
      <div className="cn-page">
        <div className="cn-main"><Intake v={it} /><CheckinPanel v={it} /><WeightPanel v={it} /></div>
        <div className="cn-side">{!c.me.nutritionist && <Lead v={it} onChanged={onChanged} />}<WeekNotes v={it} /><PlanPanel v={it} /><GuidePanel v={it} /><MealPlansPanel v={it} /><NotesPanel v={it} /></div>
      </div>
      {!it.by && Object.keys(it.live.drafts).length > 0 && <PublishBar key={it.userId} v={it} />}
    </div>
  );
}

/** What the athlete doesn't have yet, like the unsent weeks of a training program. */
function PublishBar({ v }: { v: View }) {
  const c = useCoach(), [busy, setBusy] = useState(false), names = draftNames(v.live.drafts), first = v.client.name.split(" ")[0];
  const publish = async () => {
    const targets = names.includes("Daily targets");
    setBusy(true); const bad = await c.publish(v.userId); setBusy(false);
    if (bad) { showToast(`Not everything is published. ${bad}`); return; }
    showToast(`Published. It's in ${first}'s app now.`);
    void notifyAthlete(v.client.athleteId, "Your nutrition plan is updated", targets ? "Open Nutrition to see your new targets." : "Open Nutrition to see what's new.");
  };
  const discard = async () => { if (!confirm(`Throw away the changes that aren't published (${names.join(", ")})?\n\n${first} keeps what is in the app now.`)) return; setBusy(true); const bad = await c.discard(v.userId); setBusy(false); showToast(bad ?? "Changes thrown away"); };
  return <div className="cc-unsent cn-unsent" role="status"><span>{first} doesn't see this yet<small>{names.join(", ")}</small></span><button className="cc-mini cn-discard" disabled={busy} onClick={() => void discard()}>Discard</button><button className="cc-mini" disabled={busy} onClick={() => void publish()}>{busy ? "Publishing…" : "Publish"}</button></div>;
}

/* ----------------------------------------------- who coaches the nutrition --- */
/** The coach does it, or the nutritionist. With the nutritionist the coach follows along. */
function Lead({ v, onChanged }: { v: View; onChanged?: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false), first = v.client.name.split(" ")[0], who = firstName(v.by ?? nutritionistOf());
  const give = async (on: boolean) => {
    if (!confirm(on ? `Give the nutrition of ${first} to ${who}? ${first}'s targets, template and check-ins are then up to ${who}; you keep seeing everything.` : `Take over the nutrition of ${first} again? ${who[0].toUpperCase() + who.slice(1)} no longer sees ${first}, also not the training. The plan stays as it is.`)) return;
    setBusy(true); const r = await setAthleteNutrition(v.userId, on);
    if (r.ok) { if (on) void notifyAthlete(v.client.athleteId, "You've got a nutritionist", "A nutritionist now follows your training. See their card on your dashboard."); await onChanged?.(); }
    setBusy(false); showToast(r.ok ? (on ? `${who[0].toUpperCase() + who.slice(1)} coaches the nutrition of ${first} now` : `You coach the nutrition of ${first} again`) : r.error ?? "That didn't work.");
  };
  return (
    <section className={`cc-panel cn-lead${v.by ? " by" : ""}`}>
      <div className="cn-between"><h2>{v.by ? `${who[0].toUpperCase() + who.slice(1)} coaches this` : "You coach this"}</h2>{v.by && <Icon name="lock" className="sm" />}</div>
      <p className="cn-say">{v.by ? `You see everything ${first} logs and everything ${who} sets. Changing it is up to ${who}. Something to suggest? Leave a coach note below.` : `You set the targets of ${first}. Would you rather have ${who} do it? You can always keep following.`}</p>
      <button className="cc-xbtn" disabled={busy} onClick={() => void give(!v.by)}>{busy ? "Saving…" : v.by ? "Take over again" : `Give to ${who}`}</button>
    </section>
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
  const early = from < v.person.from;
  return <>
    <section className="cn-card">
      <div className="cn-between"><div className="cn-h"><h2>Intake</h2><From who="athlete" /></div><Tabs label="Period" value={span} options={[["week", "Week"], ["4weeks", "4 weeks"], ...(blocks.length ? [["block", "Block"] as [Span, string]] : [])]} onPick={(s) => { setSpan(s); setBack(0); }} /></div>
      <div className="cn-between cn-nav"><div className="cn-step"><button className="cc-more" aria-label="Earlier" disabled={span === "block" && back >= blocks.length - 1} onClick={() => step(1)}><Icon name="back" className="sm" /></button><b>{name}</b><button className="cc-more" aria-label="Later" disabled={!back} onClick={() => step(-1)}><Icon name="go" className="sm" /></button></div><Tabs label="Show" value={what} options={[["kcal", "Calories"], ["protein", "Protein"], ["carbs", "Carbs"], ["fat", "Fat"], ["water", "Water"]]} onPick={setWhat} /></div>
      <div className={`c-${TONE[what]}`}><DayBars bars={bars} height={190} unit={what === "kcal" ? "kcal" : what === "water" ? "L" : "g"} fmt={(x) => (what === "water" ? (x / 1000).toFixed(1).replace(".", ",") : kcalText(x))} onPick={(d) => d <= today && setOpen(d)} /></div>
      {early && <p className="cc-cell-s">Older than six months isn't loaded here.</p>}
      <div className="cn-split">
        <table className="cn-table n-num"><thead><tr><th>Average a day</th><th>Eaten</th><th>Target</th></tr></thead><tbody>
          {([["Calories", r.kcal, r.target?.kcal, "", "kcal"], ["Protein", r.protein, r.target?.protein, " g", "protein"], ["Carbs", r.carbs, r.target?.carbs, " g", "carbs"], ["Fat", r.fat, r.target?.fat, " g", "fat"], ["Fiber", r.fiber, null, " g", null]] as const).map(([k, a, t, u, w]) => <tr key={k}><td>{w ? <Key t={w} /> : <i className="cn-key" aria-hidden="true" />}{k}</td><td><b>{a == null ? "—" : `${kcalText(a)}${u}`}</b></td><td>{t ? `${kcalText(t)}${u}` : "—"}</td></tr>)}
          <tr><td><Key t="water" />Water</td><td><b>{r.water ? litres(Math.round(r.water / 50) * 50) : "—"}</b></td><td>{r.target?.water ? litres(Math.round(r.target.water / 50) * 50) : "—"}</td></tr>
        </tbody></table>
        <div><div className="cn-between"><b className="cn-k">In words</b><button className="cc-xbtn" onClick={copy}><Icon name="copy" className="sm" />Copy</button></div>{text.map((x) => <p key={x} className="cn-say">{x}</p>)}</div>
      </div>
    </section>
    <Diary v={v} date={open} onDate={setOpen} />
  </>;
}
export function Diary({ v, date, onDate }: { v: View; date: string; onDate: (d: string) => void }) {
  const today = now(), list = v.person.entries.get(date), slots = DEFAULT_MEALS, target = targetOn(v.data, date), type = typeOn(v.data, date), d = v.person.days.get(date), [more, setMore] = useState(false);
  const meals = [...slots, ...[...new Set((list ?? []).map((e) => e.meal))].filter((m) => !slots.some((s) => s.id === m)).map((id) => ({ id, name: slotName(id, v.person.mealPlans, v.person.settings.meals) ?? "Other" }))].map((m) => ({ ...m, items: (list ?? []).filter((e) => e.meal === m.id).sort((a, b) => a.sort - b.sort) })).filter((m) => m.items.length);
  const all = sum(list ?? []), line = (n: ReturnType<typeof sum>) => <><td>{kcalText(n.kcal)}</td><td>{fineText(n.protein)}</td><td>{fineText(n.carbs)}</td><td>{fineText(n.fat)}</td></>;
  return (
    <section className="cn-card">
      <div className="cn-between"><div className="cn-h"><h2>Diary</h2><From who="athlete" /></div><div className="cn-step"><button className="cc-more" aria-label="Day before" onClick={() => onDate(addDays(date, -1))}><Icon name="back" className="sm" /></button><b>{date === today ? "Today" : day(date, { weekday: "long", day: "numeric", month: "long" })}</b><button className="cc-more" aria-label="Day after" disabled={date >= today} onClick={() => onDate(addDays(date, 1))}><Icon name="go" className="sm" /></button></div></div>
      <p className="cc-cell-s">{[type ? DAY_TYPE_LABEL[type] + (d?.day_type ? ", chosen by the athlete" : "") : "", d?.water_ml ? `${litres(+d.water_ml)} water` : "No water logged", v.data.weights.find((w) => w.date === date) ? `${kgText(v.data.weights.find((w) => w.date === date)!.kg)} kg on the scale` : ""].filter(Boolean).join(" · ")}</p>
      {!list ? <p className="cn-say">Loading…</p> : !list.length ? <p className="cn-say">Nothing logged on this day.</p> : <>
        <div className="cn-scroll"><table className="cn-table cn-diary n-num"><thead><tr><th>Food</th><th><Key t="kcal" />kcal</th><th><Key t="protein" />Protein</th><th><Key t="carbs" />Carbs</th><th><Key t="fat" />Fat</th></tr></thead>
          {meals.map((m) => <tbody key={m.id}><tr className="meal"><td><span className="cn-meal"><span className={`c-ic c-${mealLook(m.id)[1]}`}><Icon name={mealLook(m.id)[0]} /></span>{m.name}</span></td>{line(sum(m.items))}</tr>{m.items.map((e: Entry) => <tr key={e.id}><td>{e.name}{e.plan_meal && <span className="cn-frompl">Plan</span>}<span className="cc-cell-s">{e.brand ? `${e.brand}, ` : ""}{amountText(e)}</span></td>{line(itemNutrients(e))}</tr>)}</tbody>)}
          <tfoot><tr><td>Total</td>{line(all)}</tr>{target && <tr className="tgt"><td>Target</td><td>{kcalText(target.kcal)}</td><td>{Math.round(target.protein)}</td><td>{Math.round(target.carbs)}</td><td>{Math.round(target.fat)}</td></tr>}</tfoot></table></div>
        <button className="cn-link" onClick={() => setMore(!more)}>{more ? "Hide other nutrients" : "Other nutrients"}</button>
        {more && <p className="cn-say n-num">{NUTRIENT_KEYS.slice(4).map((k) => `${NUTRIENT_LABEL[k]} ${fineText(all[k] ?? 0)} g`).join(" · ")}. A product without these on its label counts as zero.</p>}
      </>}
    </section>
  );
}

/* ----------------------------------------------------------------- bodyweight --- */
function WeightPanel({ v }: { v: View }) {
  const today = now(), [picked, setR] = useState<Period | null>(null), w = v.data.weights, rhythm = { today, startsOn: v.side.startsOn, blocks: v.side.blocks }, periods = periodsFor(rhythm), r = picked && periods.some(([p]) => p === picked) ? picked : firstPeriod(w, rhythm), plan = planOn(v.data.plans, today);
  const { from, to } = periodDays(r, w, rhythm), points = useMemo(() => trendSeries(w, from, to, today), [w, from, to, today]);
  const last = w[w.length - 1], mean = avg7(w, today) ?? (last ? avg7(w, last.date) : null), rate = weeklyRate(w, today), change = changeOver(w, from, today), look = v.data.meet && v.data.classLimit ? classOutlook(w, v.data.classLimit, v.data.meet.date, today) : null, m = maintenance(v.data, today), rows = weeklyAverages(w, v.side.startsOn).reverse().slice(0, 6);
  const goal = plan?.goal?.kg ? +plan.goal.kg : null, marks: Mark[] = [...(v.data.classLimit ? [{ value: v.data.classLimit, label: v.data.className, strong: true }] : []), ...(goal && goal !== v.data.classLimit ? [{ value: goal, label: `Goal ${kgText(goal)}` }] : [])];
  return (
    <section className="cn-card">
      <div className="cn-between"><div className="cn-h"><h2>Bodyweight</h2><From who="athlete" /></div><Tabs label="Period" value={r} options={periods} onPick={setR} /></div>
      {!w.length ? <p className="cn-say">No weigh-ins yet.</p> : <>
        <div className="cn-facts n-num">
          <div><b>{mean == null ? "—" : kgText(mean)}</b><span>kg, 7-day average</span></div>
          <div><b>{rate == null || !mean ? "—" : `${signed((rate / mean) * 100)}%`}</b><span>a week, last 3 weeks</span></div>
          <div><b>{change == null ? "—" : signed(change)}</b><span>kg since {day(from)}</span></div>
          {look && <div><b>{kgText(Math.abs(look.over))}</b><span>kg {look.over > 0 ? "over" : "under"} {v.data.className}, {meetCountdown(v.data.meet!, today)}</span></div>}
        </div>
        <TrendChart zoom={r} points={points} marks={marks} fmt={(x) => `${kgText(x)} kg`} height={230} />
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
  const c = useCoach(), today = now(), plans = v.person.plans, plan = planOn(plans, today), next = nextPlan(plans, today), running = planOn(v.data.plans, today), old = plans.filter((p) => p !== plan && !(running && p.id === running.id) && p.valid_from < (plan?.valid_from ?? today)).sort((a, b) => b.valid_from.localeCompare(a.valid_from)), [edit, setEdit] = useState<Plan | "new" | null>(null), [all, setAll] = useState(false);
  const own = plan ? null : planOn(withOwnGoals([], v.person.settings), today);
  const draft = (p: Plan) => `plan:${p.id}` in v.live.drafts && !v.by, fresh = (p: Plan) => p.valid_from >= today || draft(p);
  const remove = async (p: Plan) => { if (!confirm("Remove this plan? The one before it stays in place.")) return; const bad = await c.savePlan({ ...p, deleted: true }); showToast(bad ?? "Plan removed"); };
  const Card = ({ p, title, idle }: { p: Plan; title: string; /** what the athlete has while a change waits */ idle?: boolean }) => <div className="cn-plan"><div className="cn-between"><b>{title}</b><span className="cn-tags">{!idle && draft(p) && <Waiting v={v} item={`plan:${p.id}`} />}<span className="cn-tag">{phaseLabel(p.phase)}</span></span></div><p className="cc-cell-s">{p.label ? `${p.label}, from` : "From"} {longDay(p.valid_from)}{p.goal?.kg ? `, goal ${kgText(+p.goal.kg)} kg${p.goal.by ? ` by ${day(p.goal.by)}` : ""}` : ""}</p><PlanTable p={p} />{p.targets.base.water > 0 && <p className="cc-cell-s n-num">Water {litres(+p.targets.base.water)}</p>}{p.message && <p className="cn-say">{p.message}</p>}{!idle && fresh(p) && !v.by && <div className="cn-acts"><button className="cc-xbtn" onClick={() => setEdit(p)}>Change</button><button className="cc-xbtn" onClick={() => void remove(p)}>Remove</button></div>}</div>;
  return (
    <section className="cc-panel">
      <div className="cn-h"><h2>Daily targets</h2><From who="coach" /></div>
      {running && plan && draft(plan) && <Card p={running} title="Now" idle />}
      {plan ? <Card p={plan} title={draft(plan) ? "Once published" : "Now"} /> : own ? <><p className="cn-say">No plan yet. {v.client.name.split(" ")[0]} set this goal for themselves; {v.by ? "a first plan" : "your first plan"} takes its place.</p><PlanTable p={own} /></> : <p className="cn-say">No plan yet. The athlete can log, {v.by || c.me.nutritionist ? "and gets targets with the first plan." : "and set a goal of their own until you make one."}</p>}
      {next && <Card p={next} title="Next" />}
      {!v.by && <button className="cc-mini cc-mini-solid cn-full" onClick={() => setEdit("new")}>{plans.length ? "New plan" : c.me.nutritionist ? "Make the first plan" : "Recommend calories and macros"}</button>}
      {old.length > 0 && <><button className="cn-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide earlier plans" : `Earlier plans (${old.length})`}</button>{all && old.map((p) => <Card key={p.id} p={p} title={longDay(p.valid_from)} />)}</>}
      {edit && <PlanEditor v={v} edit={edit === "new" ? undefined : edit} onClose={(msg) => { setEdit(null); if (msg) showToast(msg); }} />}
    </section>
  );
}

/* ---------------------------------------------------------------------- notes --- */
function NotesPanel({ v }: { v: View }) {
  const c = useCoach(), asks = c.asks(v.userId).length, who = v.by && firstName(v.by), [tab, setTab] = useState<"message" | "private">(asks || v.by ? "private" : "message"), [text, setText] = useState(""), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null);
  const list = v.person.notes.filter((n) => n.kind === tab && !n.week).sort((a, b) => a.created_at.localeCompare(b.created_at)), un = v.person.notes.filter((n) => n.from_athlete && !n.seen_at).length;
  useEffect(() => { if ((tab === "message" && un) || (tab === "private" && asks)) void c.seen(v.userId); }, [un, asks, tab, v.userId]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [list.length, tab]);
  const send = async () => {
    const t = text.trim(); if (!t || busy) return;
    setBusy(true);
    const n: Note = { id: uid(), user_id: v.userId, author: c.me.userId, author_name: c.me.name.slice(0, 80), from_athlete: false, kind: tab, text: t.slice(0, 4000), created_at: new Date().toISOString(), seen_at: null, deleted: false, client_at: 0 }, bad = await c.saveNote(n);
    setBusy(false);
    if (bad) { showToast(bad); return; }
    setText("");
  };
  return (
    <section className="cc-panel">
      <div className="cn-between"><Tabs label="Notes" value={tab} options={[["message", "Messages"], ["private", "Coach notes"]]} onPick={setTab} />{tab === "private" && <From who="private" />}</div>
      <div className="cn-notes" ref={box}>{!list.length && <p className="cn-say">{tab === "message" ? "No messages yet." : who ? `Only the coaches of this athlete and ${who} can read these.` : "Only nutrition coaches of this athlete can read these."}</p>}
        {list.map((n) => <div key={n.id} className={`cn-bub${n.from_athlete ? "" : " me"}`}><p>{n.text}</p><span className="cc-cell-s">{n.from_athlete ? v.client.name.split(" ")[0] : n.author === c.me.userId ? "You" : n.author_name}, {new Date(n.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}{!n.from_athlete && tab === "message" && n.seen_at ? ", seen" : ""}{n.author === c.me.userId && <button className="cn-link" onClick={() => { if (confirm("Remove this note?")) void c.saveNote({ ...n, deleted: true }).then((bad) => bad && showToast(bad)); }}>Remove</button>}</span></div>)}</div>
      <textarea className="cc-db-search" rows={3} maxLength={4000} aria-label={tab === "message" ? "Message to the athlete" : "Note for coaches"} placeholder={tab === "message" ? `Message to ${v.client.name.split(" ")[0]}` : who ? `Suggestion or question for ${who}` : "Note for yourself and other nutrition coaches"} value={text} onChange={(e) => setText(e.target.value)} />
      {tab === "message" && <p className="cc-cell-s">The athlete's app doesn't show messages now, so this gives no notification either. Use your usual chat for anything the athlete has to read.</p>}
      <button className="cc-mini cn-full" disabled={!text.trim() || busy} onClick={() => void send()}>{tab === "message" ? "Save message" : "Save note"}</button>
    </section>
  );
}
