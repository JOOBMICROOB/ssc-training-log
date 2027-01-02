import { LOCALE, T } from "../../../lib/i18n";
import { useState } from "react";
import { addDays, fineText, kcalText, kgText, uid, weekStart } from "../../../lib/nutrition/calc";
import { oddSweat, sweat, type Sweat } from "../../../lib/nutrition/sweat";
import { ACTIVITIES, type WhyKey, type Activity, type Checkin as Answers, type CheckinField, type Endurance, type Note, type SweatTest } from "../../../lib/nutrition/types";
import { activityName, askedOf, CHECKIN, checkinStatus, GROUPS, inRange, missingWhy, needsWhy, STATUS_TEXT, SUPP, WHY_NOTE, reasonsFor, whyAsk, whyKey, whyParts, whyShown, whyText } from "./checkin";
import { authorName } from "./More";
import { WeeklyCard } from "./Weekly";
import { dayName, longDate, shortDate, useNutri } from "./state";
import { I, Num, Seg, Sheet, SheetHead, Tile, Topics } from "./ui";

const TESTS = 3; // sweat tests shown before "show all"
const enduranceLine = (e: Endurance) => [e.speed_kmh != null && T`${fineText(+e.speed_kmh)} km/h`, e.heart_rate != null && `${Math.round(+e.heart_rate)} bpm`, e.kcal != null && `${kcalText(+e.kcal)} kcal`].filter(Boolean).join(" · ");

