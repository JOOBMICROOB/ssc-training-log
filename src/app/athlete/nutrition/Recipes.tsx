import { T, known } from "../../../lib/i18n";
import { useEffect, useState } from "react";
import { amountText, itemNutrients, kcalText, recipeItem, sum, uid } from "../../../lib/nutrition/calc";
import { freshItem } from "../../../lib/nutrition/mealPlans";
import { RECIPE_KINDS, type Item, type LibraryRecipe, type Recipe } from "../../../lib/nutrition/types";
import { AddFood } from "./AddFood";
import { AmountSheet, Facts } from "./FoodSheets";
import { photoToDataUrl } from "./photo";
import { dayName, useNutri } from "./state";
import { Empty, I, Num, Seg, Sheet, SheetHead, Tile } from "./ui";

/** A library recipe behaves like one of your own, except that it can't be changed. */
export const asRecipe = (l: LibraryRecipe): Recipe => ({ id: l.id, user_id: "", kind: "recipe", name: l.name, servings: +l.servings, items: l.items, steps: l.steps, image: l.image, deleted: false, client_at: 0 });

/** Recipes from the coaches to browse, and your own. Saved meals and foods of your own are where they are used: in Log Food. */
export function Recipes({ date, onBack }: { date: string; onBack: () => void }) {
  const [tab, setTab] = useState<"library" | "mine">("library");
  return <>
    <div className="nu-back"><button className="n-round" aria-label={T("Back to the diary")} onClick={onBack}><I n="back" /></button><h1>{T("Recipes")}</h1></div>
    <Seg label={T("Show")} value={tab} options={[["library", T("Library")], ["mine", T("Mine")]]} onPick={setTab} style={{ margin: "16px 0 10px" }} />
    {tab === "library" ? <Library date={date} /> : <Mine date={date} />}
  </>;
}
function Library({ date }: { date: string }) {
  const n = useNutri(), [q, setQ] = useState(""), [kind, setKind] = useState(""), [open, setOpen] = useState<LibraryRecipe | null>(null);
  const all = n.library.list().sort((a, b) => a.name.localeCompare(b.name)), kinds = RECIPE_KINDS.filter((k) => all.some((r) => r.category === k)), words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter((r) => (!kind || r.category === kind) && words.every((w) => `${r.name} ${r.category} ${r.items.map((i) => i.name).join(" ")}`.toLowerCase().includes(w)));
  if (!all.length) return <Empty ic="book" tone="gold" title={T("No recipes yet")}><p>{n.library.loaded && n.store.state !== "offline" ? T("Your coaches put their recipes here. Your own are under Mine.") : T("The recipes haven't loaded yet: check your connection.")}</p></Empty>;
  return <>
    <input className="n-field" type="search" enterKeyHint="search" autoComplete="off" placeholder={T("Search a recipe or ingredient")} aria-label={T("Search a recipe or ingredient")} value={q} onChange={(e) => setQ(e.target.value)} />
    {kinds.length > 1 && <div className="nu-chips nu-scrollx" role="group" aria-label={T("Kind of recipe")}>{["", ...kinds].map((k) => <button key={k} type="button" className={k === kind ? "on" : ""} aria-pressed={k === kind} onClick={() => setKind(k)}>{k ? known(k) : T("All")}</button>)}</div>}
    {list.map((r) => { const t = recipeItem(asRecipe(r)).nutrients; return <button key={r.id} className="n-row" onClick={() => setOpen(r)}><Tile n="book" tone="gold" /><span className="t"><b>{r.name}</b><span className="n-s n-num">{[`${kcalText(t.kcal)} kcal`, T`${Math.round(t.protein)} g protein`, r.minutes ? `${r.minutes} min` : ""].filter(Boolean).join(" · ")}</span></span><I n="go" cls="go" /></button>; })}
    {!list.length && <p className="n-lead" style={{ padding: "18px 0" }}>{T`Nothing found. Try another word${kind ? ` ${T("or another kind")}` : ""}.`}</p>}
    {open && <RecipeSheet r={{ ...asRecipe(open), items: open.items.map((i) => freshItem(i, (id) => n.foods.get(id))) }} library={open} date={date} onClose={() => setOpen(null)} />}
  </>;
}

