import { useState } from "react";
import { signOut } from "../../../lib/auth/authClient";
import { addDays, fineText, kcalText, kgText, uid, weekStart } from "../../../lib/nutrition/calc";
import { oddSweat, sweat, type Sweat } from "../../../lib/nutrition/sweat";
import { ACTIVITIES, type Activity, type Checkin as Answers, type CheckinField, type Endurance, type Note, type SweatTest } from "../../../lib/nutrition/types";
import { activityName, answered, ASKED, CHECKIN, GROUPS, inRange, SUPP } from "./checkin";
import { authorName, DataSheet, MessagesSheet } from "./More";
import { dayName, longDate, shortDate, useNutri } from "./state";
import { I, Num, Seg, Sheet, SheetHead, Tile } from "./ui";

const TESTS = 3; // sweat tests shown before "show all"
const enduranceLine = (e: Endurance) => [e.speed_kmh != null && `${fineText(+e.speed_kmh)} km/h`, e.heart_rate != null && `${Math.round(+e.heart_rate)} bpm`, e.kcal != null && `${kcalText(+e.kcal)} kcal`].filter(Boolean).join(" · ");

/** How the day went, and what the coach should know about the week to come. */
export function Checkin({ date: picked, setDate, onlyModule }: { date: string; setDate: (d: string) => void; onlyModule: boolean }) {
  const n = useNutri(), date = picked > n.today ? n.today : picked, answers = n.data.days.get(date)?.checkin ?? {}, done = answered(answers);
  const [form, setForm] = useState(false), [run, setRun] = useState<Endurance | "new" | null>(null), [test, setTest] = useState<SweatTest | "new" | null>(null), [all, setAll] = useState(false), [sheet, setSheet] = useState<"" | "messages" | "data">("");
  const live = n.store.all("nutri_sessions").filter((s) => !s.deleted).sort((a, b) => b.date.localeCompare(a.date) || b.sort - a.sort);
  const runs = live.filter((s): s is Endurance => s.kind === "endurance" && s.date === date).reverse(), tests = live.filter((s): s is SweatTest => s.kind === "sweat");
  return <>
    <div className="n-between nu-day"><div><h1>Check-in</h1><span className="n-2">{dayName(date, n.today)}, {longDate(date)}</span></div>
      {n.checkinOn && <div style={{ display: "flex", gap: 8 }}><button className="n-round" aria-label="Day before" onClick={() => setDate(addDays(date, -1))}><I n="back" /></button><button className="n-round" aria-label="Day after" disabled={date >= n.today} style={{ opacity: date >= n.today ? 0.35 : 1 }} onClick={() => setDate(addDays(date, 1))}><I n="go" /></button></div>}</div>

    {!n.checkinOn ? <section className="nu-off"><Tile n="lock" tone="blue" /><span className="t"><b>Check-ins are off right now</b><span className="n-s">Only your coach can turn them on. You don't have to do anything: once they are on, you fill them in here.</span></span></section> : <>
      <section className="nu-meal c-coral" aria-label="Daily check-in">
        <button className="n-row" style={{ padding: "4px 0" }} onClick={() => setForm(true)}><Tile n={done ? "check" : "care"} tone={done ? "green" : "coral"} /><span className="t"><b>Daily check-in</b><span className="n-s">{done ? `${done} of ${ASKED.length} filled in, tap to change` : "Weight, supplements, sleep, how you feel"}</span></span><I n="go" cls="go" /></button>
        {done > 0 && <span className="n-prog nu-done" role="img" aria-label={`${done} of ${ASKED.length} filled in`}><i style={{ width: `${(done / ASKED.length) * 100}%` }} /></span>}
      </section>

      <section className="nu-meal c-blue" aria-label="Endurance training">
        <div className="n-head"><Tile n="run" tone="blue" /><div className="ti" style={{ flex: 1, minWidth: 0 }}><h2>Endurance training</h2><span className="n-s">{runs.length ? `${runs.length} session${runs.length === 1 ? "" : "s"}` : "None on this day"}</span></div><button className="n-round sm nu-plus" aria-label="Add an endurance session" onClick={() => setRun("new")}><I n="plus" /></button></div>
        {runs.map((e) => <button key={e.id} className="n-row sm" onClick={() => setRun(e)}><span className="t"><b>{activityName(e.activity)}</b><span className="n-s n-num">{enduranceLine(e) || "Tap to add speed or heart rate"}</span></span><span className="v n-num">{fineText(+e.minutes)} min</span></button>)}
      </section>

      <section className="nu-meal c-cyan" aria-label="Sweat tests">
        <div className="n-head"><Tile n="drop" tone="cyan" /><div className="ti" style={{ flex: 1, minWidth: 0 }}><h2>Sweat test</h2><span className="n-s">Weigh before and after training</span></div><button className="n-round sm nu-plus" aria-label="Add a sweat test" onClick={() => setTest("new")}><I n="plus" /></button></div>
        {(all ? tests : tests.slice(0, TESTS)).map((t) => { const r = sweat(+t.kg_before, +t.kg_after, +t.fluid_ml)!; return <button key={t.id} className="n-row sm" onClick={() => setTest(t)}><span className="t"><b>{t.training === "strength" ? "Strength" : "Endurance"}</b><span className="n-s n-num">{shortDate(t.date)} · {kgText(r.pct)}% of body weight</span></span><span className="v n-num">± {kgText(r.loss)} L</span></button>; })}
        {tests.length > TESTS && <button className="n-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${tests.length}`}</button>}
      </section>
    </>}

    <WeekNote onMessages={() => setSheet("messages")} />

    <div className="nu-foot"><button className="n-link" onClick={() => setSheet("data")}>My data and privacy</button>{onlyModule && <button className="n-link" onClick={() => { if (confirm("Log out of the app?")) void signOut(); }}>Log out</button>}</div>

    {form && <CheckinForm date={date} had={answers} onClose={() => setForm(false)} />}
    {run && <EnduranceSheet date={date} had={run === "new" ? null : run} onClose={() => setRun(null)} />}
    {test && <SweatSheet date={date} had={test === "new" ? null : test} onClose={() => setTest(null)} />}
    {sheet === "messages" && <MessagesSheet onClose={() => setSheet("")} />}
    {sheet === "data" && <DataSheet onClose={() => setSheet("")} />}
  </>;
}

/* ------------------------------------------------------------- the daily questions --- */
type Draft = Partial<Record<CheckinField, number | null>> & { supp_note?: string | null };
function CheckinForm({ date, had, onClose }: { date: string; had: Answers; onClose: () => void }) {
  const n = useNutri(), [v, setV] = useState<Draft>({ ...had }), set = (f: CheckinField, x: number | null) => setV((o) => ({ ...o, [f]: x }));
  const wrong = ASKED.find((f) => !inRange(f, v[f])), changed = [...ASKED, "supp_note" as const].some((f) => (v[f] ?? null) !== (had[f] ?? null));
  const field = (f: CheckinField) => {
    const c = CHECKIN[f], x = v[f] ?? null;
    if (f === "supp") return <div key={f}><span className="n-label">Did you follow your supplement routine?</span><div className="nu-five three">{[3, 2, 1].map((k) => <button key={k} type="button" className={x === k ? "on" : ""} aria-pressed={x === k} onClick={() => set(f, x === k ? null : k)}>{SUPP[k - 1]}</button>)}</div>
      <label className="n-label" htmlFor="ck-supp">Missed or changed something? <span className="n-s">optional</span></label><input id="ck-supp" className="n-field" maxLength={500} autoComplete="off" placeholder="Forgot the creatine" value={v.supp_note ?? ""} onChange={(e) => setV((o) => ({ ...o, supp_note: e.target.value || null }))} /></div>;
    if (c.pick === "row") return <div key={f} role="group" aria-label={c.name}><span className="n-label">{c.name}{c.optional && <span className="n-s"> {c.optional}</span>}</span><div className="nu-five n-num">{c.scale!.map((t, i) => <button key={t} type="button" className={x === i + 1 ? "on" : ""} aria-pressed={x === i + 1} aria-label={`${i + 1}, ${t}`} onClick={() => set(f, x === i + 1 ? null : i + 1)}>{i + 1}</button>)}</div><div className="nu-ends n-s">{x ? <span className="is">{c.scale![x - 1]}</span> : <><span>{c.scale![0]}</span><span>{c.scale![4]}</span></>}</div></div>;
    if (c.pick === "list") return <label key={f} className="nu-num"><span className="n-label">{c.name}</span><select className="n-field nu-sel" value={x ?? ""} onChange={(e) => set(f, e.target.value ? +e.target.value : null)}><option value="">Choose</option>{c.scale!.map((t, i) => <option key={t} value={i + 1}>{t}</option>)}</select></label>;
    return <Num key={f} label={c.name} unit={c.unit} value={x} bad={!inRange(f, x)} onValue={(k) => set(f, k == null ? null : c.whole ? Math.round(k) : k)} />;
  };
  return (
    <Sheet full label="Daily check-in" onClose={onClose}>{(close) => { const leave = () => { if (!changed || confirm("Close without saving?")) close(); }; return <>
      <div className="nu-top"><h2>Daily check-in</h2><button className="n-round" aria-label="Close" onClick={leave}><I n="x" /></button></div>
      <form className="nu-form" onSubmit={(e) => { e.preventDefault(); if (wrong) return; const { ...checkin } = v; close(() => { n.store.setDay(date, { checkin }); n.say("Check-in saved"); }); }}>
        <div className="n-view">
          <p className="n-s">{dayName(date, n.today)}, {longDate(date)}. Skip what doesn't apply.</p>
          {GROUPS.map((g) => <section key={g.title} className="nu-group"><h3 className="n-sub">{g.title}</h3>{g.sub && <p className="n-s">{g.sub}</p>}{g.fields.length > 1 && !g.fields.some((f) => CHECKIN[f].pick === "row") ? <div className="nu-grid">{g.fields.map(field)}</div> : g.title === "Sleep and recovery" ? <><div className="nu-grid">{g.fields.slice(0, 2).map(field)}</div>{g.fields.slice(2).map(field)}</> : g.fields.map(field)}</section>)}
        </div>
        <div className="nu-dock">{wrong && <p className="nu-warn" role="alert" style={{ margin: "0 0 10px" }}>{CHECKIN[wrong].name}: this number can't be right.</p>}<button className="n-btn" disabled={!!wrong || !changed}>Save check-in</button></div>
      </form>
    </>; }}</Sheet>
  );
}

/* ------------------------------------------------------------- endurance, sweat test --- */
function EnduranceSheet({ date, had, onClose }: { date: string; had: Endurance | null; onClose: () => void }) {
  const n = useNutri(), num = (x: number | null | undefined) => (x == null ? null : +x);
  const [activity, setActivity] = useState<Activity>(had?.activity ?? "running"), [min, setMin] = useState(num(had?.minutes)), [speed, setSpeed] = useState(num(had?.speed_kmh)), [hr, setHr] = useState(num(had?.heart_rate)), [kcal, setKcal] = useState(num(had?.kcal));
  const bad = { min: min != null && !(min > 0 && min <= 1440), speed: speed != null && !(speed > 0 && speed <= 120), hr: hr != null && !(hr >= 25 && hr <= 250), kcal: kcal != null && kcal > 20000 }, ok = min != null && !Object.values(bad).some(Boolean);
  const save = () => { n.store.put("nutri_sessions", { id: had?.id ?? uid(), user_id: n.userId, date: had?.date ?? date, kind: "endurance", sort: had ? +had.sort : Date.now(), activity, minutes: min!, speed_kmh: speed, heart_rate: hr, kcal, deleted: false }); n.say(`${activityName(activity)} saved`); };
  return (
    <Sheet label="Endurance session" onClose={onClose}>{(close) => <>
      <SheetHead title={had ? "Edit session" : "Endurance session"} sub={`${dayName(had?.date ?? date, n.today)}, ${longDate(had?.date ?? date)}`} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(save); }}>
        <label className="nu-num"><span className="n-label">Activity type</span><select className="n-field nu-sel" value={activity} onChange={(e) => setActivity(e.target.value as Activity)}>{ACTIVITIES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <div className="nu-grid"><Num label="Duration" unit="min" value={min} bad={bad.min} onValue={setMin} /><Num optional label="Average speed" unit="km/h" value={speed} bad={bad.speed} onValue={setSpeed} /><Num optional label="Avg heart rate" unit="bpm" value={hr} bad={bad.hr} onValue={setHr} /><Num optional label="Energy, est." unit="kcal" value={kcal} bad={bad.kcal} onValue={setKcal} /></div>
        <button className="n-btn" style={{ marginTop: 18 }} disabled={!ok}>Save</button>
      </form>
      {had && <button className="n-quiet n-bad" onClick={() => close(() => { n.store.put("nutri_sessions", { ...had, deleted: true }); n.say("Session removed", () => n.store.put("nutri_sessions", { ...had, deleted: false })); })}>Remove this session</button>}
    </>}</Sheet>
  );
}

export const SweatFacts = ({ r }: { r: Sweat | null }) => <div className="nu-facts three n-num" aria-live="polite">{([["Weight change", r && `${kgText(Math.abs(r.change), 2)} kg`, r && Math.abs(r.change) >= 0.005 ? (r.change > 0 ? "lost" : "gained") : ""], ["Est. sweat loss", r && `${r.loss < 0 ? "−" : ""}${kgText(Math.abs(r.loss), 2)} L`, ""], ["Of body weight", r && `${kgText(Math.abs(r.pct))}%`, r && Math.abs(r.pct) >= 0.05 ? (r.pct > 0 ? "lost" : "gained") : ""]] as const).map(([k, v, s]) => <div key={k}><b>{v ?? "—"}</b><span className="n-s">{k}{s && `, ${s}`}</span></div>)}</div>;
function SweatSheet({ date: day, had, onClose }: { date: string; had: SweatTest | null; onClose: () => void }) {
  const n = useNutri(), [date, setDate] = useState(had?.date ?? day), [training, setTraining] = useState<"strength" | "endurance">(had?.training ?? "strength"), [before, setBefore] = useState<number | null>(had ? +had.kg_before : null), [after, setAfter] = useState<number | null>(had ? +had.kg_after : null), [fluid, setFluid] = useState<number | null>(had ? +had.fluid_ml : null);
  const kg = (x: number | null) => x != null && x >= 30 && x <= 300, r = kg(before) && kg(after) ? sweat(before, after, fluid) : null, ok = !!r && fluid! <= 20000;
  const save = () => { n.store.put("nutri_sessions", { id: had?.id ?? uid(), user_id: n.userId, date, kind: "sweat", sort: had ? +had.sort : Date.now(), training, kg_before: before!, kg_after: after!, fluid_ml: Math.round(fluid!), deleted: false }); n.say("Sweat test saved"); };
  return (
    <Sheet label="Sweat test" onClose={onClose}>{(close) => <>
      <SheetHead title={had ? "Edit sweat test" : "Sweat test"} sub="Same scale, dry, in as little clothing as possible." onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(save); }}>
        <Seg label="Training type" value={training} options={[["strength", "Strength"], ["endurance", "Endurance"]]} onPick={setTraining} style={{ marginTop: 14 }} />
        <div className="nu-grid"><Num label="Weight before" unit="kg" value={before} bad={before != null && before > 300} onValue={setBefore} /><Num label="Weight after" unit="kg" value={after} bad={after != null && after > 300} onValue={setAfter} /><Num label="Fluid during training" unit="ml" value={fluid} bad={(fluid ?? 0) > 20000} onValue={setFluid} /><label className="nu-num"><span className="n-label">Training date</span><input type="date" className="n-field" max={n.today} value={date} onChange={(e) => e.target.value && e.target.value <= n.today && setDate(e.target.value)} /></label></div>
        <SweatFacts r={r} />
        {r && oddSweat(r) ? <p className="nu-warn" style={{ marginTop: 0 }}>That is an unusual result. Check the weights and the fluid.</p> : <p className="n-s">An estimate: food, toilet visits and wet clothes change your weight too. Nothing to drink? Fill in 0.</p>}
        <button className="n-btn" style={{ marginTop: 14 }} disabled={!ok}>Save test</button>
      </form>
      {had && <button className="n-quiet n-bad" onClick={() => close(() => { n.store.put("nutri_sessions", { ...had, deleted: true }); n.say("Sweat test removed", () => n.store.put("nutri_sessions", { ...had, deleted: false })); })}>Remove this test</button>}
    </>}</Sheet>
  );
}

