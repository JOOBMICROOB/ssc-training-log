import { T } from "../../../lib/i18n";
import { useState } from "react";
import { getSession } from "../../../lib/auth/authClient";
import { useNutri } from "./state";
import { I, Sheet, SheetHead } from "./ui";

/** What is stored and who sees it, before the first line is written. */
export function Welcome({ onStart }: { onStart: () => void }) {
  return <div className="n-view" data-scroll=""><h1>{T("Nutrition")}</h1><p className="n-2" style={{ margin: "6px 0 22px" }}>{T("Your food, water and weight, next to your training.")}</p>
    {([["food", T("Log in a few taps"), T("What you eat often is always on top, with the amount you had last time.")], ["care", T("An honest day beats a perfect one"), T("Half a day or an estimate is fine. We look at averages, not at one number.")], ["lock", T("Who sees it"), T("You, your nutrition coach and, if you have one, your nutritionist. Other athletes never do. Your strength coach only sees your average sleep, stress and recovery, never your food. You can download or delete it under My Data & Privacy, behind the dots of your diary.")]] as const).map(([ic, t, s]) => <div key={t} className="n-row" style={{ alignItems: "flex-start" }}><I n={ic} /><span className="t"><b>{t}</b><span className="n-2">{s}</span></span></div>)}
    <p className="n-s" style={{ margin: "14px 0 20px" }}>{T("This is a training tool, not medical advice. If counting food makes you feel worse, stop and tell your coach: that is always the right call.")}</p>
    <button className="n-btn" onClick={onStart}>{T("I understand, start")}</button></div>;
}

/** Who a note is from, as the coach sees it. */
export const authorName = (athleteId: string) => { const s = getSession(); return (s?.name && s.name !== s.athleteId ? s.name : athleteId).slice(0, 80); };

const EXPORT = ["nutri_entries", "nutri_days", "nutri_sessions", "nutri_recipes", "nutri_foods", "nutri_plans", "nutri_meal_plans", "nutri_notes", "nutri_settings"] as const;
const List = ({ items }: { items: string[] }) => <ul className="nu-list">{items.map((x) => <li key={x}>{x}</li>)}</ul>;
/** Only the Nutrition side. A copy takes a page that says what it means first. Deleting is no button here (Noa): it would take the coach's plans and notes along; who wants it asks, and nutri_delete_my_data does it. */
export function DataSheet({ onClose }: { onClose: () => void }) {
  const n = useNutri(), [step, setStep] = useState<"" | "copy">(""), [read, setRead] = useState(false), [busy, setBusy] = useState(false);
  const go = (s: typeof step) => { setRead(false); setStep(s); };
  const download = async () => {
    setBusy(true);
    const ok = await n.store.ensureFrom("2020-01-01"), all = { made: new Date().toISOString(), athlete: n.athleteId, ...Object.fromEntries(EXPORT.map((t) => [t.replace("nutri_", ""), n.store.all(t)])) };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: "application/json" })); a.download = `nutrition-${n.athleteId}-${n.today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setBusy(false); n.say(ok ? T("Your Nutrition data is downloaded") : T("Older days couldn't be reached: this file holds what is on your phone"));
  };
  const back = <button type="button" className="n-quiet" onClick={() => go("")}>{T("Cancel")}</button>;
  return (
    <Sheet label={T("My Data & Privacy")} onClose={onClose}>{(close) => step === "copy" ? <>
      <SheetHead title={T("Download my Nutrition data")} onClose={() => close()} />
      <p className="n-lead">{T("Are you sure you want to proceed? You get one file with everything of your Nutrition side:")}</p>
      <List items={[T("Your diary, water and check-ins"), T("Endurance sessions and sweat tests"), T("Your recipes and own foods"), T("Targets, templates and guidelines from your coach"), T("Notes between you and your coach")]} />
      <p className="n-s">{T("It has personal information in it, so keep it to yourself. Your training and your weight belong to Training and are not in it.")}</p>
      <label className="nu-tick"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />{T("I understand what is in this file")}</label>
      <button className="n-btn" disabled={!read || busy} onClick={() => void download().then(() => close())}>{busy ? T("Making the file…") : T("Download the file")}</button>{back}
    </> : <>
      <SheetHead title={T("My Data & Privacy")} sub={T("Nutrition")} onClose={() => close()} />
      <p className="n-lead">{T("Your diary, water, check-ins, recipes and notes are stored for you and your nutrition coach. Your strength coach only sees your average sleep, stress and recovery, never your food. Nothing goes to anyone else, and nothing is used for advertising. Want something removed? Ask your coach.")}</p>
      <div className="n-opts"><button onClick={() => go("copy")}>{T("Download my Nutrition data")}<I n="go" /></button></div>
      <p className="n-s">{n.store.state === "offline" ? T`No connection. ${n.store.waiting ? T`${n.store.waiting} change${n.store.waiting === 1 ? "" : "s"} on this phone will be sent later.` : T("Everything you did is saved.")}` : n.store.waiting ? T("Saving…") : T("Everything is saved.")}</p>
    </>}</Sheet>
  );
}
