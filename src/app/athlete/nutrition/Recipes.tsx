import { useEffect, useState } from "react";
import { amountText, itemNutrients, kcalText, recipeItem, sum, uid } from "../../../lib/nutrition/calc";
import { freshItem } from "../../../lib/nutrition/mealPlans";
import { RECIPE_KINDS, type Food, type Item, type LibraryRecipe, type Recipe } from "../../../lib/nutrition/types";
import { AddFood } from "./AddFood";
import { AmountSheet, Facts, FoodForm } from "./FoodSheets";
import { photoToDataUrl } from "./photo";
import { dayName, useNutri } from "./state";
import { Empty, I, Num, Seg, Sheet, SheetHead, Tile } from "./ui";

/** A library recipe behaves like one of your own, except that it can't be changed. */
export const asRecipe = (l: LibraryRecipe): Recipe => ({ id: l.id, user_id: "", kind: "recipe", name: l.name, servings: +l.servings, items: l.items, steps: l.steps, image: l.image, deleted: false, client_at: 0 });

/** Recipes from the coaches to browse, and recipes, saved meals and foods of your own. */
export function Recipes({ date }: { date: string }) {
  const [tab, setTab] = useState<"library" | Kind>("library");
  return <>
    <h1>Recipes</h1>
    <Seg label="Show" value={tab} options={[["library", "Library"], ["recipe", "Mine"], ["meal", "Meals"], ["food", "Foods"]]} onPick={setTab} style={{ margin: "16px 0 10px" }} />
    {tab === "library" ? <Library date={date} /> : <Mine key={tab} tab={tab} date={date} />}
  </>;
}
function Library({ date }: { date: string }) {
  const n = useNutri(), [q, setQ] = useState(""), [kind, setKind] = useState(""), [open, setOpen] = useState<LibraryRecipe | null>(null);
  const all = n.library.list().sort((a, b) => a.name.localeCompare(b.name)), kinds = RECIPE_KINDS.filter((k) => all.some((r) => r.category === k)), words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter((r) => (!kind || r.category === kind) && words.every((w) => `${r.name} ${r.category} ${r.items.map((i) => i.name).join(" ")}`.toLowerCase().includes(w)));
  if (!all.length) return <Empty ic="book" tone="gold" title="No recipes yet"><p>{n.library.loaded && n.store.state !== "offline" ? "Your coaches put their recipes here. Your own are under Mine." : "The recipes haven't loaded yet: check your connection."}</p></Empty>;
  return <>
    <input className="n-field" type="search" enterKeyHint="search" autoComplete="off" placeholder="Search a recipe or ingredient" aria-label="Search a recipe or ingredient" value={q} onChange={(e) => setQ(e.target.value)} />
    {kinds.length > 1 && <div className="nu-chips nu-scrollx" role="group" aria-label="Kind of recipe">{["", ...kinds].map((k) => <button key={k} type="button" className={k === kind ? "on" : ""} aria-pressed={k === kind} onClick={() => setKind(k)}>{k || "All"}</button>)}</div>}
    {list.map((r) => { const t = recipeItem(asRecipe(r)).nutrients; return <button key={r.id} className="n-row" onClick={() => setOpen(r)}><Tile n="book" tone="gold" /><span className="t"><b>{r.name}</b><span className="n-s n-num">{[`${kcalText(t.kcal)} kcal`, `${Math.round(t.protein)} g protein`, r.minutes ? `${r.minutes} min` : ""].filter(Boolean).join(" · ")}</span></span><I n="go" cls="go" /></button>; })}
    {!list.length && <p className="n-lead" style={{ padding: "18px 0" }}>Nothing found. Try another word{kind ? " or another kind" : ""}.</p>}
    {open && <RecipeSheet r={{ ...asRecipe(open), items: open.items.map((i) => freshItem(i, (id) => n.foods.get(id))) }} library={open} date={date} onClose={() => setOpen(null)} />}
  </>;
}

