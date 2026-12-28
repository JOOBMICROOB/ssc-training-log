import { useEffect, useRef, useState } from "react";
import { kcalText, kgText, nextPlan, planOn, uid } from "../../../lib/nutrition/calc";
import { DAY_TYPE_LABEL, phaseLabel, type CheckinField, type DayType, type Plan, type Targets } from "../../../lib/nutrition/types";
import { getSession, signOut } from "../../../lib/auth/authClient";
import { applyTheme, getTheme, THEMES } from "../theme";
import { CHECKIN } from "./DaySheets";
import { checkinFields, longDate, useNutri } from "./state";
import { I, Sheet, SheetHead } from "./ui";

/** What is stored and who sees it, before the first line is written. */
export function Welcome({ onStart }: { onStart: () => void }) {
  return <div className="n-view" data-scroll=""><h1>Nutrition</h1><p className="n-2" style={{ margin: "6px 0 22px" }}>Your food, water and weight, next to your training.</p>
    {([["food", "Log in a few taps", "What you eat often is always on top, with the amount you had last time."], ["care", "An honest day beats a perfect one", "Half a day or an estimate is fine. We look at averages, not at one number."], ["lock", "Who sees it", "You, your nutrition coach and, if you have one, your nutritionist. Other athletes and coaches without nutrition rights never do. You can download or delete everything at any time."]] as const).map(([ic, t, s]) => <div key={t} className="n-row" style={{ alignItems: "flex-start" }}><I n={ic} /><span className="t"><b>{t}</b><span className="n-2">{s}</span></span></div>)}
    <p className="n-s" style={{ margin: "14px 0 20px" }}>This is a training tool, not medical advice. If counting food makes you feel worse, stop and tell your coach: that is always the right call.</p>
    <button className="n-btn" onClick={onStart}>I understand, start</button></div>;
}

const TargetRow = ({ name, t }: { name: string; t: Targets }) => <tr><td>{name}</td><td>{kcalText(t.kcal)}</td><td>{Math.round(t.protein)}</td><td>{Math.round(t.carbs)}</td><td>{Math.round(t.fat)}</td></tr>;
function PlanCard({ p, title }: { p: Plan; title: string }) {
  const types = (["training", "heavy", "rest", "meet"] as DayType[]).filter((k) => p.targets[k]);
  return <section style={{ marginTop: 18 }}><div className="n-between"><h3 className="n-sub">{title}</h3><span className="n-badge">{phaseLabel(p.phase)}</span></div>
    <p className="n-s">{p.label ? `${p.label}, from` : "From"} {longDate(p.valid_from)}{p.goal?.kg ? ` · goal ${kgText(+p.goal.kg)} kg` : ""}</p>
    <table className="nu-table n-num" style={{ marginTop: 6 }}><thead><tr><th /><th>kcal</th><th>Protein</th><th>Carbs</th><th>Fat</th></tr></thead><tbody>{types.map((k) => <TargetRow key={k} name={DAY_TYPE_LABEL[k]} t={p.targets[k]!} />)}{types.length < 2 && <TargetRow name={types.length ? "Other days" : "Every day"} t={p.targets.base} />}</tbody></table>
    {p.message && <p className="n-cue" style={{ margin: "10px 0 0" }}>{p.message}</p>}</section>;
}
export function CoachSheet({ onClose }: { onClose: () => void }) {
  const n = useNutri(), [text, setText] = useState(""), end = useRef<HTMLDivElement>(null);
  const notes = n.store.all("nutri_notes").filter((m) => !m.deleted).sort((a, b) => a.created_at.localeCompare(b.created_at)), plan = planOn(n.data.plans, n.today), next = nextPlan(n.data.plans, n.today);
  useEffect(() => { const un = notes.filter((m) => !m.from_athlete && !m.seen_at).map((m) => m.id); if (un.length) void n.store.markSeen(un); }, [notes.length]);
  const send = () => { const t = text.trim(); if (!t) return; const s = getSession(); n.store.put("nutri_notes", { id: uid(), user_id: n.userId, author: n.userId, author_name: (s?.name && s.name !== s.athleteId ? s.name : n.athleteId).slice(0, 80), from_athlete: true, kind: "message", text: t.slice(0, 4000), created_at: new Date().toISOString(), seen_at: null, deleted: false }); setText(""); setTimeout(() => end.current?.scrollIntoView({ block: "nearest" }), 50); };
  return (
    <Sheet label="Plan and coach" onClose={onClose}>{(close) => <>
      <SheetHead title="Plan and coach" onClose={() => close()} />
      {plan ? <PlanCard p={plan} title="Your plan now" /> : <p className="n-lead" style={{ marginTop: 8 }}>Your coach hasn't made a plan yet. You can already log: that is what the plan is built on.</p>}
      {next && <PlanCard p={next} title="Next" />}
      <h3 className="n-sub" style={{ margin: "24px 0 10px" }}>Messages</h3>
      {!notes.length && <p className="n-lead">Questions about your food? Ask them here.</p>}
      {notes.slice(-30).map((m) => <div key={m.id} className={`nu-bub${m.from_athlete ? " me" : ""}`}>{m.text}<span className="n-s">{m.from_athlete ? "You" : m.author_name || "Coach"}, {new Date(m.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}{m.from_athlete && m.seen_at ? " · seen" : ""}</span></div>)}
      <div ref={end} />
      <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ marginTop: 14 }}><textarea className="n-field" aria-label="Message to your coach" placeholder="Message to your coach" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} /><button className="n-btn" style={{ marginTop: 10 }} disabled={!text.trim()}>Send</button></form>
    </>}</Sheet>
  );
}

