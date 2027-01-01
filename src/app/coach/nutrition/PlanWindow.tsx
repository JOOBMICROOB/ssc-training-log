import { useMemo, useState } from "react";
import { withOwnGoals } from "../../../lib/nutrition/goal";
import { amountText, fineText, itemNutrients, kcalText, litres, planOn, sum, targetsOf } from "../../../lib/nutrition/calc";
import { draftNames } from "../../../lib/nutrition/drafts";
import { doseText, folded, guideAmount, rangeOf, shownRows, type GuidePart } from "../../../lib/nutrition/guide";
import { freshPlan, optionsOf, slotOf } from "../../../lib/nutrition/mealPlans";
import { DAY_TYPE_LABEL, phaseLabel, type DayType, type Item, type Targets } from "../../../lib/nutrition/types";
import { mealLook } from "../../athlete/nutrition/ui";
import { Icon } from "../Icon";
import { Modal } from "../ProgramModals";
import { longDay, Tabs, useCoach, type View } from "./shared";

const MACROS = ["kcal", "protein", "carbs", "fat"] as const, TONE = { kcal: "green", protein: "blue", carbs: "gold", fat: "violet" } as const;
const Heads = () => <>{([["kcal", "kcal"], ["protein", "Protein"], ["carbs", "Carbs"], ["fat", "Fat"]] as const).map(([k, t]) => <th key={k}><i className={`cn-key c-${TONE[k]}`} aria-hidden="true" />{t}</th>)}</>;

/** The plan and the guidelines of an athlete on one page, to read next to the recap. What the athlete has now, so never a draft. */
export function PlanWindow({ v, date, past, onChange, onClose }: { v: View; /** the targets of this day */ date: string; /** it is a day of an earlier week */ past: boolean; /** to the page where it can be changed */ onChange: () => void; onClose: () => void }) {
  const p = v.live, plan = planOn(p.plans, date), own = plan ? null : planOn(withOwnGoals([], p.settings), date), t = plan ?? own, first = v.client.name.split(" ")[0], waits = v.by ? [] : draftNames(p.drafts);
  const types = (["training", "heavy", "rest", "meet"] as DayType[]).filter((k) => t?.targets[k]), rows: [string, Targets][] = t ? [...types.map((k): [string, Targets] => [DAY_TYPE_LABEL[k], t.targets[k]!]), ...(types.length < 2 ? [[types.length ? "Other days" : "Every day", t.targets.base] as [string, Targets]] : [])] : [];
  const g = p.guide, supp = g.supplements ?? [], parts = ([["rpe", "Extra carbs for heavy sessions"], ["food", "Nutrition guidelines"], ["hydration", "Hydration"]] as [GuidePart, string][]).map(([k, title]) => ({ title, rows: shownRows(g, k, true).flatMap((x) => x.rows.map((r) => { const i = folded(g[k]![r.key], r), a = guideAmount(i, r.unit); return { key: r.key, name: x.title ? `${x.title.replace(/^Minimum f/, "F")}, ${r.title.toLowerCase()}`.replace(/^(Pre|Post)-workout nutrition, (pre-workout )?/, "$1-workout ") : r.title, amount: a && k === "rpe" ? `+${a}` : a && r.is ? `${r.is === "min" ? "≥" : "≤"} ${a}` : a, more: [i.timing, i.note].filter(Boolean).join(". "), hide: !!i.hide }; })) })).filter((x) => x.rows.length);
  return (
    <div className="cn-planwin"><Modal title={`Plan of ${v.client.name}`} sub={plan ? `${plan.label ? `${plan.label}, ` : ""}${phaseLabel(plan.phase).toLowerCase()}, since ${longDay(plan.valid_from)}${past ? ". These were the targets of the week you look at; the guidelines and the template are those of now." : ""}` : "No plan of a coach yet"} onClose={onClose}>
      {waits.length > 0 && <p className="cn-info">This is what {first} has now. Not published yet: {waits.join(", ")}.</p>}
      <div className="cn-pw">
        <div>
          <section><h3>Daily targets</h3>
            {!rows.length ? <p className="cn-say">No targets yet.</p> : <table className="cn-table n-num"><thead><tr><th /><Heads /></tr></thead><tbody>{rows.map(([name, x]) => <tr key={name}><td>{name}</td>{MACROS.map((k) => <td key={k}><b>{kcalText(x[k])}</b><span className="cc-cell-s">{rangeOf(x[k]).map(kcalText).join("–")}</span></td>)}</tr>)}</tbody></table>}
            {rows.length > 0 && <p className="cc-cell-s">Small: the range of 15% either side, as {first} sees it.{t!.targets.base.water > 0 ? ` Water: ${[...new Set(rows.map(([, x]) => litres(+x.water)))].join(", ")}.` : ""}{own ? ` ${first} set this goal for themselves.` : ""}</p>}
            {plan?.message && <p className="cn-say">{plan.message}</p>}
          </section>
          {parts.map((x) => <section key={x.title}><h3>{x.title}</h3><dl className="n-num">{x.rows.map((r) => <div key={r.key}><dt>{r.name}{r.hide && <span className="cn-unit"> hidden</span>}{r.more && <small>{r.more}</small>}</dt><dd>{r.amount || "—"}</dd></div>)}</dl></section>)}
          {supp.length > 0 && <section><h3>Supplements</h3><dl className="n-num">{supp.map((s) => <div key={s.id}><dt>{s.name}{[s.timing, s.frequency, s.note].some(Boolean) && <small>{[s.timing, s.frequency, s.note].filter(Boolean).join(". ")}</small>}</dt><dd>{doseText(s) || "—"}</dd></div>)}</dl></section>}
          {!parts.length && !supp.length && <section><h3>Guidelines</h3><p className="cn-say">{p.checkinOn == null ? "Loading…" : "No guidelines filled in yet."}</p></section>}
        </div>
        <Template v={v} date={date} />
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={onChange}>{v.by ? "To the athlete's page" : "Change it on the athlete's page"}</button><button className="cc-mini cc-mini-solid" onClick={onClose}>Close</button></div>
    </Modal></div>
  );
}

