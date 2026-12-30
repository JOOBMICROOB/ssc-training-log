import { useMemo, useState } from "react";
import { addDays, carbsFor, dayTypeOn, kcalText, kgText, planOn, range, targetKcal, targetsOf, uid, weekStart } from "../../../lib/nutrition/calc";
import { shares, withOwnGoals, type Macro } from "../../../lib/nutrition/goal";
import { maintenance, report } from "../../../lib/nutrition/insights";
import { DAY_TYPE_LABEL, PHASES, type DayType, type Phase, type Plan, type PlanTargets, type Targets } from "../../../lib/nutrition/types";
import { avg7, classOutlook } from "../../../lib/nutrition/weight";
import { Modal } from "../ProgramModals";
import { NumIn, Tabs, day, today as now, useCoach, type View } from "./shared";

const WD: [number, string][] = [[1, "Mo"], [2, "Tu"], [3, "We"], [4, "Th"], [5, "Fr"], [6, "Sa"], [0, "Su"]];
const ORDER: DayType[] = ["training", "rest", "heavy", "meet"];
const round = (n: number, to: number) => Math.round(n / to) * to;

/** What a macro is of the calories, and per kg of bodyweight. */
const hint = (x: Targets | undefined, m: Macro, w: number | null) => { const s = x && [x.protein, x.carbs, x.fat].every(Number.isFinite) ? shares(x) : null; return [s && `${s[m]}%`, w && x && Number.isFinite(x[m]) && `${kgText(x[m] / w)} per kg`].filter(Boolean).join(", ") || undefined; };

/** Where to begin, from this athlete's own numbers when there are enough of them. */
export function startingPoint(v: View, phase: Phase, today: string): { t: Targets; burn: number; why: string } | null {
  const w = avg7(v.data.weights, today) ?? v.data.weights[v.data.weights.length - 1]?.kg;
  if (!w) return null;
  const m = maintenance(v.data, today), r = report(v.data, addDays(today, -28), addDays(today, -1), today);
  const [burn, from] = "kcal" in m ? [m.kcal, `their estimated maintenance of about ${kcalText(m.kcal)} kcal`] : r.counted >= 7 ? [r.kcal!, `what they eat now, ${kcalText(r.kcal!)} kcal over ${r.counted} logged days`] : [w * 33, "a rough 33 kcal per kg, because there is too little logged to do better"];
  // Towards a meet: only as fast as the class asks, and never faster than 0,7% a week.
  const look = phase === "prep" && v.data.meet && v.data.classLimit ? classOutlook(v.data.weights, v.data.classLimit, v.data.meet.date, today) : null;
  const rate = phase === "lose" ? -0.5 : phase === "gain" ? 0.25 : look?.neededRate ? Math.max(-0.7, look.neededRate) : 0;
  const kcal = round(burn + ((rate / 100) * w * 7700) / 7, 50), protein = round(w * (rate < 0 ? 2 : 1.8), 5), fat = round(Math.max(w * 0.8, (kcal * 0.25) / 9), 5);
  return { burn: round(burn, 50), t: { kcal, protein, fat, carbs: carbsFor(kcal, protein, fat), water: round(w * 35, 250) }, why: `Built on ${from}${rate ? `, for about ${kgText(Math.abs(rate), 2)}% bodyweight a week ${rate < 0 ? "down" : "up"}` : ""}. Protein ${rate < 0 ? "2" : "1,8"} g per kg, at least 0,8 g fat per kg, the rest carbs. Check it against the weight trend after two to three weeks.` };
}