export function SettingsSheet({ onClose, onlyModule }: { onClose: () => void; onlyModule: boolean }) {
  const n = useNutri(), [page, setPage] = useState<"" | "meals" | "check" | "data">(""), [meals, setMeals] = useState(n.meals), [theme, setTheme] = useState(getTheme()), fields = checkinFields(n.settings);
  const saveMeals = () => { const m = meals.map((x) => ({ ...x, name: x.name.trim() })).filter((x) => x.name); if (m.length) n.store.setSettings({ meals: m }); };
  const download = async () => {
    const ok = await n.store.ensureFrom("2020-01-01"), all = { made: new Date().toISOString(), athlete: n.athleteId, weight: n.data.weights, ...Object.fromEntries((["nutri_entries", "nutri_days", "nutri_recipes", "nutri_foods", "nutri_plans", "nutri_notes", "nutri_settings"] as const).map((t) => [t.replace("nutri_", ""), n.store.all(t)])) };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: "application/json" })); a.download = `nutrition-${n.athleteId}-${n.today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    if (!ok) n.say("Older days couldn't be reached: this file holds what is on your phone");
  };
  return (
    <Sheet label="Settings" onClose={() => { if (page === "meals") saveMeals(); onClose(); }}>{(close) => <>
      <SheetHead title={page === "meals" ? "My meals" : page === "check" ? "Daily check-in" : page === "data" ? "My data" : "Settings"} onClose={() => close()} />
      {page === "" && <>
        <button className="n-row" onClick={() => setPage("meals")}><I n="food" /><span className="t">Meals of the day</span><span className="n-s">{n.meals.length}</span><I n="go" cls="go" /></button>
        <button className="n-row" onClick={() => setPage("check")}><I n="care" /><span className="t">Daily check-in</span><span className="n-s">{fields.length ? `${fields.length} questions` : "Off"}</span><I n="go" cls="go" /></button>
        <button className="n-row" onClick={() => setPage("data")}><I n="lock" /><span className="t">My data and privacy</span><I n="go" cls="go" /></button>
        {onlyModule && <><div className="n-row"><I n="brush" /><span className="t">Theme</span><select className="n-field" style={{ width: 160, height: 44 }} aria-label="Theme" value={theme} onChange={(e) => { const t = e.target.value as typeof theme; setTheme(t); applyTheme(t); }}>{THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <button className="n-row" onClick={() => { if (confirm("Log out of the app?")) void signOut(); }}><I n="out" /><span className="t">Log out</span><span className="n-s">{n.athleteId}</span></button></>}
        <p className="n-s" style={{ marginTop: 14 }}>{n.store.state === "offline" ? `No connection. ${n.store.waiting ? `${n.store.waiting} change${n.store.waiting === 1 ? "" : "s"} on this phone will be sent later.` : "Everything you did is saved."}` : n.store.waiting ? "Saving…" : "Everything is saved."}</p>
      </>}
      {page === "meals" && <><p className="n-lead">Rename them, add one, or put them in your own order.</p>{meals.map((m, i) => <div key={m.id} style={{ display: "flex", gap: 6, marginTop: 10 }}><input className="n-field" aria-label={`Name of meal ${i + 1}`} value={m.name} maxLength={30} onChange={(e) => setMeals(meals.map((x) => (x.id === m.id ? { ...x, name: e.target.value } : x)))} /><button className="n-round" style={{ height: 52 }} aria-label={`Move ${m.name} up`} disabled={!i} onClick={() => setMeals(meals.map((x, j) => (j === i - 1 ? m : j === i ? meals[i - 1] : x)))}><I n="up2" sm /></button><button className="n-round" style={{ height: 52 }} aria-label={`Remove ${m.name}`} disabled={meals.length < 2} onClick={() => setMeals(meals.filter((x) => x.id !== m.id))}><I n="x" sm /></button></div>)}
        <button className="nu-copy" disabled={meals.length >= 10} onClick={() => setMeals([...meals, { id: uid().slice(0, 8), name: "Pre-workout" }])}><I n="plus" />Add a meal</button><p className="n-s">Removing a meal here never removes what you logged in it.</p><button className="n-btn" style={{ marginTop: 12 }} onClick={() => close()}>Save</button></>}
      {page === "check" && <><p className="n-lead">Pick what is useful. Everything off is fine too.</p><div style={{ marginTop: 8 }}>{(Object.keys(CHECKIN) as CheckinField[]).map((f) => { const on = fields.includes(f); return <button key={f} className="n-row sm" role="switch" aria-checked={on} onClick={() => n.store.setSettings({ checkin: (Object.keys(CHECKIN) as CheckinField[]).filter((x) => (x === f ? !on : fields.includes(x))) })}><span className="t">{CHECKIN[f].name}</span><span className="n-n" data-on={on ? "1" : "0"} style={on ? undefined : { background: "var(--n-soft)" }}>{on && <I n="check" />}</span></button>; })}</div></>}
      {page === "data" && <><p className="n-lead">Your diary, water, check-ins, recipes and messages are stored for you and your nutrition coach. Your weight is shared with Training. Nothing goes to anyone else, and nothing is used for advertising.</p>
        <div className="n-opts"><button onClick={() => void download()}>Download everything<I n="share" /></button><button className="n-bad" onClick={async () => { if (!confirm("Delete all your nutrition data for good? Your diary, water, check-ins, recipes, plans and messages disappear for you and your coach. This can't be undone. Your weight and training stay.")) return; if (await n.store.deleteEverything()) close(() => n.say("Your nutrition data is deleted")); else n.say("That didn't work. Check your connection and try again."); }}>Delete my nutrition data<I n="bin" /></button></div></>}
    </>}</Sheet>
  );
}
