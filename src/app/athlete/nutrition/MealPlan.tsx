import { useState } from "react";
import { amountText, itemNutrients, kcalText, kgText, nextPlan, planOn, sum } from "../../../lib/nutrition/calc";
import { isLogged, planItems, slotOf } from "../../../lib/nutrition/mealPlans";
import { DAY_TYPE_LABEL, phaseLabel, type DayType, type Plan, type PlanMeal, type Targets } from "../../../lib/nutrition/types";
import { Facts } from "./FoodSheets";
import { dayName, longDate, mealsOf, useNutri } from "./state";
import { I, mealLook, Sheet, SheetHead, Tile } from "./ui";

/** Which version of the meal plan to follow. It stays chosen until the athlete picks another. */
export function PlanPicker({ label = "Meal plan" }: { label?: string }) {
  const n = useNutri();
  if (!n.mealPlan) return null;
  return n.mealPlans.length < 2 ? <p className="n-sub" style={{ marginTop: 12 }}>{n.mealPlan.name}</p>
    : <label className="nu-num"><span className="n-label">{label}</span><select className="n-field nu-sel" value={n.mealPlan.id} onChange={(e) => n.store.setSettings({ mealPlan: e.target.value })}>{n.mealPlans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>;
}

/** The meals of the chosen version. Plus logs the whole meal, a tap shows what is in it. */
export function PlanMeals({ date, slot, onAdd }: { date: string; slot?: string; onAdd?: (ids: string[]) => void }) {
  const n = useNutri(), [open, setOpen] = useState<PlanMeal | null>(null), day = n.byDay.get(date) ?? [];
  const meals = (n.mealPlan?.meals ?? []).filter((m) => m.items.length), list = slot ? [...meals].sort((a, b) => +(slotOf(b, n.own) === slot) - +(slotOf(a, n.own) === slot)) : meals;
  const add = (m: PlanMeal, times = 1, to = slot ?? slotOf(m, n.own)) => { const rows = n.add(planItems(m, times), date, to, true); n.say(`${m.name} added · ${kcalText(sum(rows).kcal)} kcal`, () => n.remove(rows)); onAdd?.(rows.map((r) => r.id)); };
  return <>
    {list.map((m) => { const t = sum(m.items), had = isLogged(m, day), [ic, tone] = mealLook(m.slot); return (
      <div key={m.id} className="n-row sm nu-planrow"><button className="nu-open" onClick={() => setOpen(m)}><Tile n={ic} tone={tone} /><span className="t"><b>{m.name}</b><span className="n-s n-num">{kcalText(t.kcal)} kcal · {Math.round(t.protein)} g protein</span></span></button>
        {had ? <span className="nu-had"><I n="check" sm />Logged</span> : <button className="n-round sm nu-plus" aria-label={`Log ${m.name}`} onClick={() => add(m)}><I n="plus" /></button>}</div>); })}
    {!list.length && <p className="n-lead" style={{ padding: "14px 0" }}>There are no meals in this version yet.</p>}
    {open && <PlanMealSheet m={open} date={date} to={slot ?? slotOf(open, n.own)} onAdd={(times, to) => add(open, times, to)} onClose={() => setOpen(null)} />}
  </>;
}
function PlanMealSheet({ m, date, to: first, onAdd, onClose }: { m: PlanMeal; date: string; to: string; onAdd: (times: number, to: string) => void; onClose: () => void }) {
  const n = useNutri(), [k, setK] = useState(1), [to, setTo] = useState(first), items = planItems(m, k);
  return (
    <Sheet label={m.name} onClose={onClose}>{(close) => <>
      <SheetHead title={m.name} sub={n.mealPlan?.name} onClose={() => close()} />
      {m.note && <p className="n-cue" style={{ margin: "10px 0 0" }}>{m.note}</p>}
      <Facts n={sum(items)} />
      {items.map((it, i) => <div key={i} className="n-between n-num" style={{ minHeight: 42, borderTop: i ? "1px solid var(--n-line)" : 0 }}><span>{it.name}<span className="n-s" style={{ display: "block" }}>{amountText(it)}</span></span><span className="n-2">{kcalText(itemNutrients(it).kcal)}</span></div>)}
      <div className="n-between" style={{ marginTop: 14 }}><span className="n-2">How much of it</span><div className="n-qty n-num"><button aria-label="Less" disabled={k <= 0.25} onClick={() => setK(k - 0.25)}>−</button><b style={{ minWidth: 48 }}>{Math.round(k * 100)}%</b><button aria-label="More" disabled={k >= 3} onClick={() => setK(k + 0.25)}>+</button></div></div>
      <label className="nu-num"><span className="n-label">Log as</span><select className="n-field nu-sel" value={to} onChange={(e) => setTo(e.target.value)}>{mealsOf(n, []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <button className="n-btn" style={{ marginTop: 16 }} onClick={() => close(() => onAdd(k, to))}>Log for {dayName(date, n.today).toLowerCase()}</button>
      <p className="n-s" style={{ marginTop: 10, textAlign: "center" }}>You can still change each food in your diary. The plan stays as it is.</p>
    </>}</Sheet>
  );
}

const TargetRow = ({ name, t }: { name: string; t: Targets }) => <tr><td>{name}</td><td>{kcalText(t.kcal)}</td><td>{Math.round(t.protein)}</td><td>{Math.round(t.carbs)}</td><td>{Math.round(t.fat)}</td></tr>;
function TargetCard({ p, title }: { p: Plan; title: string }) {
  const types = (["training", "heavy", "rest", "meet"] as DayType[]).filter((k) => p.targets[k]);
  return <section style={{ marginTop: 22 }}><div className="n-between"><h3 className="n-sub">{title}</h3><span className="n-badge">{phaseLabel(p.phase)}</span></div>
    <p className="n-s">{p.label ? `${p.label}, from` : "From"} {longDate(p.valid_from)}{p.goal?.kg ? ` · goal ${kgText(+p.goal.kg)} kg` : ""}</p>
    <table className="nu-table n-num" style={{ marginTop: 6 }}><thead><tr><th /><th>kcal</th><th>Protein</th><th>Carbs</th><th>Fat</th></tr></thead><tbody>{types.map((k) => <TargetRow key={k} name={DAY_TYPE_LABEL[k]} t={p.targets[k]!} />)}{types.length < 2 && <TargetRow name={types.length ? "Other days" : "Every day"} t={p.targets.base} />}</tbody></table>
    {p.message && <p className="n-cue" style={{ margin: "10px 0 0" }}>{p.message}</p>}</section>;
}
/** What the coach planned: the meals to eat, and the numbers they add up to. */
export function PlanSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const n = useNutri(), plan = planOn(n.data.plans, n.today), next = nextPlan(n.data.plans, n.today), all = n.mealPlan ? sum(n.mealPlan.meals.flatMap((m) => m.items)) : null;
  return (
    <Sheet label="Plan" onClose={onClose}>{(close) => <>
      <SheetHead title="Your plan" onClose={() => close()} />
      {n.mealPlan && <><PlanPicker />
        {n.mealPlan.note && <p className="n-cue" style={{ margin: "12px 0 4px" }}>{n.mealPlan.note}</p>}
        <div style={{ marginTop: 8 }}><PlanMeals date={date} /></div>
        {all && all.kcal > 0 && <p className="n-s n-num" style={{ marginTop: 6 }}>Together {kcalText(all.kcal)} kcal, {Math.round(all.protein)} g protein, {Math.round(all.carbs)} g carbs, {Math.round(all.fat)} g fat. Plus logs a meal for {dayName(date, n.today).toLowerCase()}.</p>}</>}
      {plan ? <TargetCard p={plan} title="Daily targets" /> : !n.mealPlan && <p className="n-lead" style={{ marginTop: 8 }}>Your coach hasn't made a plan yet. You can already log: that is what the plan is built on.</p>}
      {next && <TargetCard p={next} title="Next targets" />}
    </>}</Sheet>
  );
}