export const newRecipe = (user_id: string, kind: "recipe" | "meal"): Recipe => ({ id: uid(), user_id, kind, name: "", servings: kind === "recipe" ? 4 : 1, items: [], steps: "", image: null, deleted: false, client_at: 0 });
function Mine({ date }: { date: string }) {
  const n = useNutri(), [open, setOpen] = useState<Recipe | null>(null), [edit, setEdit] = useState<Recipe | null>(null);
  const recipes = n.store.all("nutri_recipes").filter((r) => !r.deleted && r.kind === "recipe").sort((a, b) => a.name.localeCompare(b.name));
  return <>
    {recipes.map((r) => { const t = recipeItem(r).nutrients; return <button key={r.id} className="n-row" onClick={() => setOpen(r)}>{r.image ? <span className="n-thumb" style={{ width: 48, height: 48 }}><img src={r.image} alt="" /></span> : <Tile n="book" tone="gold" />}<span className="t"><b>{r.name}</b><span className="n-s n-num">{T`${kcalText(t.kcal)} kcal · ${Math.round(t.protein)} g protein per serving`}</span></span><I n="go" cls="go" /></button>; })}
    {!recipes.length && <Empty ic="book" tone="gold" title={T("No recipes of your own yet")}><p>{T("Cook for more days? Make it a recipe once and add a serving with one tap.")}</p></Empty>}
    <button className={recipes.length ? "n-btn q" : "n-btn"} style={{ marginTop: 18 }} onClick={() => setEdit(newRecipe(n.userId, "recipe"))}>{T("New recipe")}</button>
    {open && <RecipeSheet r={open} date={date} onEdit={() => setEdit(n.store.get("nutri_recipes", open.id) ?? open)} onClose={() => setOpen(null)} />}
    {edit && <RecipeEditor start={edit} onClose={() => setEdit(null)} />}
  </>;
}
const SLOT: Record<string, string> = { Breakfast: "breakfast", Lunch: "lunch", Snack: "snack_pm", "Pre-workout": "snack_pre", "Post-workout": "snack_pm" };
export function RecipeSheet({ r, library, date, meal: first, onEdit, onClose }: { r: Recipe; library?: LibraryRecipe; date: string; meal?: string; onEdit?: () => void; onClose: () => void }) {
  const n = useNutri(), [servings, setServings] = useState<number | null>(1), [meal, setMeal] = useState(first ?? SLOT[library?.category ?? ""] ?? "dinner"), [photo, setPhoto] = useState(r.image), isMeal = r.kind === "meal", one = isMeal ? sum(r.items) : recipeItem(r, servings ?? 0).nutrients, k = servings ?? 0;
  const shown = { kcal: one.kcal * k, protein: one.protein * k, carbs: one.carbs * k, fat: one.fat * k }, scaled = (it: Item): Item => ({ ...it, amount: (+it.amount * k) / (isMeal ? 1 : +r.servings) });
  useEffect(() => { if (library) void n.library.image(library.id).then(setPhoto); }, [library?.id]);
  const add = () => n.add(isMeal ? r.items.map(scaled) : [recipeItem(r, k)], date, meal);
  return (
    <Sheet label={r.name} onClose={onClose}>{(close) => <>
      <SheetHead title={r.name} sub={isMeal ? T("Saved meal") : [library && known(library.category), +r.servings === 1 ? T("for 1 serving") : T`for ${+r.servings} servings`, library?.minutes ? T`${library.minutes} minutes` : ""].filter(Boolean).join(", ").replace(/^for/, "Recipe for").replace(/^voor/, "Recept voor")} onClose={() => close()} />
      {photo && <img src={photo} alt="" style={{ width: "100%", height: 170, objectFit: "cover", borderRadius: 20, marginTop: 8 }} />}
      <div className="n-between" style={{ marginTop: 14 }}><span className="n-2">{isMeal ? T("How many times") : T("Servings")}</span><div className="n-qty n-num"><button aria-label={T("Less")} onClick={() => setServings(Math.max(0.5, k - 0.5))}>−</button><b style={{ minWidth: 36 }}>{String(k).replace(".", ",")}</b><button aria-label={T("More")} onClick={() => setServings(k + 0.5)}>+</button></div></div>
      <Facts n={shown} />
      {r.items.map((it, i) => <div key={i} className="n-between n-num" style={{ minHeight: 38, borderTop: i ? "1px solid var(--n-line)" : 0 }}><span>{it.name}</span><span className="n-2" style={{ textAlign: "right" }}>{amountText({ ...scaled(it), serving_label: "" })}</span></div>)}
      {r.steps && <><h3 className="n-sub" style={{ marginTop: 16 }}>{T("How to make it")}</h3><p className="nu-steps">{r.steps}</p></>}
      <span className="n-label">{T`Add to ${dayName(date, n.today).toLowerCase()}`}</span>
      <div className="nu-chips" style={{ marginTop: 0 }}>{n.meals.map((m) => <button key={m.id} className={m.id === meal ? "on" : ""} aria-pressed={m.id === meal} onClick={() => setMeal(m.id)}>{m.name}</button>)}</div>
      <button className="n-btn" style={{ marginTop: 18 }} disabled={!k || !r.items.length} onClick={() => close(add)}>{T("Add to diary")}</button>
      {library ? <button className="n-quiet" onClick={() => close(() => { n.store.put("nutri_recipes", { ...r, id: uid(), user_id: n.userId, image: photo }); n.say(T`${r.name} saved under Mine`); })}>{T("Save to my own recipes, to change it")}</button>
        : <div className="n-between" style={{ marginTop: 8 }}><button className="n-link" onClick={() => close(onEdit)}>{T("Edit")}</button><button className="n-link" onClick={() => close(() => { n.store.put("nutri_recipes", { ...r, id: uid(), name: T`${r.name} (copy)`.slice(0, 120) }); n.say(T("Copied")); })}>{T("Duplicate")}</button><button className="n-link n-bad" onClick={() => close(() => { n.store.put("nutri_recipes", { ...r, deleted: true }); n.say(T`${r.name} removed`, () => n.store.put("nutri_recipes", { ...r, deleted: false })); })}>{T("Remove")}</button></div>}
    </>}</Sheet>
  );
}
export function RecipeEditor({ start, onClose }: { start: Recipe; onClose: () => void }) {
  const n = useNutri(), [r, setR] = useState<Recipe>(start), [adding, setAdding] = useState(false), [edit, setEdit] = useState<number | null>(null), isMeal = r.kind === "meal", isNew = !n.store.get("nutri_recipes", r.id);
  const set = (p: Partial<Recipe>) => setR((x) => ({ ...x, ...p })), ok = !!r.name.trim() && r.items.length > 0 && +r.servings > 0 && +r.servings <= 100, per = sum(r.items), k = isMeal ? 1 : +r.servings || 1;
  const save = () => { n.store.put("nutri_recipes", { ...r, name: r.name.trim() }); n.say(T`${r.name.trim()} saved`); };
  return (
    <Sheet full label={isMeal ? T("Saved meal") : T("Recipe")} onClose={onClose}>{(close) => { const leave = () => { if (JSON.stringify(r) === JSON.stringify(start) || confirm(T("Close without saving?"))) close(); }; return <>
      <div className="nu-top"><h2>{isNew ? (isMeal ? T("New saved meal") : T("New recipe")) : r.name || T("Edit")}</h2><button className="n-round" aria-label={T("Close")} onClick={leave}><I n="x" /></button></div>
      <div className="n-view">
        <label className="n-label" htmlFor="rc-name" style={{ marginTop: 4 }}>{T("Name")}</label><input id="rc-name" className="n-field" value={r.name} maxLength={120} autoComplete="off" placeholder={isMeal ? T("My usual breakfast") : T("Chicken rice bowl")} onChange={(e) => set({ name: e.target.value })} />
        {!isMeal && <Num label={T("Makes how many servings")} value={Number.isFinite(+r.servings) ? +r.servings : null} onValue={(v) => set({ servings: v ?? NaN })} />}
        <div className="n-head" style={{ marginTop: 24, marginBottom: 0 }}><h2>{isMeal ? T("Foods") : T("Ingredients")}</h2><button className="n-round sm" aria-label={T("Add an ingredient")} onClick={() => setAdding(true)}><I n="plus" /></button></div>
        {r.items.map((it, i) => <button key={i} className="n-row sm" onClick={() => setEdit(i)}><span className="t"><b>{it.name}</b><span className="n-s n-num">{amountText(it)}</span></span><span className="v n-num">{kcalText(itemNutrients(it).kcal)}</span></button>)}
        {!r.items.length && <button className="nu-copy" onClick={() => setAdding(true)}><I n="plus" />{T("Add the first one")}</button>}
        {r.items.length > 0 && <><p className="n-s" style={{ marginTop: 16 }}>{isMeal ? T("In total") : T("Per serving")}</p><Facts n={{ kcal: per.kcal / k, protein: per.protein / k, carbs: per.carbs / k, fat: per.fat / k }} /></>}
        {!isMeal && <><label className="n-label" htmlFor="rc-steps">{T("How to make it")}</label><textarea id="rc-steps" className="n-field" style={{ height: 130 }} value={r.steps} maxLength={8000} onChange={(e) => set({ steps: e.target.value })} />
          <label className="n-row" style={{ cursor: "pointer" }}>{r.image ? <span className="n-thumb"><img src={r.image} alt="" /></span> : <I n="plus" />}<span className="t">{r.image ? T("Another photo") : T("Add a photo")}</span><input hidden type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; const u = await photoToDataUrl(f); if (u) set({ image: u }); else n.say(T("That photo couldn't be used")); }} /></label>{r.image && <button className="n-link" onClick={() => set({ image: null })}>{T("Remove the photo")}</button>}</>}
      </div>
      <div className="nu-dock"><button className="n-btn" disabled={!ok} onClick={() => close(save)}>{T("Save")}</button></div>
      {adding && <AddFood onPick={(it) => setR((x) => ({ ...x, items: [...x.items, it] }))} onClose={() => setAdding(false)} />}
      {edit != null && r.items[edit] && <AmountSheet item={r.items[edit]} cta={T("Save")} onSave={(it) => set({ items: r.items.map((x, i) => (i === edit ? it : x)) })} onDelete={() => set({ items: r.items.filter((_, i) => i !== edit) })} onClose={() => setEdit(null)} />}
    </>; }}</Sheet>
  );
}
