import { useEffect, useState } from "react";
import { listAccounts, setAccess, type Account } from "../../../lib/nutrition/access";
import { notifyAthlete, setAthleteNutrition } from "../../../lib/auth/coachAuth";
import { showToast } from "../../athlete/toast";

type What = "training" | "tracking" | "nutrition" | "nutrition_coach";
const SAY: Record<What, string> = { training: "Training", tracking: "Nutrition", nutrition: "Nutritionist", nutrition_coach: "Nutrition" };
/** Who has which module. Only the head coach sees this page; the database checks it again. */
export function Access({ me, onChanged }: { me: string; onChanged: () => void }) {
  const [list, setList] = useState<Account[] | null>(null), [q, setQ] = useState(""), [busy, setBusy] = useState("");
  const load = () => listAccounts().then(setList);
  useEffect(() => { void load(); }, []);
  const flip = async (a: Account, what: What) => {
    const val = !a[what];
    if (a.user_id === me && !val && !confirm(what === "training" ? "Turn off your own Training? You can turn it back on here." : "Turn off your own Nutrition? You can only turn it back on from Access, so ask yourself if you want this.")) return;
    setBusy(a.user_id + what);
    const bad = what === "nutrition" ? await setAthleteNutrition(a.user_id, val).then((r) => (r.ok ? null : r.error ?? "That didn't work.")) : await setAccess(a.user_id, what, val);
    setBusy("");
    if (bad) { showToast(bad[0].toUpperCase() + bad.slice(1)); return; }
    setList((l) => l!.map((x) => (x.user_id === a.user_id ? { ...x, [what]: val } : x))); onChanged();
    if (what === "nutrition" && val) void notifyAthlete(a.code, "You've got a nutritionist", "A nutritionist now follows your training. See their card on your dashboard.");
  };
  const Box = ({ a, what, locked }: { a: Account; what: What; locked?: string }) => <td><label className="cn-check" title={locked}><input type="checkbox" aria-label={`${SAY[what]} for ${a.name}`} checked={a[what]} disabled={!!locked || busy === a.user_id + what} onChange={() => void flip(a, what)} /></label></td>;
  const staff = (list ?? []).filter((a) => a.role !== "athlete"), athletes = (list ?? []).filter((a) => a.role === "athlete" && `${a.name} ${a.code}`.toLowerCase().includes(q.toLowerCase())), who = staff.filter((a) => a.role === "nutritionist").map((a) => a.name.split(" ")[0]).join(" or "), coach = (id: string | null) => staff.find((s) => s.user_id === id)?.name ?? "—";
  return (
    <div className="cc-page">
      <h1>Access</h1><p className="cc-sub">Training and Nutrition are switched on separately, for athletes and for coaches. Turning a module off hides it; nothing is deleted.</p>
      {!list ? <p className="cc-sub">Loading…</p> : <div className="cn-access">
        <section className="cn-card"><h2>Coaches</h2><p className="cc-cell-s">Without Nutrition a coach sees no food data at all, not even of their own athletes. Without Training a coach can look but not change programs.</p>
          <table className="cn-table"><thead><tr><th>Name</th><th>Training</th><th>Nutrition</th></tr></thead><tbody>{staff.map((a) => <tr key={a.user_id}><td>{a.name}<span className="cc-cell-s">{a.admin ? "Head coach" : a.role === "nutritionist" ? "Nutritionist, sets nutrition, reads programs" : "Coach"}</span></td><Box a={a} what="training" locked={a.role === "nutritionist" ? "The nutritionist only reads training" : undefined} /><Box a={a} what="nutrition_coach" locked={a.admin ? "The head coach always has Nutrition" : undefined} /></tr>)}</tbody></table></section>
        <section className="cn-card"><div className="cn-between"><h2>Athletes</h2><input className="cc-db-search" style={{ width: 220 }} placeholder="Search" aria-label="Search athletes" value={q} onChange={(e) => setQ(e.target.value)} /></div><p className="cc-cell-s">Tick Nutrition to let an athlete track food and water; the app then shows it on their next open. An athlete always keeps at least one module. {list.some((a) => a.role === "nutritionist") ? `Nutritionist: ${who} coaches this athlete, sees the training too and is the only one who changes targets and plans. The strength coach keeps following along.` : ""}</p>
          <table className="cn-table"><thead><tr><th>Name</th><th>Training</th><th>Nutrition</th><th>Nutritionist</th></tr></thead><tbody>{athletes.map((a) => <tr key={a.user_id}><td>{a.name}<span className="cc-cell-s">{coach(a.coach_user_id)}</span></td><Box a={a} what="training" locked={a.training && !a.tracking ? "Needs at least one module" : undefined} /><Box a={a} what="tracking" locked={a.tracking && !a.training ? "Needs at least one module" : undefined} /><Box a={a} what="nutrition" /></tr>)}</tbody></table></section>
      </div>}
    </div>
  );
}
