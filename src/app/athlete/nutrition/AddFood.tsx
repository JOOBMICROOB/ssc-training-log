import { known, T } from "../../../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, foodItem, kcalText, recipeItem, sum } from "../../../lib/nutrition/calc";
import { canSearch } from "../../../lib/nutrition/catalog";
import { again } from "../../../lib/nutrition/measures";
import { matches } from "../../../lib/nutrition/foodWords";
import { searchFoods } from "../../../lib/nutrition/foods";
import { foodCounts, itemKey, itemOf, lastMeal, recentItems } from "../../../lib/nutrition/suggest";
import type { Food, Item, MealSlot, Recipe } from "../../../lib/nutrition/types";
import { AmountSheet, FoodForm, ItemRow } from "./FoodSheets";
import { asRecipe, newRecipe, RecipeEditor, RecipeSheet } from "./Recipes";
import { Scanner } from "./Scanner";
import { dayName, isSnack, shortDate, useNutri } from "./state";
import { useCatalog } from "./useCatalog";
import { AddWater } from "./Water";
import { I, mealLook, Num, Seg, Sheet, SheetHead, Tile } from "./ui";
import type { FoodDraft } from "../../../lib/nutrition/foods";

type Tab = "recent" | "fav" | "meals";
/**
 * Find something and log it. Which meal it is for is always chosen by the athlete: before, on top of the page, or asked when
 * the first food is added. For a recipe (`onPick`) the food is handed back instead.
 */