/** The example day: per meal what, how much, and what it adds up to. With more options for a meal, one at a time. */
function Template({ v, date }: { v: View; date: string }) {
  const c = useCoach(), fv = c.foods.snapshot(), list = useMemo(() => v.live.mealPlans.map((p) => freshPlan(p, (id) => c.foods.get(id))), [v.live.mealPlans, fv]), followed = v.live.settings.mealPlan;
  const [id, setId] = useState(""), [opts, setOpts] = useState<Record<string, number>>({}), p = list.find((x) => x.id === id) ?? list.find((x) => x.id === followed) ?? list[0];
  if (!p) return <div><section><h3>Template</h3><p className="cn-say">{v.live.checkinOn == null ? "Loading…" : "No template with meals yet."}</p></section></div>;
  const meals = p.meals.map((m) => { const o = optionsOf(m), i = Math.min(opts[m.id] ?? 0, o.length - 1); return { m, o, i, items: o[i]?.items ?? [], note: o[i]?.note }; }).filter((x) => x.items.length), all = sum(meals.flatMap((x) => x.items));
  const plan = planOn(v.live.plans, date), target = targetsOf(plan, /rest/i.test(p.name) ? "rest" : /train/i.test(p.name) ? "training" : /meet|compet/i.test(p.name) ? "meet" : null), line = (n: ReturnType<typeof sum>) => <><td>{kcalText(n.kcal)}</td><td>{fineText(n.protein)}</td><td>{fineText(n.carbs)}</td><td>{fineText(n.fat)}</td><td>{fineText(n.fiber ?? 0)}</td></>;
  return (
    <div><section>
      <div className="cn-between"><h3>Template</h3>{list.length > 1 && <Tabs label="Version" value={p.id} options={list.map((x) => [x.id, x.name])} onPick={setId} />}</div>
      {(p.note || (list.length > 1 && p.id === followed)) && <p className="cn-say">{[p.id === followed && list.length > 1 ? "The version followed now." : "", p.note].filter(Boolean).join(" ")}</p>}
      <div className="cn-scroll"><table className="cn-table cn-diary n-num"><thead><tr><th>Product</th><th>Amount</th><Heads /><th>Fiber</th></tr></thead>
        {meals.map(({ m, o, i, items, note }) => <tbody key={m.id}><tr className="meal"><td><span className="cn-meal"><span className={`c-ic c-${mealLook(slotOf(m))[1]}`}><Icon name={mealLook(slotOf(m))[0]} /></span><span>{m.name}{o.length > 1 && <span className="cn-optpick" role="group" aria-label={`Options for ${m.name}`}>{o.map((x, n) => <button key={x.id} aria-pressed={n === i} aria-label={`Option ${n + 1}`} onClick={() => setOpts({ ...opts, [m.id]: n })}>{n + 1}</button>)}</span>}</span></span></td><td />{line(sum(items))}</tr>
          {items.map((x: Item, n) => <tr key={n}><td>{x.name}<span className="cc-cell-s">{x.brand}<span className="cn-u">{x.brand ? ", " : ""}{amountText(x)}</span></span></td><td>{amountText(x)}</td>{line(itemNutrients(x))}</tr>)}{note && <tr className="note"><td colSpan={7}>{note}</td></tr>}</tbody>)}
        <tfoot><tr><td>Total</td><td />{line(all)}</tr>{target && <tr className="tgt"><td>Target</td><td /><td>{kcalText(target.kcal)}</td><td>{Math.round(target.protein)}</td><td>{Math.round(target.carbs)}</td><td>{Math.round(target.fat)}</td><td /></tr>}</tfoot></table></div>
    </section></div>
  );
}
