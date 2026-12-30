import { useMemo, useState } from "react";
import { amountText, dayTypeOn, kcalText, planOn, sum, targetsOf, uid } from "../../../lib/nutrition/calc";
import { freshPlan, MAX_OPTIONS, optionsOf, PLAN_NAMES, slotOf } from "../../../lib/nutrition/mealPlans";
import { DEFAULT_MEALS, type MealPlan, type PlanMeal, type PlanOption } from "../../../lib/nutrition/types";
import { mealLook } from "../../athlete/nutrition/ui";
import { showToast } from "../../athlete/toast";
import { Icon } from "../Icon";
import { Menu, MenuItem } from "../Menu";
import { Modal } from "../ProgramModals";
import { badAmount, ItemsEditor, Sum } from "./ItemsEditor";
import { From, today as now, useCoach, Waiting, type View } from "./shared";

/** The template: versions of what to eat, with options per meal. The athlete picks what suits and logs it with one tap. */
export function MealPlansPanel({ v }: { v: View }) {
  const c = useCoach(), fv = c.foods.snapshot(), [edit, setEdit] = useState<MealPlan | null>(null), [open, setOpen] = useState("");
  const list = useMemo(() => v.person.mealPlans.map((p) => freshPlan(p, (id) => c.foods.get(id))), [v.person.mealPlans, fv]);
  const chosen = list.find((p) => p.id === v.person.settings.mealPlan) ?? list[0], next = list.reduce((m, p) => Math.max(m, p.sort + 1), 0);
  const blank = (): MealPlan => ({ id: uid(), user_id: v.userId, name: PLAN_NAMES.find((n) => !list.some((p) => p.name === n)) ?? "", note: "", sort: next, meals: DEFAULT_MEALS.map((m) => ({ id: uid(), name: m.name, slot: m.id, items: [] })), deleted: false, client_at: 0 });
  // A copy gets its own ids: two versions never share a meal.
  const copy = (p: MealPlan): MealPlan => ({ ...structuredClone(p), id: uid(), name: PLAN_NAMES.find((n) => !list.some((x) => x.name === n)) ?? `${p.name} (copy)`.slice(0, 60), sort: next, meals: p.meals.map((m) => ({ ...m, id: uid(), ...(m.options ? { options: m.options.map((o) => ({ ...o, id: uid() })) } : {}) })), client_at: 0 });
  const remove = async (p: MealPlan) => { if (confirm(`Remove ${p.name}? What the athlete already logged stays in the diary.`)) showToast((await c.saveMealPlan({ ...p, deleted: true })) ?? `${p.name} removed, not published yet`); };
  return (
    <section className="cc-panel">
      <div className="cn-h"><h2>Template</h2><From who="coach" /></div>
      {!list.length && <p className="cn-say">{v.person.checkinOn == null ? "Loading…" : v.by ? "No template yet." : "No template yet. Make one version, or more for different days, with one or more options per meal. The athlete finds it under Mealplan and chooses."}</p>}
      {list.map((p) => <div key={p.id} className="cn-plan"><div className="cn-between" style={{ flexWrap: "nowrap" }}><button className="cn-name" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? "" : p.id)}><b>{p.name}</b><Sum items={p.meals.flatMap((m) => m.items)} /></button>{!v.by && <Menu button={<Icon name="more" className="sm" />} title={`More for ${p.name}`}>{(close) => <><MenuItem icon="edit" onClick={() => { close(); setEdit(p); }}>Edit</MenuItem><MenuItem icon="copy" hint="As a new version" onClick={() => { close(); setEdit(copy(p)); }}>Duplicate</MenuItem><MenuItem icon="bin" danger onClick={() => { close(); void remove(p); }}>Remove</MenuItem></>}</Menu>}</div>
        <Waiting v={v} item={`meal:${p.id}`} />{list.length > 1 && chosen?.id === p.id && <span className="cn-tag cn-chosen">Followed now</span>}
        {open === p.id && <div className="cn-meals">{p.note && <p className="cn-say">{p.note}</p>}{p.meals.map((m) => optionsOf(m).map((o, i, l) => <div key={o.id}><b>{m.name}{l.length > 1 ? `, option ${i + 1}` : ""}</b><Sum items={o.items} /><p className="cn-say">{o.items.map((x) => `${x.name}, ${amountText(x)}`).join("\n")}</p></div>))}</div>}</div>)}
      {!v.by && <button className="cc-mini cc-mini-solid cn-full" disabled={v.person.checkinOn == null} onClick={() => setEdit(blank())}>{list.length ? "New version" : "Make a template"}</button>}
      {edit && <MealPlanEditor v={v} start={edit} isNew={!list.some((p) => p.id === edit.id)} taken={list.filter((p) => p.id !== edit.id).map((p) => p.name)} onClose={(msg) => { setEdit(null); if (msg) showToast(msg); }} />}
    </section>
  );
}