export function AddFood({ date, meal: slot, onPick, onClose }: { date?: string; meal?: MealSlot; onPick?: (it: Item) => void; onClose: () => void }) {
  const n = useNutri(), { store, foods, entries, today, settings } = n;
  const [q, setQ] = useState(""), [tab, setTab] = useState<Tab>("recent"), [open, setOpen] = useState<Item | null>(null), [mealId, setMeal] = useState(slot?.id ?? ""), [ask, setAsk] = useState<Item[] | null>(null), [saved, setSaved] = useState<Recipe | null>(null), [edit, setEdit] = useState<Recipe | null>(null);
  const [scan, setScan] = useState(false), [form, setForm] = useState<Partial<FoodDraft> | null>(null), [quick, setQuick] = useState(false), [added, setAdded] = useState<string[]>([]), [miss, setMiss] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const slots = [...n.meals.filter((m) => !isSnack(m.id)), ...n.meals.filter((m) => isSnack(m.id)), ...(slot && !n.meals.some((m) => m.id === slot.id) ? [slot] : [])]; // a moment of the plan keeps its own place
  const meal = slots.find((m) => m.id === mealId), before = useMemo(() => (date && mealId && !entries.some((e) => e.date === date && e.meal === mealId) ? lastMeal(entries, mealId, date) : null), [entries, date, mealId]);
  const look = mealLook(mealId);
  const counts = useMemo(() => foodCounts(entries, today), [entries]);
  const recent = useMemo(() => recentItems(entries, mealId, today), [entries, mealId]);
  const last = useMemo(() => new Map(recentItems(entries, mealId, today, 400).map((i) => [itemKey(i), i])), [entries, mealId]);
  const mine = store.all("nutri_foods").filter((f) => !f.archived && !foods.get(f.id)), all = useMemo(() => [...mine, ...foods.list()], [foods.snapshot(), store.snapshot()]);
  const own = store.all("nutri_recipes").filter((r) => !r.deleted).sort((a, b) => a.name.localeCompare(b.name));
  const library = n.library.list().map(asRecipe).sort((a, b) => a.name.localeCompare(b.name));
  const asItem = (f: Food) => again(foodItem(f), last.get(f.id), f); // the amount of last time, today's label
  const hits = q.trim() ? searchFoods(all, q, counts) : [], recipeHits = q.trim() ? [...own, ...library].filter((r) => matches(r.name, q)) : [];
  const big = useCatalog(foods.catalog, q), [, more] = useState(0), shown = big.hits.filter((f) => !hits.some((h) => h.id === f.id));
  useEffect(() => { void foods.catalog.fetch(settings.favorites ?? []).then((got) => got && more((x) => x + 1)); }, []);
  const favs = (settings.favorites ?? []).map((id) => foods.get(id) ?? store.get("nutri_foods", id)).filter((f): f is Food => !!f && !f.archived);

  /** Picked from the big list: from now on it is on this phone. */
  const hold = (i: Item) => { const f = i.food_id && !foods.get(i.food_id) && big.known(i.food_id); if (f) foods.catalog.keep(f); };
  const put = (items: Item[], to = mealId) => {
    items.forEach(hold);
    if (onPick) { items.forEach(onPick); n.say(items.length === 1 ? T`${items[0].name} added` : T`${items.length} items added`); setAdded((a) => [...a, ...items.map((i) => i.name)]); return; }
    if (!to) { setAsk(items); return; }
    const rows = n.add(items, date!, to); setAdded((a) => [...a, ...rows.map((r) => r.id)]);
  };
  const row = (i: Item) => <ItemRow key={itemKey(i)} item={i} food={i.food_id ? foods.get(i.food_id) ?? big.known(i.food_id) : undefined} onOpen={() => { hold(i); setOpen(i); }} onAdd={() => put([i])} />;
  const recipeRow = (r: Recipe) => {
    const it = recipeItem(r), whole = sum(r.items);
    return r.kind === "meal"
      ? <div key={r.id} className="n-row sm" style={{ gap: 8 }}><button className="t" style={{ textAlign: "left" }} onClick={() => setSaved(r)}><b>{r.name}</b><span className="n-s n-num">{T`${r.items.length} items · ${kcalText(whole.kcal)} kcal`}</span></button><button className="n-round sm" aria-label={T`Add ${r.name}`} onClick={() => put(r.items)}><I n="plus" /></button></div>
      : <ItemRow key={r.id} item={it} sub={T`Recipe · 1 serving · ${kcalText(it.nutrients.kcal)} kcal`} onOpen={() => setOpen(it)} onAdd={() => put([it])} />;
  };
  const [looking, setLooking] = useState<"" | "list" | "outside">(""), [offline, setOffline] = useState<"" | "offline" | "away">("");
  const code = async (ean: string) => {
    const f = foods.byBarcode(ean) ?? mine.find((x) => x.barcode === ean); setMiss("");
    if (f) { setOpen(asItem(f)); return; }
    setLooking("list"); const r = await foods.catalog.scan(ean, () => setLooking("outside")); setLooking("");
    if (r && typeof r !== "string") { foods.catalog.keep(r); setOpen(asItem(r)); } else { setOffline(r ?? ""); setMiss(ean); }
  };
  const half = miss && !offline ? foods.catalog.half.get(miss) : undefined;
  const addedNow = entries.filter((e) => added.includes(e.id)), kcal = sum(addedNow).kcal;
  return (
    <Sheet full label={T("Add food")} onClose={onClose}>{(close) => <>
      <div className="nu-top"><h2>{onPick ? T("Add an ingredient") : T`Log food${date && date !== today ? `, ${dayName(date, today).toLowerCase()}` : ""}`}</h2><button className="n-round" aria-label={T("Close")} onClick={() => close()}><I n="x" /></button></div>
      {!onPick && <label className={`nu-which c-${look[1]}`}><Tile n={look[0]} tone={look[1]} /><select className="n-field nu-sel" aria-label={T("Which meal is it for")} value={mealId} onChange={(e) => setMeal(e.target.value)}>{!mealId && <option value="">{T("Choose the meal")}</option>}{slots.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      <div className="nu-search">
        <input ref={input} className="n-field" type="search" enterKeyHint="search" autoComplete="off" placeholder={T("Search product or brand")} aria-label={T("Search product or brand")} value={q} onChange={(e) => { setQ(e.target.value); setMiss(""); }} />
        <button className="n-round" aria-label={T("Scan a barcode")} onClick={() => setScan(true)}><I n="scan" /></button>
      </div>
      <div className="n-view">
        {looking && <p className="nu-info nu-look" role="status"><i />{looking === "list" ? T("Looking in our list…") : T("Not in our list. Looking it up at Open Food Facts…")}</p>}
        {miss && <div className="n-note" style={{ marginBottom: 14 }}><b className="n-sub">{offline === "offline" ? T("No internet to look this up") : offline ? T("Not in our list, and Open Food Facts gives no answer") : half ? T`${half.name || half.brand || T("This product")}: not all values are known` : T`Barcode ${miss} isn't in our list or at Open Food Facts`}</b><p className="n-s" style={{ margin: "4px 0 12px" }}>{offline === "away" ? T("Try again in a moment, or fill it in from the label.") : offline ? T("What you logged before works without internet. This product is new on this phone: try again in a moment, or fill it in from the label.") : half ? T("Hold it next to the label and fill in what is missing. The next time you scan it, it is there.") : T("Add it once from the label and it is there the next time you scan it.")}</p>{offline && <button className="n-btn" style={{ marginBottom: 8 }} onClick={() => void code(miss)}>{T("Try Again")}</button>}<button className="n-btn q" onClick={() => setForm({ ...half, barcode: miss, source: "Scanned label" })}>{half ? T("Check and Save") : T("Add this product")}</button></div>}
        {q.trim() ? <>
          {date && date <= today && q.trim().length > 1 && /^wat|\bwater\b/i.test(q.trim()) && <AddWater date={date} onAdded={() => setAdded((a) => [...a, "water"])} />}
          {recipeHits.map(recipeRow)}{hits.map((f) => row(asItem(f)))}
          {shown.length > 0 && <>{hits.length + recipeHits.length > 0 && <h3 className="n-sub" style={{ margin: "24px 0 2px" }}>{T("More products")}</h3>}{shown.map((f) => row(asItem(f)))}</>}
          {big.state === "busy" && !shown.length && <p className="n-s" role="status" style={{ padding: "14px 0" }}>{T("Searching more products…")}</p>}
          {big.state === "offline" && <p className="n-s" style={{ padding: "14px 0" }}>{T("No internet: only what is on this phone.")}</p>}
          {!hits.length && !recipeHits.length && !shown.length && big.state !== "busy" && <p className="n-lead" style={{ padding: "18px 0" }}>{canSearch(q) ? T`Nothing found for “${q.trim()}”.` : T("Type at least 3 letters.")}{!foods.list().length && ` ${T("The product list hasn't loaded yet: check your connection.")}`}</p>}
          <button className="nu-copy" onClick={() => setForm({ name: q.trim() })}><I n="plus" />{T`Make “${q.trim()}” as a new food`}</button>
        </> : <>
          {date && date <= today && <AddWater date={date} onAdded={() => setAdded((a) => [...a, "water"])} />}
          {before && <button className="nu-copy" onClick={() => put(before.items.map((e) => n.now(itemOf(e))))}><I n="copy" /><span>{meal?.name}{T`, same as ${before.date === addDays(date!, -1) ? T("the day before") : shortDate(before.date)}`}{" "}<span className="n-s n-num">{kcalText(sum(before.items).kcal)} kcal</span></span></button>}
          <Seg label={T("Show")} value={tab} options={[["recent", T("Recent")], ["fav", T("Favourites")], ["meals", T("Recipes")]]} onPick={setTab} style={{ margin: "10px 0 8px" }} />
          {tab === "recent" && (recent.length ? recent.map((i) => row(n.now(i))) : <p className="n-lead" style={{ padding: "14px 0" }}>{T("What you eat often shows up here, with the amount you had last time. Search or scan to start.")}</p>)}
          {tab === "fav" && (favs.length ? favs.map((f) => row(asItem(f))) : <p className="n-lead" style={{ padding: "14px 0" }}>{T("No favourites yet. Open a food and tap the heart.")}</p>)}
          {tab === "fav" && mine.length > 0 && <><h3 className="n-sub" style={{ margin: "18px 0 2px" }}>{T("Foods of my own")}</h3>{[...mine].sort((a, b) => a.name.localeCompare(b.name)).map((f) => row(asItem(f)))}</>}
          {tab === "meals" && (() => { const mine = own.filter((r) => !onPick || r.kind === "recipe"); return <>{mine.map(recipeRow)}{!onPick && <button className="nu-copy" onClick={() => setEdit(newRecipe(n.userId, "meal"))}><I n="plus" />{T("New saved meal")}</button>}{library.length > 0 && <><h3 className="n-sub" style={{ margin: "18px 0 2px" }}>{T("From the library")}</h3>{library.map(recipeRow)}</>}{!mine.length && !library.length && <p className="n-lead" style={{ padding: "14px 0" }}>{T("No meals or recipes yet. Save a meal from your diary, or make a recipe under Recipes.")}</p>}</>; })()}
          <div style={{ marginTop: 10 }}>
            <button className="nu-copy" onClick={() => setForm({})}><I n="edit" />{T("New food from a label")}</button>
            <button className="nu-copy" onClick={() => setQuick(true)}><I n="plus" />{T("Only calories, no product")}</button>
          </div>
          <p className="n-s" style={{ margin: "18px 0 0" }}>{T("Part of the product data comes from")}{" "}<a href="https://openfoodfacts.org" target="_blank" rel="noopener noreferrer" style={{ color: "inherit" }}>{T("Open Food Facts")}</a>{T(", under the")}{" "}<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer" style={{ color: "inherit" }}>{T("Open Database License")}</a>.</p>
        </>}
      </div>
      {added.length > 0 && <div className="nu-dock"><button className="n-btn" onClick={() => close()}>{onPick ? T("Done") : addedNow.length ? T`Done · ${addedNow.length} added, ${kcalText(kcal)} kcal` : T("Done")}</button></div>}
      {open && <AmountSheet key={itemKey(open)} item={open} cta={onPick ? T("Add") : T`Add to ${meal ? known(meal.name).toLowerCase() : T("diary")}`} onEditFood={(f) => setForm(f)} onSave={(it) => { put([it]); setQ(""); }} onClose={() => setOpen(null)} />}
      {scan && <Scanner onCode={code} onClose={() => setScan(false)} />}
      {form && <FoodForm start={form} onSaved={(f) => { setMiss(""); setQ(""); setOpen(foodItem(f)); }} onClose={() => setForm(null)} />}
      {quick && <QuickAdd onSave={(it) => put([it])} onClose={() => setQuick(false)} />}
      {ask && <WhichMeal slots={slots} what={ask.length === 1 ? ask[0].name : T`${ask.length} items`} onPick={(id) => { setMeal(id); put(ask, id); }} onClose={() => setAsk(null)} />}
      {saved && <RecipeSheet r={saved} date={date!} meal={mealId || undefined} onEdit={() => setEdit(store.get("nutri_recipes", saved.id) ?? saved)} onClose={() => setSaved(null)} />}
      {edit && <RecipeEditor start={edit} onClose={() => setEdit(null)} />}
    </>}</Sheet>
  );
}

/** Nothing goes in the diary without a meal. */
function WhichMeal({ slots, what, onPick, onClose }: { slots: MealSlot[]; what: string; onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Sheet label={T("Which meal is it for?")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("Which meal is it for?")} sub={what} onClose={() => close()} />
      <div className="nu-pickmeal">{slots.map((m) => { const [ic, tone] = mealLook(m.id); return <button key={m.id} className="n-row sm" onClick={() => close(() => onPick(m.id))}><Tile n={ic} tone={tone} /><span className="t"><b>{m.name}</b></span></button>; })}</div>
    </>}</Sheet>
  );
}

function QuickAdd({ onSave, onClose }: { onSave: (it: Item) => void; onClose: () => void }) {
  const [name, setName] = useState(""), [v, setV] = useState<Record<"kcal" | "protein" | "carbs" | "fat", number | null>>({ kcal: null, protein: null, carbs: null, fat: null });
  const f = (k: keyof typeof v, label: string, unit: string) => <Num label={label} unit={unit} value={v[k]} onValue={(x) => setV((o) => ({ ...o, [k]: x }))} />;
  const ok = v.kcal != null && v.kcal > 0 && v.kcal <= 10000;
  return (
    <Sheet label={T("Only calories")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("Only calories")} sub={T("For a meal out or a rough estimate. An estimate beats an empty day.")} onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(() => onSave({ food_id: null, recipe_id: null, name: name.trim() || T("Estimate"), brand: "", amount: 1, unit: "serving", basis: 1, serving_size: null, serving_label: "", nutrients: { kcal: v.kcal!, protein: v.protein ?? 0, carbs: v.carbs ?? 0, fat: v.fat ?? 0 } })); }}>
        <label className="n-label" htmlFor="qa-name">{T("What was it")}</label><input id="qa-name" className="n-field" placeholder={T("Dinner out")} value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <div className="nu-grid">{f("kcal", T("Calories"), "kcal")}{f("protein", T("Protein"), "g")}{f("carbs", T("Carbs"), "g")}{f("fat", T("Fat"), "g")}</div>
        <button className="n-btn" style={{ marginTop: 18 }} disabled={!ok}>{T("Add")}</button>
      </form>
    </>}</Sheet>
  );
}