/** How the day went, and what the coach should know about the week to come. */
export function Checkin({ date: picked, setDate }: { date: string; setDate: (d: string) => void }) {
  const n = useNutri(), date = picked > n.today ? n.today : picked, answers = n.data.days.get(date)?.checkin ?? {}, st = checkinStatus(n.checkinOn, answers, n.guide.checkin?.off), done = st.state === "done";
  const [form, setForm] = useState(false), [run, setRun] = useState<Endurance | "new" | null>(null), [test, setTest] = useState<SweatTest | "new" | null>(null), [all, setAll] = useState(false);
  const live = n.store.all("nutri_sessions").filter((s) => !s.deleted).sort((a, b) => b.date.localeCompare(a.date) || b.sort - a.sort);
  const runs = live.filter((s): s is Endurance => s.kind === "endurance" && s.date === date).reverse(), tests = live.filter((s): s is SweatTest => s.kind === "sweat");
  return <>
    <div className="n-between nu-day"><div><h1>{T("Check-in")}</h1><span className="n-2">{dayName(date, n.today)}, {longDate(date)}</span></div>
      {n.checkinOn && <div style={{ display: "flex", gap: 8 }}><button className="n-round" aria-label={T("Day before")} onClick={() => setDate(addDays(date, -1))}><I n="back" /></button><button className="n-round" aria-label={T("Day after")} disabled={date >= n.today} style={{ opacity: date >= n.today ? 0.35 : 1 }} onClick={() => setDate(addDays(date, 1))}><I n="go" /></button></div>}</div>

    {!n.checkinOn ? <section className="nu-off"><Tile n="lock" tone="blue" /><span className="t"><b>{T("Check-ins are off right now")}</b><span className="n-s">{T("Only your coach can turn them on. You don't have to do anything: once they are on, you fill them in here.")}</span></span></section> : <>
      <WeeklyCard />
      {st.state !== "off" && <section className="nu-meal c-coral" aria-label={T("Daily check-in")}>
        <button className="n-row" style={{ padding: "4px 0" }} onClick={() => setForm(true)}><Tile n={done ? "check" : "care"} tone={done ? "green" : "coral"} /><span className="t"><b>{T("Daily check-in")}</b><span className="n-s">{STATUS_TEXT[st.state]}{st.filled > 0 ? T`, ${st.filled} of ${st.of} filled in` : ""}</span></span><I n="go" cls="go" /></button>
        {st.state === "part" && <span className="n-prog nu-done" role="img" aria-label={T`${st.filled} of ${st.of} filled in`}><i style={{ width: `${(st.filled / st.of) * 100}%` }} /></span>}
      </section>}

      <section className="nu-meal c-blue" aria-label={T("Endurance training")}>
        <div className="n-head"><Tile n="run" tone="blue" /><div className="ti" style={{ flex: 1, minWidth: 0 }}><h2>{T("Endurance training")}</h2><span className="n-s">{runs.length ? T`${runs.length} session${runs.length === 1 ? "" : "s"}` : T("None on this day")}</span></div><button className="n-round sm nu-plus" aria-label={T("Add an endurance session")} onClick={() => setRun("new")}><I n="plus" /></button></div>
        {runs.map((e) => <button key={e.id} className="n-row sm" onClick={() => setRun(e)}><span className="t"><b>{activityName(e.activity)}</b><span className="n-s n-num">{enduranceLine(e) || T("Tap to add speed or heart rate")}</span></span><span className="v n-num">{fineText(+e.minutes)} min</span></button>)}
      </section>

      <section className="nu-meal c-cyan" aria-label={T("Sweat tests")}>
        <div className="n-head"><Tile n="drop" tone="cyan" /><div className="ti" style={{ flex: 1, minWidth: 0 }}><h2>{T("Sweat test")}</h2><span className="n-s">{T("Weigh before and after training")}</span></div><button className="n-round sm nu-plus" aria-label={T("Add a sweat test")} onClick={() => setTest("new")}><I n="plus" /></button></div>
        {(all ? tests : tests.slice(0, TESTS)).map((t) => { const r = sweat(+t.kg_before, +t.kg_after, +t.fluid_ml)!; return <button key={t.id} className="n-row sm" onClick={() => setTest(t)}><span className="t"><b>{t.training === "strength" ? T("Strength") : T("Endurance")}</b><span className="n-s n-num">{T`${shortDate(t.date)} · ${kgText(r.pct)}% of body weight`}</span></span><span className="v n-num">± {kgText(r.loss)} L</span></button>; })}
        {tests.length > TESTS && <button className="n-link" onClick={() => setAll(!all)}>{all ? T("Show fewer") : T`Show all ${tests.length}`}</button>}
      </section>
    </>}

    <WeekNote />


    {form && <CheckinForm date={date} had={answers} onClose={() => setForm(false)} />}
    {run && <EnduranceSheet date={date} had={run === "new" ? null : run} onClose={() => setRun(null)} />}
    {test && <SweatSheet date={date} had={test === "new" ? null : test} onClose={() => setTest(null)} />}
  </>;
}