type Kind = "recipe" | "meal" | "food";
function Mine({ tab, date }: { tab: Kind; date: string }) {
  const n = useNutri(), [open, setOpen] = useState<Recipe | null>(null), [edit, setEdit] = useState<Recipe | null>(null), [food, setFood] = useState<Food | "new" | null>(null);
  const recipes = n.store.all("nutri_recipes").filter((r) => !r.deleted && r.kind === tab).sort((a, b) => a.name.localeCompare(b.name)), mine = n.store.all("nutri_foods").filter((f) => !f.archived).sort((a, b) => a.name.localeCompare(b.name));
  const fresh = (kind: "recipe" | "meal"): Recipe => ({ id: uid(), user_id: n.userId, kind, name: "", servings: kind === "recipe" ? 4 : 1, items: [], steps: "", image: null, deleted: false, client_at: 0 });
  return <>
    {tab !== "food" && recipes.map((r) => { const t = r.kind === "recipe" ? recipeItem(r).nutrients : sum(r.items); return <button key={r.id} className="n-row" onClick={() => setOpen(r)}>{r.image && <span className="n-thumb" style={{ width: 48, height: 48 }}><img src={r.image} alt="" /></span>}{!r.image && <Tile n={r.kind === "recipe" ? "book" : "food"} tone={r.kind === "recipe" ? "gold" : "green"} />}<span className="t"><b>{r.name}</b><span className="n-s n-num">{kcalText(t.kcal)} kcal · {Math.round(t.protein)} g protein{r.kind === "recipe" ? " per serving" : ""}</span></span><I n="go" cls="go" /></button>; })}
    {tab === "food" && mine.map((f) => <button key={f.id} className="n-row" onClick={() => setFood(f)}><Tile n="apple" tone="coral" /><span className="t"><b>{f.name}</b><span className="n-s n-num">{[f.brand, `${kcalText(+f.kcal)} kcal per 100 ${f.unit}`].filter(Boolean).join(" · ")}</span></span><I n="go" cls="go" /></button>)}
    {(tab === "food" ? !mine.length : !recipes.length) && <Empty ic={tab === "recipe" ? "book" : tab === "meal" ? "food" : "apple"} tone={tab === "recipe" ? "gold" : tab === "meal" ? "green" : "coral"} title={tab === "recipe" ? "No recipes of your own yet" : tab === "meal" ? "No saved meals yet" : "No foods of your own yet"}><p>{tab === "recipe" ? "Cook for more days? Make it a recipe once and add a serving with one tap." : tab === "meal" ? "Things you always eat together, added with one tap. You can also save one straight from your diary." : "A product that isn't in the list yet: add it once from its label."}</p></Empty>}
    <button className={(tab === "food" ? mine : recipes).length ? "n-btn q" : "n-btn"} style={{ marginTop: 18 }} onClick={() => (tab === "food" ? setFood("new") : setEdit(fresh(tab)))}>{tab === "recipe" ? "New recipe" : tab === "meal" ? "New saved meal" : "New food"}</button>
    {open && <RecipeSheet r={open} date={date} onEdit={() => setEdit(n.store.get("nutri_recipes", open.id) ?? open)} onClose={() => setOpen(null)} />}
    {edit && <RecipeEditor start={edit} onClose={() => setEdit(null)} />}
    {food && <FoodForm start={food === "new" ? {} : food} onSaved={() => n.say("Food saved")} onClose={() => setFood(null)} />}
  </>;
}
const SLOT: Record<string, string> = { Breakfast: "breakfast", Lunch: "lunch", Snack: "snack_pm", "Pre-workout": "snack_pm", "Post-workout": "snack_pm" };
function RecipeSheet({ r, library, date, onEdit, onClose }: { r: Recipe; library?: LibraryRecipe; date: string; onEdit?: () => void; onClose: () => void }) {
  const n = useNutri(), [servings, setServings] = useState<number | null>(1), [meal, setMeal] = useState(SLOT[library?.category ?? ""] ?? "dinner"), [photo, setPhoto] = useState(r.image), isMeal = r.kind === "meal", one = isMeal ? sum(r.items) : recipeItem(r, servings ?? 0).nutrients, k = servings ?? 0;
  const shown = { kcal: one.kcal * k, protein: one.protein * k, carbs: one.carbs * k, fat: one.fat * k }, scaled = (it: Item): Item => ({ ...it, amount: (+it.amount * k) / (isMeal ? 1 : +r.servings) });
  useEffect(() => { if (library) void n.library.image(library.id).then(setPhoto); }, [library?.id]);
  const add = () => n.add(isMeal ? r.items.map(scaled) : [recipeItem(r, k)], date, meal);
  return (
    <Sheet label={r.name} onClose={onClose}>{(close) => <>
      <SheetHead title={r.name} sub={isMeal ? "Saved meal" : [library?.category, `for ${+r.servings} serving${+r.servings === 1 ? "" : "s"}`, library?.minutes ? `${library.minutes} minutes` : ""].filter(Boolean).join(", ").replace(/^for/, "Recipe for")} onClose={() => close()} />
      {photo && <img src={photo} alt="" style={{ width: "100%", height: 170, objectFit: "cover", borderRadius: 20, marginTop: 8 }} />}
      <div className="n-between" style={{ marginTop: 14 }}><span className="n-2">{isMeal ? "How many times" : "Servings"}</span><div className="n-qty n-num"><button aria-label="Less" onClick={() => setServings(Math.max(0.5, k - 0.5))}>−</button><b style={{ minWidth: 36 }}>{String(k).replace(".", ",")}</b><button aria-label="More" onClick={() => setServings(k + 0.5)}>+</button></div></div>
      <Facts n={shown} />
      {r.items.map((it, i) => <div key={i} className="n-between n-num" style={{ minHeight: 38, borderTop: i ? "1px solid var(--n-line)" : 0 }}><span>{it.name}</span><span className="n-2" style={{ textAlign: "right" }}>{amountText({ ...scaled(it), serving_label: "" })}</span></div>)}
      {r.steps && <><h3 className="n-sub" style={{ marginTop: 16 }}>How to make it</h3><p className="nu-steps">{r.steps}</p></>}
      <span className="n-label">Add to {dayName(date, n.today).toLowerCase()}</span>
      <div className="nu-chips" style={{ marginTop: 0 }}>{n.meals.map((m) => <button key={m.id} className={m.id === meal ? "on" : ""} aria-pressed={m.id === meal} onClick={() => setMeal(m.id)}>{m.name}</button>)}</div>
      <button className="n-btn" disabled={!k || !r.items.length} onClick={() => close(add)}>Add to diary</button>
      {library ? <button className="n-quiet" onClick={() => close(() => { n.store.put("nutri_recipes", { ...r, id: uid(), user_id: n.userId, image: photo }); n.say(`${r.name} saved under Mine`); })}>Save to my own recipes, to change it</button>
        : <div className="n-between" style={{ marginTop: 8 }}><button className="n-link" onClick={() => close(onEdit)}>Edit</button><button className="n-link" onClick={() => close(() => { n.store.put("nutri_recipes", { ...r, id: uid(), name: `${r.name} (copy)`.slice(0, 120) }); n.say("Copied"); })}>Duplicate</button><button className="n-link n-bad" onClick={() => close(() => { n.store.put("nutri_recipes", { ...r, deleted: true }); n.say(`${r.name} removed`, () => n.store.put("nutri_recipes", { ...r, deleted: false })); })}>Remove</button></div>}
    </>}</Sheet>
  );
}
function RecipeEditor({ start, onClose }: { start: Recipe; onClose: () => void }) {
  const n = useNutri(), [r, setR] = useState<Recipe>(start), [adding, setAdding] = useState(false), [edit, setEdit] = useState<number | null>(null), isMeal = r.kind === "meal", isNew = !n.store.get("nutri_recipes", r.id);
  const set = (p: Partial<Recipe>) => setR((x) => ({ ...x, ...p })), ok = !!r.name.trim() && r.items.length > 0 && +r.servings > 0 && +r.servings <= 100, per = sum(r.items), k = isMeal ? 1 : +r.servings || 1;
  const save = () => { n.store.put("nutri_recipes", { ...r, name: r.name.trim() }); n.say(`${r.name.trim()} saved`); };
  return (
    <Sheet full label={isMeal ? "Saved meal" : "Recipe"} onClose={onClose}>{(close) => { const leave = () => { if (JSON.stringify(r) === JSON.stringify(start) || confirm("Close without saving?")) close(); }; return <>
      <div className="nu-top"><h2>{isNew ? (isMeal ? "New saved meal" : "New recipe") : r.name || "Edit"}</h2><button className="n-round" aria-label="Close" onClick={leave}><I n="x" /></button></div>
      <div className="n-view">
        <label className="n-label" htmlFor="rc-name" style={{ marginTop: 4 }}>Name</label><input id="rc-name" className="n-field" value={r.name} maxLength={120} autoComplete="off" placeholder={isMeal ? "My usual breakfast" : "Chicken rice bowl"} onChange={(e) => set({ name: e.target.value })} />
        {!isMeal && <Num label="Makes how many servings" value={Number.isFinite(+r.servings) ? +r.servings : null} onValue={(v) => set({ servings: v ?? NaN })} />}
        <div className="n-head" style={{ marginTop: 24, marginBottom: 0 }}><h2>{isMeal ? "Foods" : "Ingredients"}</h2><button className="n-round sm" aria-label="Add an ingredient" onClick={() => setAdding(true)}><I n="plus" /></button></div>
        {r.items.map((it, i) => <button key={i} className="n-row sm" onClick={() => setEdit(i)}><span className="t"><b>{it.name}</b><span className="n-s n-num">{amountText(it)}</span></span><span className="v n-num">{kcalText(itemNutrients(it).kcal)}</span></button>)}
        {!r.items.length && <button className="nu-copy" onClick={() => setAdding(true)}><I n="plus" />Add the first one</button>}
        {r.items.length > 0 && <><p className="n-s" style={{ marginTop: 16 }}>{isMeal ? "In total" : "Per serving"}</p><Facts n={{ kcal: per.kcal / k, protein: per.protein / k, carbs: per.carbs / k, fat: per.fat / k }} /></>}
        {!isMeal && <><label className="n-label" htmlFor="rc-steps">How to make it <span className="n-s">optional</span></label><textarea id="rc-steps" className="n-field" style={{ height: 130 }} value={r.steps} maxLength={8000} onChange={(e) => set({ steps: e.target.value })} />
          <label className="n-row" style={{ cursor: "pointer" }}>{r.image ? <span className="n-thumb"><img src={r.image} alt="" /></span> : <I n="plus" />}<span className="t">{r.image ? "Another photo" : "Add a photo"}</span><input hidden type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; const u = await photoToDataUrl(f); if (u) set({ image: u }); else n.say("That photo couldn't be used"); }} /></label>{r.image && <button className="n-link" onClick={() => set({ image: null })}>Remove the photo</button>}</>}
      </div>
      <div className="nu-dock"><button className="n-btn" disabled={!ok} onClick={() => close(save)}>Save</button></div>
      {adding && <AddFood onPick={(it) => setR((x) => ({ ...x, items: [...x.items, it] }))} onClose={() => setAdding(false)} />}
      {edit != null && r.items[edit] && <AmountSheet item={r.items[edit]} cta="Save" onSave={(it) => set({ items: r.items.map((x, i) => (i === edit ? it : x)) })} onDelete={() => set({ items: r.items.filter((_, i) => i !== edit) })} onClose={() => setEdit(null)} />}
    </>; }}</Sheet>
  );
}