export function PlanEditor({ v, edit, onClose }: { v: View; edit?: Plan; onClose: (saved?: string) => void }) {
  const c = useCoach(), today = now(), from = edit ?? planOn(withOwnGoals(v.data.plans, v.person.settings), today), w = avg7(v.data.weights, today) ?? v.data.weights[v.data.weights.length - 1]?.kg ?? null;
  const [start, setStart] = useState(edit?.valid_from ?? today), [phase, setPhase] = useState<Phase>(from?.phase ?? "maintain"), [label, setLabel] = useState(edit?.label ?? "");
  const [split, setSplit] = useState<DayType[]>(() => ORDER.filter((k) => from?.targets[k]));
  const [t, setT] = useState<Partial<Record<DayType | "base", Targets>>>(() => structuredClone(from?.targets ?? {}));
  const [own, setOwn] = useState(!!from?.schedule?.training), [train, setTrain] = useState<number[]>(from?.schedule?.training ?? [1, 3, 5]), [heavy, setHeavy] = useState<number[]>(from?.schedule?.heavy ?? []);
  const [goalKg, setGoalKg] = useState<number | null>(from?.goal?.kg != null ? +from.goal.kg : null), [by, setBy] = useState(from?.goal?.by ?? ""), [message, setMessage] = useState(edit?.message ?? ""), [why, setWhy] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const varies = split.length > 0, keys: (DayType | "base")[] = varies ? split : ["base"], first: DayType | "base" = varies ? "training" : "base";
  const val = (k: DayType | "base"): Targets | undefined => t[k] ?? (k === "base" ? t.training : undefined);
  const set = (k: DayType | "base", patch: Partial<Targets>) => setT((o) => {
    const x = { ...(o[k] ?? val(k) ?? { kcal: NaN, protein: NaN, carbs: NaN, fat: NaN, water: 0 }), ...patch };
    // Calories, protein and fat are chosen; carbs are what is left. Typing carbs moves the calories instead.
    if ("carbs" in patch) { if ([x.protein, x.carbs, x.fat].every(Number.isFinite)) x.kcal = targetKcal(x); }
    else if (["kcal", "protein", "fat"].some((f) => f in patch) && [x.kcal, x.protein, x.fat].every(Number.isFinite)) x.carbs = carbsFor(x.kcal, x.protein, x.fat);
    return { ...o, [k]: x };
  });
  // A strength coach starts with just the numbers; everything else is one tap away, and open when it is in use.
  const [full, setFull] = useState(() => !!c.me.nutritionist || !!edit || varies || !!from?.goal?.kg);
  const vary = (on: boolean) => {
    if (!on) { setT((o) => ({ ...o, base: o.training ?? o.base })); setSplit([]); return; }
    const b = val("base"); setT((o) => ({ ...o, training: o.training ?? b, rest: o.rest ?? b })); setSplit(["training", "rest"]);
  };
  const extra = (k: DayType) => { if (split.includes(k)) setSplit(split.filter((x) => x !== k)); else { setT((o) => ({ ...o, [k]: o[k] ?? o.training })); setSplit(ORDER.filter((x) => x === k || split.includes(x))); } };
  const suggest = () => {
    const s = startingPoint(v, phase, today);
    if (!s) { setWhy("There is no weight yet, so there is nothing to build on. Ask for a few weigh-ins first."); return; }
    setWhy(s.why);
    // With separate rest days the week still averages out at the suggested number.
    const at = (kcal: number): Targets => ({ ...s.t, kcal, carbs: carbsFor(kcal, s.t.protein, s.t.fat) }), n = range(start, addDays(start, 6)).filter((d) => (own ? train.includes(new Date(`${d}T12:00`).getDay()) : v.data.info(d).trains)).length;
    const rest = split.includes("rest") && n > 0 && n < 7 ? s.t.kcal - 150 : s.t.kcal, on = rest < s.t.kcal ? round(s.t.kcal + (150 * (7 - n)) / n, 25) : s.t.kcal;
    setT((o) => ({ ...o, base: s.t, training: at(on), rest: at(rest), heavy: at(on), meet: at(Math.max(s.burn, on)) }));
  };
  const targets = useMemo(() => { const out: Partial<PlanTargets> = {}; for (const k of keys) { const x = val(k); if (x) out[k] = x; } if (!out.base && val(first)) out.base = val(first); return out as PlanTargets; }, [t, split]);
  const complete = keys.every((k) => { const x = val(k); return !!x && [x.kcal, x.protein, x.carbs, x.fat].every((n) => Number.isFinite(n) && n >= 0) && x.kcal >= 500; });
  const schedule = { ...(own ? { training: train } : {}), ...(split.includes("heavy") ? { heavy } : {}) };
  const draft = { targets, schedule } as Plan;
  const week = complete ? range(start, addDays(start, 6)).map((d) => targetsOf(draft, dayTypeOn(d, draft, undefined, v.data.info(d)))!) : [], mean = week.length ? week.reduce((s, x) => s + x.kcal, 0) / week.length : null;
  const warn: string[] = [];
  if (complete && w) {
    const low = Math.min(...keys.map((k) => val(k)!.protein)) / w, fat = Math.min(...keys.map((k) => val(k)!.fat)) / w;
    if (mean! / w < 25) warn.push(`On average ${kgText(mean! / w, 0)} kcal per kg a day. That is low for someone who trains: watch energy, recovery and, where it applies, the menstrual cycle.`);
    if (low < 1.4) warn.push(`Protein goes down to ${kgText(low)} g per kg. Around 1,6 to 2,2 is usual for strength training.`);
    if (fat < 0.5) warn.push(`Fat goes down to ${kgText(fat)} g per kg. Below 0,5 is hard to keep up.`);
    for (const k of keys) { const x = val(k)!; if (Math.abs(targetKcal(x) - x.kcal) > 40) { warn.push(`${k === "base" ? "The macros" : `The macros of ${DAY_TYPE_LABEL[k].toLowerCase()}s`} add up to ${kcalText(targetKcal(x))} kcal, not ${kcalText(x.kcal)}.`); break; } }
  }
  if (goalKg != null && by && w && by > today) { const pct = ((goalKg - w) / w) * 100 / Math.max(1, range(today, by).length / 7); if (Math.abs(pct) > 1) warn.push(`Reaching ${kgText(goalKg)} kg by then takes ${kgText(Math.abs(pct))}% bodyweight a week. Up to about 0,7% is a pace that keeps strength better.`); }
  const save = async () => {
    setBusy(true); setErr("");
    // One plan per start day: saving again on the same day replaces it.
    const same = v.data.plans.find((p) => p.valid_from === start && p.id !== edit?.id), id = edit?.id ?? same?.id ?? uid();
    const bad = await c.savePlan({ id, user_id: v.userId, valid_from: start, phase, label: label.trim(), targets, schedule, goal: { ...(goalKg != null ? { kg: goalKg } : {}), ...(by && goalKg != null ? { by } : {}) }, message: message.trim(), deleted: false, client_at: 0 });
    if (!bad && edit && same) await c.savePlan({ ...same, deleted: true });
    setBusy(false);
    if (bad) setErr(bad); else onClose(start <= today ? "The plan is live" : `The plan starts ${day(start, { weekday: "long", day: "numeric", month: "long" })}`);
  };
  const toggle = (list: number[], n: number) => (list.includes(n) ? list.filter((x) => x !== n) : [...list, n]);
  const Days = ({ list, onList, label: l }: { list: number[]; onList: (n: number[]) => void; label: string }) => <div className="cn-week" role="group" aria-label={l}>{WD.map(([n, s]) => <button key={n} type="button" aria-pressed={list.includes(n)} onClick={() => onList(toggle(list, n))}>{s}</button>)}</div>;
  const monday = addDays(weekStart(today, 1), 7);
  return (
    <Modal title={edit ? "Change this plan" : v.data.plans.length ? "New plan" : "First plan"} sub={`${v.client.name}${w ? `, ${kgText(w)} kg on average` : ""}. What ran before stays in the history with its own targets.`} onClose={() => onClose()}>
      <div className="cn-form">
        <div className={`cn-cols${full ? "" : " two"}`}>
          {full && <div className="cn-num"><label htmlFor="cn-start">Starts</label><input id="cn-start" type="date" className="cc-db-search" value={start} min={today} onChange={(e) => e.target.value && setStart(e.target.value)} /><small>{start === today ? "Today" : <button type="button" className="cn-link" onClick={() => setStart(today)}>Today</button>}{" · "}{start === monday ? "Monday" : <button type="button" className="cn-link" onClick={() => setStart(monday)}>Next Monday</button>}</small></div>}
          <div className="cn-num"><label htmlFor="cn-phase">{full ? "Phase" : "What is the aim"}</label><select id="cn-phase" className="cc-db-search" value={phase} onChange={(e) => setPhase(e.target.value as Phase)}>{PHASES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          {full && <div className="cn-num"><label htmlFor="cn-label">Name <span>optional</span></label><input id="cn-label" className="cc-db-search" maxLength={80} value={label} placeholder="Weeks 1 to 4" onChange={(e) => setLabel(e.target.value)} /></div>}
          {!full && <button type="button" className="cc-mini cn-low" onClick={suggest}>Suggest a start</button>}
        </div>
        {full && <div className="cn-between"><Tabs label="Targets" value={varies ? "days" : "same"} options={[["same", "Same every day"], ["days", "Different per day"]]} onPick={(x) => vary(x === "days")} /><button type="button" className="cc-mini" onClick={suggest}>Suggest a start</button></div>}
        {why && <p className="cn-info">{why}</p>}
        <div className="cn-grid" role="group" aria-label="Targets">
          {keys.map((k) => { const x = val(k); return <div key={k} className="cn-line">{varies && <b>{DAY_TYPE_LABEL[k as DayType]}</b>}
            <NumIn label="Calories" unit="kcal" value={x?.kcal ?? null} onValue={(n) => set(k, { kcal: n ?? NaN })} hint={w && x?.kcal ? `${kgText(x.kcal / w, 0)} per kg` : undefined} />
            <NumIn label="Protein" unit="g" value={x?.protein ?? null} onValue={(n) => set(k, { protein: n ?? NaN })} hint={hint(x, "protein", w)} />
            <NumIn label="Fat" unit="g" value={x?.fat ?? null} onValue={(n) => set(k, { fat: n ?? NaN })} hint={hint(x, "fat", w)} />
            <NumIn label="Carbs" unit="g" value={x?.carbs ?? null} onValue={(n) => set(k, { carbs: n ?? NaN })} hint={hint(x, "carbs", w) ?? "The rest"} />
            {!edit && <NumIn label="Water" unit="ml" value={x?.water || null} onValue={(n) => set(k, { water: n ?? 0 })} />}</div>; })}
        </div>
        {varies && <div className="cn-between"><div className="cc-chips" style={{ margin: 0 }}>{(["heavy", "meet"] as DayType[]).map((k) => <button key={k} type="button" className="cc-chip" aria-current={split.includes(k)} aria-pressed={split.includes(k)} onClick={() => extra(k)}>{split.includes(k) ? "" : "+ "}{DAY_TYPE_LABEL[k]}</button>)}</div>{mean != null && <span className="cc-cell-s n-num">{kcalText(mean)} kcal a day over the first week</span>}</div>}
        {varies && <div className="cn-sched"><label className="cn-check"><input type="checkbox" checked={!own} onChange={(e) => setOwn(!e.target.checked)} />Training days follow the training program</label>{own && <Days label="Training days" list={train} onList={setTrain} />}{split.includes("heavy") && <><span className="cc-cell-s">Heavy days</span><Days label="Heavy days" list={heavy} onList={setHeavy} /></>}</div>}
        {full && <div className="cn-cols two"><NumIn label="Goal weight" optional unit="kg" value={goalKg} onValue={setGoalKg} hint={v.data.classLimit ? <button type="button" className="cn-link" onClick={() => { setGoalKg(v.data.classLimit); if (v.data.meet) setBy(v.data.meet.date); }}>Use class {v.data.className}{v.data.meet ? ` and ${v.data.meet.name}` : ""}</button> : undefined} /><div className="cn-num"><label htmlFor="cn-by">By <span>optional</span></label><input id="cn-by" type="date" className="cc-db-search" value={by} min={today} onChange={(e) => setBy(e.target.value)} /></div></div>}
        <div className="cn-num"><label htmlFor="cn-msg">Note with the plan <span>the athlete reads this</span></label><textarea id="cn-msg" className="cc-db-search" rows={2} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
        {!full && <button type="button" className="cn-link" onClick={() => setFull(true)}>More options: other start day, rest days, goal weight</button>}
        {warn.map((x) => <p key={x} className="cn-warn">{x}</p>)}
        {err && <p className="cn-warn bad" role="alert">{err}</p>}
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={() => onClose()}>Cancel</button><button className="cc-mini cc-mini-solid" disabled={!complete || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save plan"}</button></div>
    </Modal>
  );
}
