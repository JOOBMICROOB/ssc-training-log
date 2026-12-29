import { useMemo, useState } from "react";
import { amountText, dayTypeOn, foodItem, itemNutrients, kcalText, planOn, quickAmounts, sum, targetsOf, uid } from "../../../lib/nutrition/calc";
import { searchFoods } from "../../../lib/nutrition/foods";
import { freshPlan, PLAN_NAMES } from "../../../lib/nutrition/mealPlans";
import { DEFAULT_MEALS, type Item, type MealPlan, type MealSlot, type PlanMeal } from "../../../lib/nutrition/types";
import { mealLook } from "../../athlete/nutrition/ui";
import { showToast } from "../../athlete/toast";
import { Icon } from "../Icon";
import { Menu, MenuItem } from "../Menu";
import { Modal } from "../ProgramModals";
import { From, NumIn, today as now, useCoach, type View } from "./shared";

const Sum = ({ items }: { items: Item[] }) => { const t = sum(items); return <span className="cc-cell-s n-num">{kcalText(t.kcal)} kcal · {Math.round(t.protein)} P · {Math.round(t.carbs)} C · {Math.round(t.fat)} F</span>; };

/** Every version of what to eat. The athlete picks the version and logs its meals with one tap. */
export function MealPlansPanel({ v }: { v: View }) {
  const c = useCoach(), fv = c.foods.snapshot(), [edit, setEdit] = useState<MealPlan | null>(null), [open, setOpen] = useState("");
  const list = useMemo(() => v.person.mealPlans.map((p) => freshPlan(p, (id) => c.foods.get(id))), [v.person.mealPlans, fv]);
  const chosen = list.find((p) => p.id === v.person.settings.mealPlan) ?? list[0], next = list.reduce((m, p) => Math.max(m, p.sort + 1), 0);
  const blank = (): MealPlan => ({ id: uid(), user_id: v.userId, name: PLAN_NAMES.find((n) => !list.some((p) => p.name === n)) ?? "", note: "", sort: next, meals: DEFAULT_MEALS.map((m) => ({ id: uid(), name: m.name, slot: m.id, items: [] })), deleted: false, client_at: 0 });
  // A copy gets its own ids: two versions never share a meal.
  const copy = (p: MealPlan): MealPlan => ({ ...structuredClone(p), id: uid(), name: PLAN_NAMES.find((n) => !list.some((x) => x.name === n)) ?? `${p.name} (copy)`.slice(0, 60), sort: next, meals: p.meals.map((m) => ({ ...m, id: uid() })), client_at: 0 });
  const remove = async (p: MealPlan) => { if (confirm(`Remove ${p.name}? What the athlete already logged stays in the diary.`)) showToast((await c.saveMealPlan({ ...p, deleted: true })) ?? `${p.name} removed`); };
  return (
    <section className="cc-panel">
      <div className="cn-h"><h2>Meal plan</h2><From who="coach" /></div>
      {!list.length && <p className="cn-say">{v.person.checkinOn == null ? "Loading…" : "No meals planned yet. Make one version, or more for different days: the athlete chooses which one to follow and logs its meals with one tap."}</p>}
      {list.map((p) => <div key={p.id} className="cn-plan"><div className="cn-between" style={{ flexWrap: "nowrap" }}><button className="cn-name" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? "" : p.id)}><b>{p.name}</b><Sum items={p.meals.flatMap((m) => m.items)} /></button><Menu button={<Icon name="more" className="sm" />} title={`More for ${p.name}`}>{(close) => <><MenuItem icon="edit" onClick={() => { close(); setEdit(p); }}>Edit</MenuItem><MenuItem icon="copy" hint="As a new version" onClick={() => { close(); setEdit(copy(p)); }}>Duplicate</MenuItem><MenuItem icon="bin" danger onClick={() => { close(); void remove(p); }}>Remove</MenuItem></>}</Menu></div>
        {list.length > 1 && chosen?.id === p.id && <span className="cn-tag cn-chosen">Followed now</span>}
        {open === p.id && <div className="cn-meals">{p.note && <p className="cn-say">{p.note}</p>}{p.meals.filter((m) => m.items.length).map((m) => <div key={m.id}><b>{m.name}</b><Sum items={m.items} /><p className="cn-say">{m.items.map((i) => `${i.name}, ${amountText(i)}`).join("\n")}</p></div>)}</div>}</div>)}
      <button className="cc-mini cc-mini-solid cn-full" disabled={v.person.checkinOn == null} onClick={() => setEdit(blank())}>{list.length ? "New version" : "Make a meal plan"}</button>
      {edit && <MealPlanEditor v={v} start={edit} isNew={!list.some((p) => p.id === edit.id)} taken={list.filter((p) => p.id !== edit.id).map((p) => p.name)} onClose={(msg) => { setEdit(null); if (msg) showToast(msg); }} />}
    </section>
  );
}

