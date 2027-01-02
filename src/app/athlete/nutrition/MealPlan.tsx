import { known, T } from "../../../lib/i18n";
import { useRef, useState } from "react";
import { GoalSheet } from "./GoalSheet";
import { isOwnPlan, shares } from "../../../lib/nutrition/goal";
import { amountText, itemNutrients, kcalText, kgText, litres, nextPlan, planOn, sum, targetsOf } from "../../../lib/nutrition/calc";
import { doseText, folded, guideAmount, LIMIT_TEXT, rangeOf, shownRows, type GuidePart } from "../../../lib/nutrition/guide";
import { isLogged, optionOf, optionsOf, planItems, slotOf } from "../../../lib/nutrition/mealPlans";
import { DAY_TYPE_LABEL, phaseLabel, type DayType, type PlanMeal, type PlanOption, type Targets } from "../../../lib/nutrition/types";
import { Facts } from "./FoodSheets";
import { dayFacts, dayName, longDate, mealsOf, useNutri } from "./state";
import { Empty, Fold, I, mealLook, Seg, Sheet, SheetHead, Tile, useFold, type Tone } from "./ui";

type Tab = "template" | "guide" | "supp";
let last: Tab = "template";
/** What the coach advises: a template to pick meals from, the numbers and how to use them, supplements. */
export function Mealplan({ date }: { date: string }) {
  const [tab, setTab] = useState<Tab>(last);
  return <>
    <h1>{T("Mealplan")}</h1>
    <Seg label={T("Show")} value={tab} options={[["template", T("Template")], ["guide", T("Guidelines")], ["supp", T("Supplements")]]} onPick={(t) => { last = t; setTab(t); }} style={{ margin: "16px 0 4px" }} />
    {tab === "template" ? <Template date={date} /> : tab === "guide" ? <Guidelines date={date} /> : <Supplements />}
  </>;
}

