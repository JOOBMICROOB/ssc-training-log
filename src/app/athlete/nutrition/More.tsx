import { getSession } from "../../../lib/auth/authClient";
import { useNutri } from "./state";
import { I, Sheet, SheetHead } from "./ui";

/** What is stored and who sees it, before the first line is written. */
export function Welcome({ onStart }: { onStart: () => void }) {
  return <div className="n-view" data-scroll=""><h1>Nutrition</h1><p className="n-2" style={{ margin: "6px 0 22px" }}>Your food, water and weight, next to your training.</p>
    {([["food", "Log in a few taps", "What you eat often is always on top, with the amount you had last time."], ["care", "An honest day beats a perfect one", "Half a day or an estimate is fine. We look at averages, not at one number."], ["lock", "Who sees it", "You, your nutrition coach and, if you have one, your nutritionist. Other athletes never do. Your strength coach only sees your average sleep, stress and recovery, never your food. You can download or delete everything at any time."]] as const).map(([ic, t, s]) => <div key={t} className="n-row" style={{ alignItems: "flex-start" }}><I n={ic} /><span className="t"><b>{t}</b><span className="n-2">{s}</span></span></div>)}
    <p className="n-s" style={{ margin: "14px 0 20px" }}>This is a training tool, not medical advice. If counting food makes you feel worse, stop and tell your coach: that is always the right call.</p>
    <button className="n-btn" onClick={onStart}>I understand, start</button></div>;
}

/** Who a note is from, as the coach sees it. */
export const authorName = (athleteId: string) => { const s = getSession(); return (s?.name && s.name !== s.athleteId ? s.name : athleteId).slice(0, 80); };

/** What is stored, with the right to take it along or have it deleted. */
export function DataSheet({ onClose }: { onClose: () => void }) {
  const n = useNutri();
  const download = async () => {
    const ok = await n.store.ensureFrom("2020-01-01"), all = { made: new Date().toISOString(), athlete: n.athleteId, weight: n.data.weights, ...Object.fromEntries((["nutri_entries", "nutri_days", "nutri_sessions", "nutri_recipes", "nutri_foods", "nutri_plans", "nutri_meal_plans", "nutri_notes", "nutri_settings"] as const).map((t) => [t.replace("nutri_", ""), n.store.all(t)])) };
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: "application/json" })); a.download = `nutrition-${n.athleteId}-${n.today}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    if (!ok) n.say("Older days couldn't be reached: this file holds what is on your phone");
  };
  return (
    <Sheet label="My data" onClose={onClose}>{(close) => <>
      <SheetHead title="My data and privacy" onClose={() => close()} />
      <p className="n-lead">Your diary, water, check-ins, recipes and notes are stored for you and your nutrition coach. Your weight is shared with Training. Your strength coach also sees your average sleep, stress and recovery, never your food. Nothing goes to anyone else, and nothing is used for advertising.</p>
      <div className="n-opts"><button onClick={() => void download()}>Download everything<I n="share" /></button><button className="n-bad" onClick={async () => { if (!confirm("Delete all your nutrition data for good? Your diary, water, check-ins, sweat tests, recipes, plans and notes disappear for you and your coach. This can't be undone. Your weight and training stay.")) return; if (await n.store.deleteEverything()) close(() => n.say("Your nutrition data is deleted")); else n.say("That didn't work. Check your connection and try again."); }}>Delete my nutrition data<I n="bin" /></button></div>
      <p className="n-s">{n.store.state === "offline" ? `No connection. ${n.store.waiting ? `${n.store.waiting} change${n.store.waiting === 1 ? "" : "s"} on this phone will be sent later.` : "Everything you did is saved."}` : n.store.waiting ? "Saving…" : "Everything is saved."}</p>
    </>}</Sheet>
  );
}