/* ------------------------------------------------------------- the daily questions --- */
type Draft = Partial<Record<CheckinField, number | null>> & { supp_note?: string | null } & Partial<Record<WhyKey, string | null>>;
export function CheckinForm({ date, had, onClose }: { date: string; had: Answers; onClose: () => void }) {
  const n = useNutri(), asked = askedOf(n.guide.checkin?.off), [v, setV] = useState<Draft>({ ...had }), [why, setWhy] = useState<CheckinField | null>(null);
  const set = (f: CheckinField, x: number | null) => setV((o) => ({ ...o, [f]: x }));
  /** An answer that stands out asks why right away, once: with a reason already there it stays quiet. */
  const ask = (f: CheckinField, x: number | null) => { if (needsWhy(f, x) && !v[whyKey(f)]?.trim()) setWhy(f); };
  const choose = (f: CheckinField, x: number | null) => { set(f, x); ask(f, x); };
  const Why = ({ f }: { f: CheckinField }) => (needsWhy(f, v[f]) ? <button type="button" className={`nu-why${v[whyKey(f)]?.trim() ? "" : " need"}`} onClick={() => setWhy(f)}><I n={v[whyKey(f)]?.trim() ? "edit" : "note"} sm /><span>{whyShown(v[whyKey(f)]?.trim() ?? "") || (missingWhy([f], v, had) ? T("Tap why, so you can save") : T("Tap why"))}</span></button> : null);
  const wrong = asked.find((f) => !inRange(f, v[f])), missing = missingWhy(asked, v, had), changed = [...asked, ...asked.map(whyKey), "supp_note" as const].some((f) => (v[f] ?? null) !== (had[f] ?? null));
  const field = (f: CheckinField) => {
    const c = CHECKIN[f], x = v[f] ?? null;
    if (f === "supp") return <div key={f}><span className="n-label">{T("Did you follow your supplement routine?")}</span><div className="nu-five three">{[3, 2, 1].map((k) => <button key={k} type="button" className={x === k ? "on" : ""} aria-pressed={x === k} onClick={() => set(f, x === k ? null : k)}>{SUPP[k - 1]}</button>)}</div>
      <label className="n-label" htmlFor="ck-supp">{T("Missed or changed something?")}</label><input id="ck-supp" className="n-field" maxLength={500} autoComplete="off" placeholder={T("Forgot the creatine")} value={v.supp_note ?? ""} onChange={(e) => setV((o) => ({ ...o, supp_note: e.target.value || null }))} /></div>;
    if (c.pick === "row") return <div key={f} role="group" aria-label={c.name}><span className="n-label">{c.name}</span><div className="nu-five n-num">{c.scale!.map((t, i) => <button key={t} type="button" className={x === i + 1 ? "on" : ""} aria-pressed={x === i + 1} aria-label={`${i + 1}, ${t}`} onClick={() => choose(f, x === i + 1 ? null : i + 1)}>{i + 1}</button>)}</div><div className="nu-ends n-s">{x ? <span className="is">{c.scale![x - 1]}</span> : <><span>{c.scale![0]}</span><span>{c.scale![4]}</span></>}</div><Why f={f} /></div>;
    if (c.pick === "list") return <div key={f}><label className="nu-num"><span className="n-label">{c.name}</span><select className="n-field nu-sel" value={x ?? ""} onChange={(e) => choose(f, e.target.value ? +e.target.value : null)}><option value="">{T("Choose")}</option>{c.scale!.map((t, i) => <option key={t} value={i + 1}>{i + 1}. {t}</option>)}</select></label><Why f={f} /></div>;
    if (f === "sleep_hours") return <div key={f} style={needsWhy(f, x) ? { gridColumn: "1 / -1" } : undefined}><Num label={c.name} unit={c.unit} value={x} bad={!inRange(f, x)} onValue={(k) => set(f, k)} onDone={() => { if (inRange(f, x)) ask(f, x); }} /><Why f={f} /></div>;
    return <Num key={f} label={c.name} unit={c.unit} value={x} bad={!inRange(f, x)} onValue={(k) => set(f, k == null ? null : c.whole ? Math.round(k) : k)} />;
  };
  return (
    <Sheet full label={T("Daily check-in")} onClose={onClose}>{(close) => { const leave = () => { if (!changed || confirm(T("Close without saving?"))) close(); }; return <>
      <div className="nu-top"><h2>{T("Daily check-in")}</h2><button className="n-round" aria-label={T("Close")} onClick={leave}><I n="x" /></button></div>
      <form className="nu-form" onSubmit={(e) => { e.preventDefault(); if (wrong) return; if (missing) { setWhy(missing); return; } close(() => { n.store.setDay(date, { checkin: withWhy(v) }); n.say(T("Check-in saved")); }); }}>
        <div className="n-view">
          <p className="n-s">{T`${dayName(date, n.today)}, ${longDate(date)}. Skip what doesn't apply. Your strength coach only sees your average sleep, stress and recovery.`}</p>
          {GROUPS.map((g) => ({ ...g, fields: g.fields.filter((f) => asked.includes(f)) })).filter((g) => g.fields.length).map((g) => <section key={g.title} className="nu-group"><h3 className="n-sub">{g.title}</h3>{g.sub && <p className="n-s">{g.sub}</p>}{g.fields.length > 1 && !g.fields.some((f) => CHECKIN[f].pick === "row") ? <div className="nu-grid">{g.fields.map(field)}</div> : g.fields.includes("sleep_hours") ? <><div className="nu-grid">{g.fields.filter((f) => !CHECKIN[f].pick).map(field)}</div>{g.fields.filter((f) => CHECKIN[f].pick).map(field)}</> : g.fields.map(field)}</section>)}
        </div>
        <div className="nu-dock">{wrong && <p className="nu-warn" role="alert" style={{ margin: "0 0 10px" }}>{T`${CHECKIN[wrong].name}: this number can't be right.`}</p>}<button className="n-btn" disabled={!!wrong || !changed}>{T("Save check-in")}</button></div>
      </form>
      {why && <WhySheet f={why} value={v[why]!} text={v[whyKey(why)] ?? ""} onSave={(t) => setV((o) => ({ ...o, [whyKey(why)]: t }))} onClose={() => setWhy(null)} />}
    </>; }}</Sheet>
  );
}