/* ------------------------------------------------------------------ template --- */
function Template({ date }: { date: string }) {
  const n = useNutri(), p = n.mealPlan, meals = (p?.meals ?? []).filter((m) => optionsOf(m).length > 0);
  if (!p || !meals.length) return <Empty ic="food" tone="green" title={T("No template yet")}><p>{T("Your coach can put meals here to choose from. You can already log what you eat in your diary.")}</p></Empty>;
  return <>
    {n.mealPlans.length > 1 && <label className="nu-num"><span className="n-label">{T("Version")}</span><select className="n-field nu-sel" value={p.id} onChange={(e) => n.store.setSettings({ mealPlan: e.target.value })}>{n.mealPlans.map((x) => <option key={x.id} value={x.id}>{known(x.name)}</option>)}</select></label>}
    {p.note && <p className="n-cue" style={{ margin: "14px 0 0" }}>{p.note}</p>}
    <p className="n-s" style={{ marginTop: 14 }}>{T`Examples from your coach, not a fixed menu. Pick the option that suits you; plus logs it for ${dayName(date, n.today).toLowerCase()}.`}</p>
    {meals.map((m) => <TemplateMeal key={m.id} m={m} date={date} />)}
  </>;
}
function TemplateMeal({ m, date }: { m: PlanMeal; date: string }) {
  const n = useNutri(), [open, setOpen] = useFold(`tpl|${m.id}`), [sheet, setSheet] = useState(false), all = optionsOf(m), o = optionOf(m, n.settings.options)!, t = sum(o.items), had = isLogged(m, n.byDay.get(date) ?? []), [ic, tone] = mealLook(slotOf(m)), at = all.findIndex((x) => x.id === o.id);
  const pick = (x: PlanOption) => n.store.setSettings({ options: { ...n.settings.options, [m.id]: x.id } });
  const last = useRef(0); // a double tap is one meal
  const add = (times = 1, to = slotOf(m)) => { if (Date.now() - last.current < 700) return; last.current = Date.now(); const rows = n.add(planItems(o, times), date, to, true); n.say(T`${known(m.name)} added · ${kcalText(sum(rows).kcal)} kcal`, () => n.remove(rows)); };
  return (
    <section className={`nu-meal c-${tone}`} aria-label={known(m.name)}>
      <div className="n-head"><Tile n={ic} tone={tone} /><button className="ti" aria-expanded={open} onClick={() => setOpen(!open)}><h2>{known(m.name)}<I n="down" sm cls="fo" /></h2><span className="n-s n-num">{T`${all.length > 1 ? `${T`Option ${at + 1},`} ` : ""}${kcalText(t.kcal)} kcal · ${Math.round(t.protein)} g protein`}</span></button>
        {had ? <span className="nu-had"><I n="check" sm />{T("Logged")}</span> : <button className="n-round sm nu-plus" aria-label={T`Log ${known(m.name)}`} onClick={() => add()}><I n="plus" /></button>}</div>
      <Fold open={open}>
        {all.length > 1 && <div className="nu-options" role="group" aria-label={T`Options for ${known(m.name)}`}>{all.map((x, i) => <button key={x.id} type="button" className={i === at ? "on" : ""} aria-pressed={i === at} onClick={() => pick(x)}>{T`Option ${i + 1}`}</button>)}</div>}
        {o.items.map((it, i) => <div key={i} className="nu-line n-num"><span>{it.name}</span><span className="n-s">{amountText(it)}</span></div>)}
        {o.note && <p className="n-s" style={{ margin: "8px 0 0" }}>{o.note}</p>}
        <button className="n-link" onClick={() => setSheet(true)}>{T("Another amount or meal")}</button>
      </Fold>
      {sheet && <PlanMealSheet m={m} o={o} date={date} onAdd={add} onClose={() => setSheet(false)} />}
    </section>
  );
}
function PlanMealSheet({ m, o, date, onAdd, onClose }: { m: PlanMeal; o: PlanOption; date: string; onAdd: (times: number, to: string) => void; onClose: () => void }) {
  const n = useNutri(), [k, setK] = useState(1), [to, setTo] = useState(slotOf(m)), items = planItems(o, k), slots = mealsOf(n, []);
  return (
    <Sheet label={known(m.name)} onClose={onClose}>{(close) => <>
      <SheetHead title={known(m.name)} sub={n.mealPlan && known(n.mealPlan.name)} onClose={() => close()} />
      <Facts n={sum(items)} />
      {items.map((it, i) => <div key={i} className="n-between n-num" style={{ minHeight: 42, borderTop: i ? "1px solid var(--n-line)" : 0 }}><span>{it.name}<span className="n-s" style={{ display: "block" }}>{amountText(it)}</span></span><span className="n-2">{kcalText(itemNutrients(it).kcal)}</span></div>)}
      <div className="n-between" style={{ marginTop: 14 }}><span className="n-2">{T("How much of it")}</span><div className="n-qty n-num"><button aria-label={T("Less")} disabled={k <= 0.25} onClick={() => setK(k - 0.25)}>−</button><b style={{ minWidth: 48 }}>{Math.round(k * 100)}%</b><button aria-label={T("More")} disabled={k >= 3} onClick={() => setK(k + 0.25)}>+</button></div></div>
      <label className="nu-num"><span className="n-label">{T("Log as")}</span><select className="n-field nu-sel" value={to} onChange={(e) => setTo(e.target.value)}>{(slots.some((s) => s.id === slotOf(m)) ? slots : [...slots, { id: slotOf(m), name: known(m.name) }]).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <button className="n-btn" style={{ marginTop: 16 }} onClick={() => close(() => onAdd(k, to))}>{T`Log for ${dayName(date, n.today).toLowerCase()}`}</button>
      <p className="n-s" style={{ marginTop: 10, textAlign: "center" }}>{T("You can still change each food in your diary. The template stays as it is.")}</p>
    </>}</Sheet>
  );
}

/* ---------------------------------------------------------------- guidelines --- */
const INTAKE: ["kcal" | "protein" | "carbs" | "fat", string, string, Tone][] = [["kcal", T("Daily calories"), "kcal", "green"], ["protein", T("Protein"), "g", "blue"], ["carbs", T("Carbohydrates"), "g", "gold"], ["fat", T("Fat"), "g", "violet"]];
/** Target in the middle, the recommended range (15% either side) around it. */
const Intake = ({ t, own }: { t: Targets; own?: boolean }) => { const part = shares(t); return <div className="nu-intake n-num">{INTAKE.map(([k, name, unit, tone]) => { const [lo, hi] = rangeOf(+t[k]); return (
  <div key={k} className={`c-${tone}`}><div className="n-between"><span>{name}</span><b>{kcalText(+t[k])} <small>{T`${unit} target`}</small></b></div>
    <span className="nu-band" aria-hidden="true"><i /><u /></span><span className="n-s">{k !== "kcal" && part ? T`${part[k]}% of the calories, range` : own ? T("Range") : T("Recommended range")} {kcalText(lo)} – {kcalText(hi)} {unit}</span></div>); })}</div>; };

function Guidelines({ date }: { date: string }) {
  const n = useNutri(), plan = planOn(n.data.plans, n.today), next = nextPlan(n.data.plans, n.today), kinds = plan ? (["training", "heavy", "rest", "meet"] as DayType[]).filter((k) => plan.targets[k]) : [];
  const now = dayFacts(n, date).type, mine = (now === "meet" ? ["meet", "heavy", "training"] : now === "heavy" ? ["heavy", "training"] : [now]).find((k) => kinds.includes(k as DayType)) as DayType | undefined, [kind, setKind] = useState<DayType | "">(mine ?? ""), t = targetsOf(plan, kind || null), rpe = shownRows(n.guide, "rpe"), water = shownRows(n.guide, "hydration"), food = shownRows(n.guide, "food");
  const [aim, setAim] = useState(false), own = isOwnPlan(plan), sheet = aim && <GoalSheet onClose={() => setAim(false)} />;
  if (!t && !rpe.length && !water.length && !food.length) return <><Empty ic="note" tone="blue" title={n.goalLocked ? T("No guidelines yet") : T("No goal yet")}>{n.goalLocked ? <p>{T("Your coach hasn't set targets or guidelines yet. You can already log: that is what they are built on.")}</p> : <><p>{T("Choose how much you want to eat and drink a day, and your diary shows how far you are.")}</p><button className="n-btn" style={{ marginTop: 16 }} onClick={() => setAim(true)}>{T("Set your goal")}</button></>}</Empty>{sheet}</>;
  return <>{sheet}
    {!t && !n.goalLocked && <button className="n-row box" onClick={() => setAim(true)}><Tile n="food" tone="green" /><span className="t"><b>{T("Set your goal")}</b><span className="n-s">{T("Calories, macros and water a day")}</span></span><I n="go" /></button>}
    {plan && t && <Block id="intake" title={own ? T("Your goal") : T("Daily Intake Guidelines")} sub={own ? T("Set by yourself") : T`${phaseLabel(plan.phase)}${plan.label ? `, ${plan.label}` : ""}, from ${longDate(plan.valid_from)}`} ic="food" tone="green">
      {kinds.length > 0 && <div className="nu-options" role="group" aria-label={T("Kind of day")}>{[...kinds, ...(kinds.length < 3 || !mine ? [""] : [])].map((k) => <button key={k} type="button" className={k === kind ? "on" : ""} aria-pressed={k === kind} onClick={() => setKind(k as DayType | "")}>{k ? DAY_TYPE_LABEL[k as DayType] : T("Other days")}</button>)}</div>}
      <Intake t={t} own={own} />
      <p className="n-s">{T("Aim for the target. Anywhere in the range is a good day.")}</p>
      {own && !n.goalLocked && <button className="n-btn q" style={{ marginTop: 14 }} onClick={() => setAim(true)}>{T("Change my goal")}</button>}
      {plan.message && <p className="n-cue" style={{ margin: "10px 0 0" }}>{plan.message}</p>}
      {plan.goal?.kg && <p className="n-s n-num" style={{ marginTop: 10 }}>{T`Goal weight ${kgText(+plan.goal.kg)} kg${plan.goal.by ? ` ${T`by ${longDate(plan.goal.by)}`}` : ""}`}</p>}
      {next && <p className="n-s n-num" style={{ marginTop: 10 }}>{T`From ${longDate(next.valid_from)}: ${kcalText(next.targets.base.kcal)} kcal, ${Math.round(next.targets.base.protein)} g protein, ${Math.round(next.targets.base.carbs)} g carbs, ${Math.round(next.targets.base.fat)} g fat.`}</p>}
    </Block>}
    {rpe.length > 0 && <Block id="rpe" title={T("Training Intensity Guidelines")} sub={T("Extra carbohydrates for demanding sessions")} ic="bar" tone="gold">
      <Rows part="rpe" plus /><p className="n-s" style={{ marginTop: 8 }}>{T("On a day you train this hard, add these carbohydrates on top of your target for that day. Lighter sessions need nothing extra.")}</p></Block>}
    {water.length > 0 && <Block id="water" title={T("Hydration Recommendations")} sub={T("Advice to go by, not a target to hit")} ic="drop" tone="cyan">
      <Rows part="hydration" />{t && t.water > 0 && <p className="n-s n-num" style={{ marginTop: 8 }}>{T`The water you log in your diary counts towards ${litres(+t.water)} a day.`}</p>}</Block>}
    {food.length > 0 && <Block id="food" title={T("Nutrition Recommendations")} sub={T("Fiber, before and after training")} ic="leaf" tone="green"><Rows part="food" /></Block>}
  </>;
}
function Block({ id, title, sub, ic, tone, children }: { id: string; title: string; sub: string; ic: Parameters<typeof Tile>[0]["n"]; tone: Tone; children: React.ReactNode }) {
  const [open, setOpen] = useFold(`guide|${id}`);
  return <section className={`nu-meal c-${tone}`} aria-label={title}><div className="n-head"><Tile n={ic} tone={tone} /><button className="ti" aria-expanded={open} onClick={() => setOpen(!open)}><h2 className="wrap">{title}</h2><span className="n-s">{sub}</span></button><I n="down" cls={`fo${open ? " up" : ""}`} /></div><Fold open={open}>{children}</Fold></section>;
}
function Rows({ part, plus }: { part: GuidePart; plus?: boolean }) {
  const { guide } = useNutri();
  return <>{shownRows(guide, part).map((g) => <div key={g.title} className="nu-guide">{g.title && <h3 className="n-sub">{g.title}</h3>}{g.rows.map((r) => { const i = folded(guide[part]![r.key], r), a = guideAmount(i, r.unit); return (
    <div key={r.key} className="nu-tip2"><div className="n-between"><span><b>{known(r.title)}</b>{(r.is && a ? LIMIT_TEXT[r.is] : r.hint) && <span className="n-s">{r.is && a ? LIMIT_TEXT[r.is] : r.hint}</span>}</span>{a && <b className="am n-num">{plus ? "+ " : ""}{a}{plus && <small>{" "}{T("carbs")}</small>}</b>}</div>
      {i.timing && <p><span className="n-s">{T("When")}</span> {i.timing}</p>}{i.note && <p className="nt">{i.note}</p>}</div>); })}</div>)}</>;
}

/* --------------------------------------------------------------- supplements --- */
function Supplements() {
  const { guide } = useNutri(), list = guide.supplements ?? [];
  if (!list.length) return <Empty ic="leaf" tone="coral" title={T("No supplements")}><p>{T("Your coach hasn't recommended any. You don't have to do anything.")}</p></Empty>;
  return <>
    <h2 style={{ marginTop: 18 }}>{T("Recommended Supplements")}</h2><p className="n-s">{T("Chosen for you by your coach.")}</p>
    {list.map((s) => <section key={s.id} className="nu-meal nu-supp" aria-label={s.name}><div className="n-between"><h3>{s.name}</h3>{doseText(s) && <b className="n-num">{doseText(s)}</b>}</div>
      {(s.frequency || s.timing) && <dl>{s.frequency && <div><dt>{T("How often")}</dt><dd>{known(s.frequency)}</dd></div>}{s.timing && <div><dt>{T("When")}</dt><dd>{s.timing}</dd></div>}</dl>}
      {s.note && <p className="n-2">{s.note}</p>}</section>)}
  </>;
}