/* ------------------------------------------------------------------ notes to coach --- */
/** One note per athlete per week: the same id on every device, so two phones never make two. */
export const weekNoteId = (userId: string, week: string) => `${userId.slice(0, 24)}${week.replace(/-/g, "")}0000`;
const TOPICS = ["Restaurant", "Social event", "Holiday", "Travel", "Training change", "Busy workdays", "Competition", "Other"];
const drafts = new Map<string, string>(); // typed but not sent: still there after looking at another page
function WeekNote({ onMessages }: { onMessages: () => void }) {
  const n = useNutri(), now = weekStart(n.today, n.side.startsOn), next = addDays(now, 7), [week, setWeek] = useState(next), id = weekNoteId(n.userId, week), row = n.store.get("nutri_notes", id), had = row && !row.deleted ? row : null;
  const [, draw] = useState(0), text = drafts.get(id) ?? had?.text ?? "", write = (t: string) => { drafts.set(id, t.slice(0, 4000)); draw((x) => x + 1); }, changed = text.trim() !== (had?.text ?? "");
  const messages = n.store.all("nutri_notes").filter((m) => !m.deleted && !m.week).length;
  const save = () => {
    const t = text.trim(), base: Omit<Note, "client_at"> = { id, user_id: n.userId, author: n.userId, author_name: authorName(n.athleteId), from_athlete: true, kind: "message", text: t || had!.text, created_at: had?.created_at ?? new Date().toISOString(), seen_at: null, deleted: !t, week };
    n.store.put("nutri_notes", base); drafts.delete(id); n.say(t ? (had ? "Note updated" : "Sent to your coach") : "Note removed");
  };
  const topic = (t: string) => { write(`${text}${text && !text.endsWith("\n") ? "\n" : ""}${t}: `); const el = document.getElementById("wk-note") as HTMLTextAreaElement | null; setTimeout(() => { el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); }, 0); };
  return (
    <section className="nu-meal c-violet" aria-label="Notes to coach">
      <div className="n-head"><Tile n="note" tone="violet" /><div className="ti" style={{ flex: 1, minWidth: 0 }}><h2>Notes to coach</h2><span className="n-s">Week of {new Date(`${week}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}</span></div></div>
      <Seg label="Week" value={week === now ? "now" : "next"} options={[["next", "Next week"], ["now", "This week"]]} onPick={(w) => setWeek(w === "now" ? now : next)} style={{ marginTop: 10 }} />
      <p className="n-s" style={{ marginTop: 12 }}>Anything special coming up that touches your food or training?</p>
      <div className="nu-chips nu-topics">{TOPICS.map((t) => <button key={t} type="button" onClick={() => topic(t)}>{t}</button>)}</div>
      <textarea id="wk-note" className="n-field nu-weeknote" aria-label="Notes to coach" placeholder="Dinner out on Friday, a long drive on Saturday…" maxLength={4000} value={text} onChange={(e) => write(e.target.value)} />
      {had && <p className="n-s" style={{ marginTop: 8 }}>Sent {new Date(had.created_at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}{had.seen_at ? ", seen by your coach" : ""}{changed ? ". Your changes aren't sent yet." : ""}</p>}
      <button className="n-btn" style={{ marginTop: 10 }} disabled={!changed} onClick={save}>{!had ? "Send to coach" : !text.trim() ? "Remove note" : "Save changes"}</button>
      {messages > 0 && <button className="n-link" onClick={onMessages}>Messages from your coach</button>}
    </section>
  );
}