/** Words only stay with an answer that still needs them: after 2 became 4 they are gone. */
const withWhy = (v: Draft): Draft => { const out: Draft = { ...v }; for (const f of Object.keys(CHECKIN) as CheckinField[]) if (v[whyKey(f)] != null && !needsWhy(f, v[f])) out[whyKey(f)] = null; return out; };
function WhySheet({ f, value, text, onSave, onClose }: { f: CheckinField; value: number; text: string; onSave: (t: string) => void; onClose: () => void }) {
  const [had] = useState(() => whyParts(text)), [picked, setPicked] = useState(had.picked), [note, setNote] = useState(had.note), c = CHECKIN[f], out = whyText(picked, note);
  return (
    <Sheet label={T`${c.name}: tell why`} onClose={onClose}>{(close) => <>
      <SheetHead title={c.name} sub={c.scale ? T`${value} of 5, ${c.scale[value - 1].toLowerCase()}` : T`${fineText(value)} hours`} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (out) close(() => onSave(out)); }}>
        <p className="n-lead" style={{ margin: "10px 0 0" }}>{whyAsk(f)}</p>
        <Topics names={reasonsFor(f)} picked={picked} onPick={setPicked} label={whyAsk(f)} />
        <input className="n-field" maxLength={Math.max(WHY_NOTE, had.note.length)} autoComplete="off" aria-label={T("Want to say more?")} placeholder={T("Want to say more?")} value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="n-btn" style={{ marginTop: 14 }} disabled={!out}>{T("Done")}</button>
        <p className="n-s" style={{ marginTop: 10, textAlign: "center" }}>{T("Only your nutrition coach reads this.")}</p>
      </form>
    </>}</Sheet>
  );
}