function MealPlanEditor({ v, start, isNew, taken, onClose }: { v: View; start: MealPlan; isNew: boolean; taken: string[]; onClose: (msg?: string) => void }) {
  const c = useCoach(), [p, setP] = useState(start), [adding, setAdding] = useState<string | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const slots: MealSlot[] = v.person.settings.meals?.length ? v.person.settings.meals : DEFAULT_MEALS, set = (id: string, patch: Partial<PlanMeal>) => setP((o) => ({ ...o, meals: o.meals.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  const move = (i: number, by: number) => setP((o) => { const l = [...o.meals], [m] = l.splice(i, 1); l.splice(i + by, 0, m); return { ...o, meals: l }; });
  const all = p.meals.flatMap((m) => m.items), t = sum(all), today = now(), plan = planOn(v.data.plans, today), target = /rest/i.test(p.name) ? targetsOf(plan, "rest") : /train/i.test(p.name) ? targetsOf(plan, "training") : /meet|compet/i.test(p.name) ? targetsOf(plan, "meet") : targetsOf(plan, dayTypeOn(today, plan, undefined, v.data.info(today)));
  const name = p.name.trim(), double = taken.some((x) => x.toLowerCase() === name.toLowerCase()), bad = all.some((i) => !(+i.amount > 0 && +i.amount <= 20000)) || p.meals.some((m) => m.items.length > 0 && !m.name.trim()), ok = !!name && !double && all.length > 0 && !bad;
  const leave = () => { if (JSON.stringify(p) === JSON.stringify(start) || confirm("Close without saving?")) onClose(); };
  const save = async () => {
    setBusy(true); setErr("");
    const problem = await c.saveMealPlan({ ...p, name, note: p.note.trim(), meals: p.meals.filter((m) => m.items.length).map((m) => ({ ...m, name: m.name.trim() })) });
    setBusy(false); if (problem) setErr(problem); else onClose(`${name} saved`);
  };
  return (
    <div className="cn-wide-modal"><Modal title={isNew ? "New meal plan" : "Edit meal plan"} sub={`${v.client.name} sees this under Plan and when logging food. Changing it never changes what is already in the diary.`} onClose={leave}>
      <div className="cn-form">
        <div className="cn-cols two"><div className="cn-num"><label htmlFor="mp-name">Name of this version</label><input id="mp-name" className="cc-db-search" list="mp-names" maxLength={60} value={p.name} aria-invalid={double} onChange={(e) => setP({ ...p, name: e.target.value })} /><datalist id="mp-names">{PLAN_NAMES.map((n) => <option key={n} value={n} />)}</datalist>{double && <small>There is already a version with this name.</small>}</div>
          <div className="cn-num"><label htmlFor="mp-note">Note <span>optional, the athlete reads this</span></label><input id="mp-note" className="cc-db-search" maxLength={2000} value={p.note} onChange={(e) => setP({ ...p, note: e.target.value })} /></div></div>
        {p.meals.map((m, i) => { const [ic, tone] = mealLook(m.slot); return <section key={m.id} className="cn-mealbox">
          <div className="cn-mealhead"><span className={`c-ic c-${tone}`}><Icon name={ic} /></span>
            <input className="cc-db-search" aria-label={`Name of meal ${i + 1}`} maxLength={60} placeholder="Pre-workout" value={m.name} onChange={(e) => set(m.id, { name: e.target.value })} />
            <select className="cc-sel" aria-label={`${m.name || "Meal"}: where it goes in the diary`} value={slots.some((s) => s.id === m.slot) ? m.slot : ""} onChange={(e) => set(m.id, { slot: e.target.value })}>{slots.map((s) => <option key={s.id} value={s.id}>In the diary: {s.name}</option>)}<option value="">In the diary: on its own</option></select>
            <Menu button={<Icon name="more" className="sm" />} title={`More for ${m.name || "this meal"}`}>{(close) => <><MenuItem icon="up2" disabled={!i} onClick={() => { close(); move(i, -1); }}>Move up</MenuItem><MenuItem icon="down" disabled={i === p.meals.length - 1} onClick={() => { close(); move(i, 1); }}>Move down</MenuItem><MenuItem icon="bin" danger onClick={() => { close(); setP({ ...p, meals: p.meals.filter((x) => x.id !== m.id) }); }}>Remove meal</MenuItem></>}</Menu></div>
          {m.items.map((it, k) => <div key={k} className="cn-item-row n-num"><span><b>{it.name}</b><span className="cc-cell-s">{[it.brand, it.serving_size && it.serving_label ? `1 ${it.serving_label} = ${+it.serving_size} ${it.unit}` : ""].filter(Boolean).join(", ")}</span></span><NumIn label="" unit={it.unit} value={Number.isFinite(+it.amount) ? +it.amount : null} bad={!(+it.amount > 0)} aria={`Amount of ${it.name}`} onValue={(n) => set(m.id, { items: m.items.map((x, j) => (j === k ? { ...x, amount: n ?? NaN } : x)) })} /><span className="kc">{+it.amount > 0 ? kcalText(itemNutrients(it).kcal) : "—"} kcal</span><button className="cc-more" aria-label={`Remove ${it.name}`} onClick={() => set(m.id, { items: m.items.filter((_, j) => j !== k) })}><Icon name="x" className="sm" /></button></div>)}
          {adding === m.id ? <Finder onPick={(it) => set(m.id, { items: [...m.items, it] })} onClose={() => setAdding(null)} /> : <div className="cn-between"><button className="cn-link" onClick={() => setAdding(m.id)}>+ Add food</button>{m.items.length > 0 && <Sum items={m.items.filter((x) => +x.amount > 0)} />}</div>}
          {(m.items.length > 0 || m.note) && <input className="cc-db-search cn-mealnote" aria-label={`Note with ${m.name}`} maxLength={500} placeholder="Note with this meal, optional" value={m.note ?? ""} onChange={(e) => set(m.id, { note: e.target.value })} />}
        </section>; })}
        <button className="cc-xbtn" style={{ justifySelf: "start" }} disabled={p.meals.length >= 12} onClick={() => setP({ ...p, meals: [...p.meals, { id: uid(), name: "", slot: "", items: [] }] })}>+ Another meal</button>
        <div className="cn-info n-num"><b>{kcalText(all.every((x) => +x.amount > 0) ? t.kcal : 0)} kcal</b>, {Math.round(t.protein || 0)} g protein, {Math.round(t.carbs || 0)} g carbs, {Math.round(t.fat || 0)} g fat{target && <><br />Target: {kcalText(target.kcal)} kcal, {Math.round(target.protein)} g protein, {Math.round(target.carbs)} g carbs, {Math.round(target.fat)} g fat</>}</div>
        {err && <p className="cn-warn bad" role="alert">{err}</p>}
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={leave}>Cancel</button><button className="cc-mini cc-mini-solid" disabled={!ok || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save meal plan"}</button></div>
    </Modal></div>
  );
}
/** Search our own products; what is picked comes in with its usual serving. */
function Finder({ onPick, onClose }: { onPick: (it: Item) => void; onClose: () => void }) {
  const c = useCoach(), [q, setQ] = useState(""), list = useMemo(() => c.foods.list(), [c.foods.snapshot()]), hits = q.trim() ? searchFoods(list, q, new Map(), 8) : [];
  return <div className="cn-finder"><div className="cn-between" style={{ flexWrap: "nowrap" }}><input className="cc-db-search" autoFocus aria-label="Search a product" placeholder="Search a product or brand" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } if (e.key === "Enter" && hits[0]) { e.preventDefault(); onPick(foodItem(hits[0], quickAmounts(foodItem(hits[0]))[0][1])); setQ(""); } }} /><button className="cc-xbtn" onClick={onClose}>Done</button></div>
    {hits.map((f) => <button key={f.id} className="cn-hit n-num" onClick={() => { onPick(foodItem(f, quickAmounts(foodItem(f))[0][1])); setQ(""); }}><span><b>{f.name}</b><span className="cc-cell-s">{f.brand || "No brand"}</span></span><span className="cc-cell-s">{kcalText(+f.kcal)} kcal per 100 {f.unit}</span></button>)}
    {q.trim() && !hits.length && <p className="cn-say">Nothing found. New products go in through Food database.</p>}</div>;
}