function MealPlanEditor({ v, start, isNew, taken, onClose }: { v: View; start: MealPlan; isNew: boolean; taken: string[]; onClose: (msg?: string) => void }) {
  const c = useCoach(), [p, setP] = useState(start), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const set = (id: string, patch: Partial<PlanMeal>) => setP((o) => ({ ...o, meals: o.meals.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  const move = (i: number, by: number) => setP((o) => { const l = [...o.meals], [m] = l.splice(i, 1); l.splice(i + by, 0, m); return { ...o, meals: l }; });
  const all = p.meals.flatMap((m) => [m.items, ...(m.options ?? []).map((o) => o.items)]).flat(), first = p.meals.flatMap((m) => optionsOf(m)[0]?.items ?? []), many = p.meals.some((m) => optionsOf(m).length > 1), t = sum(first.filter((x) => +x.amount > 0)), today = now(), plan = planOn(v.data.plans, today), target = /rest/i.test(p.name) ? targetsOf(plan, "rest") : /train/i.test(p.name) ? targetsOf(plan, "training") : /meet|compet/i.test(p.name) ? targetsOf(plan, "meet") : targetsOf(plan, dayTypeOn(today, plan, undefined, v.data.info(today)));
  const name = p.name.trim(), double = taken.some((x) => x.toLowerCase() === name.toLowerCase()), bad = all.some(badAmount) || p.meals.some((m) => optionsOf(m).length > 0 && !m.name.trim()), ok = !!name && !double && all.length > 0 && !bad;
  const leave = () => { if (JSON.stringify(p) === JSON.stringify(start) || confirm("Close without saving?")) onClose(); };
  const save = async () => {
    setBusy(true); setErr("");
    const problem = await c.saveMealPlan({ ...p, name, note: p.note.trim(), meals: p.meals.map(tidy).filter((m) => m.items.length) });
    setBusy(false); if (problem) setErr(problem); else onClose(`${name} saved`);
  };
  return (
    <div className="cn-wide-modal"><Modal title={isNew ? "New template" : "Edit template"} sub={`${v.client.name} sees this under Mealplan. Changing it never changes what is already in the diary.`} onClose={leave}>
      <div className="cn-form">
        <div className="cn-cols two"><div className="cn-num"><label htmlFor="mp-name">Name of this version</label><input id="mp-name" className="cc-db-search" list="mp-names" maxLength={60} value={p.name} aria-invalid={double} onChange={(e) => setP({ ...p, name: e.target.value })} /><datalist id="mp-names">{PLAN_NAMES.map((n) => <option key={n} value={n} />)}</datalist>{double && <small>There is already a version with this name.</small>}</div>
          <div className="cn-num"><label htmlFor="mp-note">Note <span>optional, the athlete reads this</span></label><input id="mp-note" className="cc-db-search" maxLength={2000} value={p.note} onChange={(e) => setP({ ...p, note: e.target.value })} /></div></div>
        {p.meals.map((m, i) => { const slot = slotOf(m), [ic, tone] = mealLook(slot); return <section key={m.id} className="cn-mealbox">
          <div className="cn-mealhead"><span className={`c-ic c-${tone}`}><Icon name={ic} /></span>
            <input className="cc-db-search" aria-label={`Name of meal ${i + 1}`} maxLength={60} placeholder="Pre-workout" value={m.name} onChange={(e) => set(m.id, { name: e.target.value })} />
            <select className="cc-sel" aria-label={`${m.name || "Meal"}: where it goes in the diary`} value={DEFAULT_MEALS.some((s) => s.id === slot) ? slot : ""} onChange={(e) => set(m.id, { slot: e.target.value })}>{DEFAULT_MEALS.map((s) => <option key={s.id} value={s.id}>In the diary: {s.name}</option>)}<option value="">In the diary: on its own</option></select>
            <Menu button={<Icon name="more" className="sm" />} title={`More for ${m.name || "this meal"}`}>{(close) => <><MenuItem icon="up2" disabled={!i} onClick={() => { close(); move(i, -1); }}>Move up</MenuItem><MenuItem icon="down" disabled={i === p.meals.length - 1} onClick={() => { close(); move(i, 1); }}>Move down</MenuItem><MenuItem icon="bin" danger onClick={() => { close(); setP({ ...p, meals: p.meals.filter((x) => x.id !== m.id) }); }}>Remove meal</MenuItem></>}</Menu></div>
          <Options m={m} onMeal={(patch) => set(m.id, patch)} />
        </section>; })}
        <button className="cc-xbtn" style={{ justifySelf: "start" }} disabled={p.meals.length >= 12} onClick={() => setP({ ...p, meals: [...p.meals, { id: uid(), name: "", slot: "", items: [] }] })}>+ Another meal</button>
        <div className="cn-info n-num"><b>{kcalText(t.kcal)} kcal</b>, {Math.round(t.protein)} g protein, {Math.round(t.carbs)} g carbs, {Math.round(t.fat)} g fat{many ? ", with option 1 of each meal" : ""}{target && <><br />Target: {kcalText(target.kcal)} kcal, {Math.round(target.protein)} g protein, {Math.round(target.carbs)} g carbs, {Math.round(target.fat)} g fat</>}</div>
        {err && <p className="cn-warn bad" role="alert">{err}</p>}
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={leave}>Cancel</button><button className="cc-mini cc-mini-solid" disabled={!ok || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save template"}</button></div>
    </Modal></div>
  );
}
/** What is saved: no empty options, and the first one that has something is option 1. */
const tidy = (m: PlanMeal): PlanMeal => { const [one, ...more] = optionsOf(m); return { id: m.id, name: m.name.trim(), slot: slotOf(m) === m.id ? "" : slotOf(m), items: one?.items ?? [], ...(one?.note?.trim() ? { note: one.note.trim() } : {}), ...(more.length ? { options: more.map((o) => ({ id: o.id, items: o.items, ...(o.note?.trim() ? { note: o.note.trim() } : {}) })) } : {}) }; };

/** Option 1, 2, 3… of one meal: each with its own foods and note. */
function Options({ m, onMeal }: { m: PlanMeal; onMeal: (patch: Partial<PlanMeal>) => void }) {
  const list: PlanOption[] = [{ id: m.id, items: m.items, note: m.note }, ...(m.options ?? [])], [pick, setPick] = useState(0), at = Math.min(pick, list.length - 1), o = list[at];
  const write = (l: PlanOption[]) => onMeal({ items: l[0].items, note: l[0].note, options: l.slice(1) }), edit = (patch: Partial<PlanOption>) => write(list.map((x, i) => (i === at ? { ...x, ...patch } : x)));
  const add = (items: PlanOption["items"]) => { write([...list, { id: uid(), items }]); setPick(list.length); };
  return <>
    <div className="cn-between"><div className="cn-opts" role="group" aria-label={`Options for ${m.name || "this meal"}`}>
      {list.length > 1 && list.map((x, i) => <button key={x.id} className="cc-chip" aria-current={i === at} onClick={() => setPick(i)}>Option {i + 1}</button>)}
      {list.length < MAX_OPTIONS && m.items.length > 0 && <button className="cn-link" onClick={() => add([])}>+ Another option</button>}</div>
      {list.length > 1 && <div className="cn-opts">{o.items.length > 0 && list.length < MAX_OPTIONS && <button className="cn-link" onClick={() => add(structuredClone(o.items))}>Copy to a new option</button>}<button className="cn-link" onClick={() => { write(list.filter((_, i) => i !== at)); setPick(Math.max(0, at - 1)); }}>Remove option {at + 1}</button></div>}</div>
    <ItemsEditor key={o.id} items={o.items} onItems={(items) => edit({ items })} />
    {(o.items.length > 0 || o.note) && <input className="cc-db-search cn-mealnote" aria-label={`Note with ${m.name}, option ${at + 1}`} maxLength={500} placeholder="Note with this meal, optional" value={o.note ?? ""} onChange={(e) => edit({ note: e.target.value })} />}
  </>;
}
