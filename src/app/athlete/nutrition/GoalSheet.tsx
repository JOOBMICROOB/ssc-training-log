import { T } from "../../../lib/i18n";
import { useState } from "react";
import { kgText, litres } from "../../../lib/nutrition/calc";
import { goalFrom, goalNow, gramsOf, LEAST_KCAL, MOST_WATER, setGoal, shares, type Macro } from "../../../lib/nutrition/goal";
import type { Targets } from "../../../lib/nutrition/types";
import { avg7 } from "../../../lib/nutrition/weight";
import { useNutri } from "./state";
import { I, Num, Seg, Sheet, SheetHead } from "./ui";

/** How the calories are divided: three colours, with the share of each in words next to it. */
export function SplitBar({ t }: { t: Pick<Targets, Macro> }) {
  const s = shares(t);
  return s && <div className="nu-split" role="img" aria-label={T`Protein ${s.protein}%, carbs ${s.carbs}%, fat ${s.fat}% of your calories`}>{([["protein", "blue"], ["carbs", "gold"], ["fat", "violet"]] as const).map(([k, tone]) => s[k] > 0 && <i key={k} className={`c-${tone}`} style={{ flexGrow: s[k] }} />)}</div>;
}
/** In place of the button when a coach sets the goal. */
export const Locked = ({ what = T("goal") }: { what?: string }) => <p className="n-s nu-locked"><I n="lock" sm />{T`Your nutrition coach sets your ${what}`}</p>;

type Unit = "pct" | "g";
/** The athlete's own goal: calories and water a day, protein and fat to choose, carbs as the rest. */
export function GoalSheet({ onClose }: { onClose: () => void }) {
  const n = useNutri(), had = goalNow(n.settings, n.today), first = had ? shares(had) : null, w = avg7(n.data.weights, n.today) ?? n.data.weights[n.data.weights.length - 1]?.kg ?? null;
  const [kcal, setKcal] = useState<number | null>(had?.kcal ?? null), [unit, setUnit] = useState<Unit>("pct"), [water, setWater] = useState<number | null>(n.settings.waterGoal || null);
  // What was typed last is kept as it is; the other way of writing it follows from it.
  const [pct, setPct] = useState<Record<"protein" | "fat", number | null>>({ protein: first?.protein ?? 25, fat: first?.fat ?? 25 }), [gram, setGram] = useState<Record<"protein" | "fat", number | null>>({ protein: had?.protein ?? null, fat: had?.fat ?? null }), [typed, setTyped] = useState(false);
  const exact = !!had && !typed && kcal === had.kcal; // nothing changed: the goal as it was saved, not rounded over again
  const g = (m: "protein" | "fat") => (exact ? had[m] : unit === "g" ? gram[m] : pct[m] == null || !kcal ? null : gramsOf(m, pct[m]!, kcal));
  const { goal, why } = goalFrom(kcal, g("protein"), g("fat")), s = goal && shares(goal);
  const swap = (u: Unit) => { if (u === unit) return; if (u === "g") setGram({ protein: g("protein"), fat: g("fat") }); else if (s) setPct({ protein: s.protein, fat: s.fat }); setUnit(u); };
  const badWater = water != null && water > MOST_WATER, empty = kcal == null, waterOnly = empty && !had && !!water;
  const line = (m: "protein" | "fat", name: string, tone: string) => (
    <div className={`nu-gl c-${tone}`}><span className="nm"><i />{name}</span>
      {unit === "pct" ? <Num label={T`${name} in percent`} unit="%" value={pct[m]} onValue={(v) => { setTyped(true); setPct({ ...pct, [m]: v }); }} /> : <Num label={T`${name} in grams`} unit="g" value={gram[m]} onValue={(v) => { setTyped(true); setGram({ ...gram, [m]: v }); }} />}
      <span className="n-s n-num">{goal && s ? <><b>{unit === "pct" ? `${goal[m]} g` : `${s[m]}%`}</b>{w && m === "protein" && <><br />{T`${kgText(goal[m] / w)} g per kg`}</>}</> : ""}</span></div>);
  const save = () => { n.store.setSettings({ ...(goal ? { goals: setGoal(n.settings.goals, goal, n.today) } : {}), waterGoal: Math.round(water ?? 0) }); n.say(T("Your goal is saved")); };
  return (
    <Sheet label={T("Your goal")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("Your goal")} sub={T("Per day. You can change it whenever you want.")} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if ((goal || waterOnly) && !badWater) close(save); }}>
        <Num label={T("Calories")} unit="kcal" placeholder="2500" value={kcal} bad={kcal != null && kcal >= 1000 && !!why && kcal < LEAST_KCAL} onValue={setKcal} />
        <div className="n-between" style={{ marginTop: 18 }}><span className="n-label" style={{ margin: 0 }}>{T("Divided over")}</span><Seg label={T("Choose macros in")} value={unit} options={[["pct", T("Percent")], ["g", T("Grams")]]} onPick={swap} /></div>
        {goal && <SplitBar t={goal} />}
        <div className="nu-gls n-num">
          {line("protein", T("Protein"), "blue")}
          <div className="nu-gl c-gold"><span className="nm"><i />{T("Carbs")}</span><span className="rest">{goal && s ? unit === "pct" ? `${s.carbs}%` : `${goal.carbs} g` : T("The rest")}</span><span className="n-s n-num">{goal && s ? <><b>{unit === "pct" ? `${goal.carbs} g` : `${s.carbs}%`}</b><br />{T("the rest")}</> : ""}</span></div>
          {line("fat", T("Fat"), "violet")}
        </div>
        {why && kcal != null && kcal >= 100 && <p className="n-cue warn" role="status" style={{ margin: "14px 0 0" }}>{why}</p>}
        {goal && w && goal.kcal / w < 25 && <p className="n-cue" style={{ margin: "14px 0 0" }}>{T`That is ${kgText(goal.kcal / w, 0)} kcal per kg, which is low for someone who trains. Watch your energy and recovery, and tell your coach.`}</p>}
        <div style={{ marginTop: 18 }}><Num label={T("Water")} unit="ml" placeholder="2500" value={water} bad={badWater} onValue={setWater} /></div>
        {water ? <p className="n-s n-num" style={{ marginTop: 6 }}>{T`${litres(water)} a day`}</p> : null}
        <button className="n-btn" style={{ marginTop: 18 }} disabled={(!goal && !waterOnly) || badWater}>{had ? T("Save") : T("Set my goal")}</button>
      </form>
      {(had || !!n.settings.waterGoal) && <button type="button" className="n-quiet" onClick={() => close(() => { const old = n.settings; n.store.setSettings({ goals: [], waterGoal: 0 }); n.say(T("You have no goal now"), () => n.store.setSettings({ goals: old.goals ?? [], waterGoal: old.waterGoal ?? 0 })); })}>{T("Go on without a goal")}</button>}
    </>}</Sheet>
  );
}