/* ------------------------------------------------------------- endurance, sweat test --- */
function EnduranceSheet({ date, had, onClose }: { date: string; had: Endurance | null; onClose: () => void }) {
  const n = useNutri(), num = (x: number | null | undefined) => (x == null ? null : +x);
  const [activity, setActivity] = useState<Activity>(had?.activity ?? "running"), [min, setMin] = useState(num(had?.minutes)), [speed, setSpeed] = useState(num(had?.speed_kmh)), [hr, setHr] = useState(num(had?.heart_rate)), [kcal, setKcal] = useState(num(had?.kcal));
  const bad = { min: min != null && !(min > 0 && min <= 1440), speed: speed != null && !(speed > 0 && speed <= 120), hr: hr != null && !(hr >= 25 && hr <= 250), kcal: kcal != null && kcal > 20000 }, ok = min != null && !Object.values(bad).some(Boolean);
  const save = () => { n.store.put("nutri_sessions", { id: had?.id ?? uid(), user_id: n.userId, date: had?.date ?? date, kind: "endurance", sort: had ? +had.sort : Date.now(), activity, minutes: min!, speed_kmh: speed, heart_rate: hr, kcal, deleted: false }); n.say(T`${activityName(activity)} saved`); };
  return (
    <Sheet label={T("Endurance session")} onClose={onClose}>{(close) => <>
      <SheetHead title={had ? T("Edit session") : T("Endurance session")} sub={`${dayName(had?.date ?? date, n.today)}, ${longDate(had?.date ?? date)}`} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(save); }}>
        <label className="nu-num"><span className="n-label">{T("Activity type")}</span><select className="n-field nu-sel" value={activity} onChange={(e) => setActivity(e.target.value as Activity)}>{ACTIVITIES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <div className="nu-grid"><Num label={T("Duration")} unit="min" value={min} bad={bad.min} onValue={setMin} /><Num label={T("Average speed")} unit={T("km/h")} value={speed} bad={bad.speed} onValue={setSpeed} /><Num label={T("Avg heart rate")} unit={T("bpm")} value={hr} bad={bad.hr} onValue={setHr} /><Num label={T("Energy, est.")} unit="kcal" value={kcal} bad={bad.kcal} onValue={setKcal} /></div>
        <button className="n-btn" style={{ marginTop: 18 }} disabled={!ok}>{T("Save")}</button>
      </form>
      {had && <button className="n-quiet n-bad" onClick={() => close(() => { n.store.put("nutri_sessions", { ...had, deleted: true }); n.say(T("Session removed"), () => n.store.put("nutri_sessions", { ...had, deleted: false })); })}>{T("Remove this session")}</button>}
    </>}</Sheet>
  );
}

export const SweatFacts = ({ r }: { r: Sweat | null }) => <div className="nu-facts three n-num" aria-live="polite">{([[T("Weight change"), r && `${kgText(Math.abs(r.change), 2)} kg`, r && Math.abs(r.change) >= 0.005 ? (r.change > 0 ? "lost" : "gained") : ""], [T("Est. sweat loss"), r && `${r.loss < 0 ? "−" : ""}${kgText(Math.abs(r.loss), 2)} L`, ""], [T("Of body weight"), r && `${kgText(Math.abs(r.pct))}%`, r && Math.abs(r.pct) >= 0.05 ? (r.pct > 0 ? "lost" : "gained") : ""]] as const).map(([k, v, s]) => <div key={k}><b>{v ?? "—"}</b><span className="n-s">{k}{s && `, ${s}`}</span></div>)}</div>;
function SweatSheet({ date: day, had, onClose }: { date: string; had: SweatTest | null; onClose: () => void }) {
  const n = useNutri(), [date, setDate] = useState(had?.date ?? day), [training, setTraining] = useState<"strength" | "endurance">(had?.training ?? "strength"), [before, setBefore] = useState<number | null>(had ? +had.kg_before : null), [after, setAfter] = useState<number | null>(had ? +had.kg_after : null), [fluid, setFluid] = useState<number | null>(had ? +had.fluid_ml : null);
  const kg = (x: number | null) => x != null && x >= 30 && x <= 300, r = kg(before) && kg(after) ? sweat(before, after, fluid) : null, ok = !!r && fluid! <= 20000;
  const save = () => { n.store.put("nutri_sessions", { id: had?.id ?? uid(), user_id: n.userId, date, kind: "sweat", sort: had ? +had.sort : Date.now(), training, kg_before: before!, kg_after: after!, fluid_ml: Math.round(fluid!), deleted: false }); n.say(T("Sweat test saved")); };
  return (
    <Sheet label={T("Sweat test")} onClose={onClose}>{(close) => <>
      <SheetHead title={had ? T("Edit sweat test") : T("Sweat test")} sub={T("Same scale, dry, in as little clothing as possible.")} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(save); }}>
        <Seg label={T("Training type")} value={training} options={[["strength", T("Strength")], ["endurance", T("Endurance")]]} onPick={setTraining} style={{ marginTop: 14 }} />
        <div className="nu-grid"><Num label={T("Weight before")} unit="kg" value={before} bad={before != null && before > 300} onValue={setBefore} /><Num label={T("Weight after")} unit="kg" value={after} bad={after != null && after > 300} onValue={setAfter} /><Num label={T("Fluid during training")} unit="ml" value={fluid} bad={(fluid ?? 0) > 20000} onValue={setFluid} /><label className="nu-num"><span className="n-label">{T("Training date")}</span><input type="date" className="n-field" max={n.today} value={date} onChange={(e) => e.target.value && e.target.value <= n.today && setDate(e.target.value)} /></label></div>
        <SweatFacts r={r} />
        {r && oddSweat(r) ? <p className="nu-warn" style={{ marginTop: 0 }}>{T("That is an unusual result. Check the weights and the fluid.")}</p> : <p className="n-s">{T("An estimate: food, toilet visits and wet clothes change your weight too. Nothing to drink? Fill in 0.")}</p>}
        <button className="n-btn" style={{ marginTop: 14 }} disabled={!ok}>{T("Save test")}</button>
      </form>
      {had && <button className="n-quiet n-bad" onClick={() => close(() => { n.store.put("nutri_sessions", { ...had, deleted: true }); n.say(T("Sweat test removed"), () => n.store.put("nutri_sessions", { ...had, deleted: false })); })}>{T("Remove this test")}</button>}
    </>}</Sheet>
  );
}

