import { useState } from "react";
import { getSession } from "../../../lib/auth/authClient";
import { useNutri } from "./state";
import { I, Sheet, SheetHead } from "./ui";

/** What is stored and who sees it, before the first line is written. */
export function Welcome({ onStart }: { onStart: () => void }) {
  return <div className="n-view" data-scroll=""><h1>Nutrition</h1><p className="n-2" style={{ margin: "6px 0 22px" }}>Your food, water and weight, next to your training.</p>
    {([["food", "Log in a few taps", "What you eat often is always on top, with the amount you had last time."], ["care", "An honest day beats a perfect one", "Half a day or an estimate is fine. We look at averages, not at one number."], ["lock", "Who sees it", "You, your nutrition coach and, if you have one, your nutritionist. Other athletes never do. Your strength coach only sees your average sleep, stress and recovery, never your food. You can download or delete it under My Data & Privacy, behind the dots of your diary."]] as const).map(([ic, t, s]) => <div key={t} className="n-row" style={{ alignItems: "flex-start" }}><I n={ic} /><span className="t"><b>{t}</b><span className="n-2">{s}</span></span></div>)}
    <p className="n-s" style={{ margin: "14px 0 20px" }}>This is a training tool, not medical advice. If counting food makes you feel worse, stop and tell your coach: that is always the right call.</p>
    <button className="n-btn" onClick={onStart}>I understand, start</button></div>;
}

/** Who a note is from, as the coach sees it. */
export const authorName = (athleteId: string) => { const s = getSession(); return (s?.name && s.name !== s.athleteId ? s.name : athleteId).slice(0, 80); };

const EXPORT = ["nutri_entries", "nutri_days", "nutri_sessions", "nutri_recipes", "nutri_foods", "nutri_plans", "nutri_meal_plans", "nutri_notes", "nutri_settings"] as const;
const List = ({ items }: { items: string[] }) => <ul className="nu-list">{items.map((x) => <li key={x}>{x}</li>)}</ul>;
/** Only the Nutrition side. A copy or deleting takes a page that says what it means first; deleting also a word to type. */
export function DataSheet({ onClose }: { onClose: () => void }) {
  const n = useNutri(), [step, setStep] = useState<"" | "copy" | "delete" | "sure">(""), [read, setRead] = useState(false), [word, setWord] = useState(""), [busy, setBusy] = useState(false);
  const go = (s: typeof step) => { setRead(false); setWord(""); setStep(s); };
  const download = async () => {
    setBusy(true);
    const ok = await n.store.ensureFrom("2020-01-01"), all = { made: new Date().toISOString(), athlete: n.athleteId, ...Object.fromEntries(EXPORT.map((t) => [t.replace("nutri_", ""), n.store.all(t)])) };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: "application/json" })); a.download = `nutrition-${n.athleteId}-${n.today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setBusy(false); n.say(ok ? "Your Nutrition data is downloaded" : "Older days couldn't be reached: this file holds what is on your phone");
  };
  const back = <button type="button" className="n-quiet" onClick={() => go("")}>Cancel</button>;
  return (
    <Sheet label="My Data & Privacy" onClose={onClose}>{(close) => step === "copy" ? <>
      <SheetHead title="Download my Nutrition data" onClose={() => close()} />
      <p className="n-lead">Are you sure you want to proceed? You get one file with everything of your Nutrition side:</p>
      <List items={["Your diary, water and check-ins", "Endurance sessions and sweat tests", "Your recipes and own foods", "Targets, templates and guidelines from your coach", "Notes between you and your coach"]} />
      <p className="n-s">It has personal information in it, so keep it to yourself. Your training and your weight belong to Training and are not in it.</p>
      <label className="nu-tick"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />I understand what is in this file</label>
      <button className="n-btn" disabled={!read || busy} onClick={() => void download().then(() => close())}>{busy ? "Making the file…" : "Download the file"}</button>{back}
    </> : step === "delete" ? <>
      <SheetHead title="Delete my Nutrition data" onClose={() => close()} />
      <p className="n-lead">Are you sure you want to proceed? This action permanently affects your Nutrition data. This disappears, for you and for your coach:</p>
      <List items={["Your whole diary, water and check-ins", "Endurance sessions and sweat tests", "Your recipes, saved meals and own foods", "Targets, templates and guidelines from your coach", "All notes between you and your coach"]} />
      <p className="n-s">Your training and your weigh-ins stay. Only want to stop logging? Then you don't have to delete anything.</p>
      <label className="nu-tick"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />I have read what will be deleted</label>
      <button className="n-btn q" disabled={!read} onClick={() => go("sure")}>Continue</button>{back}
    </> : step === "sure" ? <>
      <SheetHead title="This can't be undone" onClose={() => close()} />
      <p className="n-lead">Nobody can bring your Nutrition data back afterwards, also not your coach. Type DELETE to confirm.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (word.trim().toUpperCase() !== "DELETE" || busy) return; setBusy(true); void n.store.deleteEverything().then((ok) => { setBusy(false); if (ok) close(() => n.say("Your Nutrition data is deleted")); else n.say("That didn't work. Check your connection and try again."); }); }}>
        <label className="n-label" htmlFor="del-word">Type DELETE</label><input id="del-word" className="n-field" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={word} onChange={(e) => setWord(e.target.value)} />
        <button className="n-btn nu-del" style={{ marginTop: 16 }} disabled={word.trim().toUpperCase() !== "DELETE" || busy}>{busy ? "Deleting…" : "Delete for good"}</button></form>{back}
    </> : <>
      <SheetHead title="My Data & Privacy" sub="Nutrition" onClose={() => close()} />
      <p className="n-lead">Your diary, water, check-ins, recipes and notes are stored for you and your nutrition coach. Your strength coach only sees your average sleep, stress and recovery, never your food. Nothing goes to anyone else, and nothing is used for advertising.</p>
      <div className="n-opts"><button onClick={() => go("copy")}>Download my Nutrition data<I n="go" /></button><button className="n-bad" onClick={() => go("delete")}>Delete my Nutrition data<I n="go" /></button></div>
      <p className="n-s">{n.store.state === "offline" ? `No connection. ${n.store.waiting ? `${n.store.waiting} change${n.store.waiting === 1 ? "" : "s"} on this phone will be sent later.` : "Everything you did is saved."}` : n.store.waiting ? "Saving…" : "Everything is saved."}</p>
    </>}</Sheet>
  );
}