/* ------------------------------------------------------------------ notes to coach --- */
/** One note per athlete per week: the same id on every device, so two phones never make two. */
export const weekNoteId = (userId: string, week: string) => `${userId.slice(0, 24)}${week.replace(/-/g, "")}0000`;
const drafts = new Map<string, string>(); // typed but not sent: still there after looking at another page
function WeekNote() {
  const n = useNutri(), now = weekStart(n.today, n.side.startsOn), next = addDays(now, 7), [week, setWeek] = useState(next), id = weekNoteId(n.userId, week), row = n.store.get("nutri_notes", id), had = row && !row.deleted ? row : null;
  const [, draw] = useState(0), text = drafts.get(id) ?? had?.text ?? "", write = (t: string) => { drafts.set(id, t.slice(0, 4000)); draw((x) => x + 1); }, changed = text.trim() !== (had?.text ?? "");
  const save = () => {
    const t = text.trim(), base: Omit<Note, "client_at"> = { id, user_id: n.userId, author: n.userId, author_name: authorName(n.athleteId), from_athlete: true, kind: "message", text: t || had!.text, created_at: had?.created_at ?? new Date().toISOString(), seen_at: null, deleted: !t, week };
    n.store.put("nutri_notes", base); drafts.delete(id); n.say(t ? (had ? T("Note updated") : T("Sent to your coach")) : T("Note removed"));
  };
  return (
    <section className="nu-meal c-violet" aria-label={T("Notes to coach")}>
      <div className="n-head"><Tile n="note" tone="violet" /><div className="ti" style={{ flex: 1, minWidth: 0 }}><h2>{T("Notes to coach")}</h2><span className="n-s">{T`Week of ${new Date(`${week}T12:00:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "long" })}`}</span></div></div>
      <Seg label={T("Week")} value={week === now ? "now" : "next"} options={[["next", T("Next week")], ["now", T("This week")]]} onPick={(w) => setWeek(w === "now" ? now : next)} style={{ marginTop: 10 }} />
      <textarea id="wk-note" className="n-field nu-weeknote" style={{ marginTop: 12 }} aria-label={T("Notes to coach")} placeholder={T("Anything coming up? Social events, restaurant meals, holidays, a different schedule, or something else your coach should know.")} maxLength={4000} value={text} onChange={(e) => write(e.target.value)} />
      {had && <p className="n-s" style={{ marginTop: 8 }}>{T`Sent ${new Date(had.created_at).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" })}${had.seen_at ? T(", seen by your coach") : ""}${changed ? T(". Your changes aren't sent yet.") : ""}`}</p>}
      <button className="n-btn" style={{ marginTop: 10 }} disabled={!changed} onClick={save}>{!had ? T("Send to coach") : !text.trim() ? T("Remove note") : T("Save changes")}</button>
    </section>
  );
}
