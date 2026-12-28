import { useEffect, useMemo, useState } from "react";
import { amountText, itemNutrients, kcalText, NUTRIENT_KEYS, NUTRIENT_LABEL, fineText, foodItem } from "../../../lib/nutrition/calc";
import { eanProblem } from "../../../lib/nutrition/ean";
import { emptyFood, findDouble, foodErrors, foodWarnings, type FoodDraft } from "../../../lib/nutrition/foods";
import type { Food, Item, MealSlot } from "../../../lib/nutrition/types";
import { useNutri } from "./state";
import { I, Num, Sheet, SheetHead } from "./ui";

export const TestTag = ({ f }: { f?: Pick<Food, "is_test"> | null }) => (f?.is_test ? <span className="nu-test">Test</span> : null);
export const Facts = ({ n }: { n: { kcal: number; protein: number; carbs: number; fat: number } }) => (
  <div className="nu-facts n-num">{([["kcal", kcalText(n.kcal)], ["protein", `${fineText(n.protein)} g`], ["carbs", `${fineText(n.carbs)} g`], ["fat", `${fineText(n.fat)} g`]] as const).map(([k, v]) => <div key={k}><b>{v}</b><span className="n-s">{k}</span></div>)}</div>
);

/**
 * How much of it. The pack, a usual serving and what was really eaten are three
 * different things: the first two are only shortcuts for the third.
 */
export function AmountSheet({ item, title, cta, meals, meal, onMeal, onSave, onDelete, onClose }: { item: Item; title?: string; cta: string; meals?: MealSlot[]; meal?: string; onMeal?: (id: string) => void; onSave: (it: Item) => void; onDelete?: () => void; onClose: () => void }) {
  const { foods, store, settings } = useNutri();
  const food = item.food_id ? foods.get(item.food_id) ?? store.get("nutri_foods", item.food_id) : undefined;
  const [amount, setAmount] = useState<number | null>(+item.amount), [more, setMore] = useState(false), [img, setImg] = useState<string | null>(food?.image ?? null);
  useEffect(() => { if (food && !food.owner && !food.image) void foods.image(food.id).then((x) => x && setImg(x)); }, [food?.id]);
  const n = itemNutrients(item, amount ?? 0), ok = amount != null && amount > 0 && amount <= 20000;
  const s = item.serving_size ? +item.serving_size : null, label = item.serving_label || "serving";
  const quick: [string, number][] = item.unit === "serving" ? [["½", 0.5], ["1", 1], ["1½", 1.5], ["2", 2]]
    : [...(s ? ([[`½ ${label}`, s / 2], [`1 ${label}`, s], [`2 × ${label}`, s * 2]] as [string, number][]) : []), ...(food?.package_size && +food.package_size !== s ? ([[`Whole ${food.package_label || "pack"} (${+food.package_size} ${item.unit})`, +food.package_size]] as [string, number][]) : []), ...(s === 100 || +(food?.package_size ?? 0) === 100 ? [] : ([[`100 ${item.unit}`, 100]] as [string, number][]))];
  const fav = !!item.food_id && (settings.favorites ?? []).includes(item.food_id);
  const star = () => store.setSettings({ favorites: fav ? settings.favorites!.filter((x) => x !== item.food_id) : [...(settings.favorites ?? []), item.food_id!] });
  return (
    <Sheet label={item.name} onClose={onClose}>{(close) => <>
      <SheetHead title={title ?? item.name} sub={<>{title ? item.name : item.brand || (item.recipe_id ? "Recipe" : "")}<TestTag f={food} /></>} onClose={() => close()} />
      {img && <img src={img} alt="" style={{ width: "100%", height: 140, objectFit: "contain", borderRadius: 18, marginTop: 8 }} />}
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(() => onSave({ ...item, amount: amount! })); }}>
        <div style={{ marginTop: 14 }}><Num big value={amount} onValue={setAmount} label="Amount" unit={item.unit === "serving" ? "×" : item.unit} /></div>
        <div className="nu-chips">{quick.map(([t, v]) => <button key={t} type="button" className={amount === v ? "on" : ""} onClick={() => setAmount(v)}>{t}</button>)}</div>
        <Facts n={n} />
        {more && <div className="n-num" style={{ marginBottom: 12 }}>{NUTRIENT_KEYS.slice(4).map((k) => <div key={k} className="n-between" style={{ minHeight: 34 }}><span className="n-2">{NUTRIENT_LABEL[k]}</span><b style={{ fontWeight: 600 }}>{n[k] == null ? "Not on the label" : `${fineText(n[k]!)} g`}</b></div>)}
          {Object.entries(n).filter(([k]) => !(NUTRIENT_KEYS as readonly string[]).includes(k)).map(([k, v]) => <div key={k} className="n-between" style={{ minHeight: 34 }}><span className="n-2">{k.replace(/_/g, " ")}</span><b style={{ fontWeight: 600 }}>{fineText(v ?? 0)}</b></div>)}
          {food?.source && <p className="n-s">Source: {food.source}</p>}</div>}
        {meals && onMeal && <div className="nu-chips" role="group" aria-label="Meal">{meals.map((m) => <button key={m.id} type="button" className={m.id === meal ? "on" : ""} aria-pressed={m.id === meal} onClick={() => onMeal(m.id)}>{m.name}</button>)}</div>}
        <button className="n-btn" disabled={!ok}>{cta}</button>
      </form>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 6 }}>
        {item.food_id ? <button className="n-link" aria-pressed={fav} onClick={star}>{fav ? "Remove from favourites" : "Add to favourites"}</button> : <span />}
        <button className="n-link" onClick={() => setMore(!more)}>{more ? "Less" : "All nutrients"}</button>
      </div>
      {onDelete && <button className="n-quiet n-bad" onClick={() => close(onDelete)}>Remove</button>}
    </>}</Sheet>
  );
}

/** Make or change a food of your own: name and the label's four numbers are enough. */
export function FoodForm({ start, onSaved, onClose }: { start: Partial<FoodDraft>; onSaved: (f: Food) => void; onClose: () => void }) {
  const { store, foods, userId } = useNutri();
  const [f, setF] = useState<FoodDraft>({ ...emptyFood(), ...start }), [tried, setTried] = useState(false), [more, setMore] = useState(false);
  const set = (p: Partial<FoodDraft>) => setF((x) => ({ ...x, ...p }));
  const errors = foodErrors(f), warnings = foodWarnings(f), isNew = !store.get("nutri_foods", f.id);
  const double = useMemo(() => (f.name.length > 2 || f.barcode ? findDouble(f, [...foods.list(), ...store.all("nutri_foods")]) : null), [f.name, f.brand, f.barcode]);
  const num = (k: "kcal" | "protein" | "carbs" | "fat") => <Num label={k === "kcal" ? "Calories" : k[0].toUpperCase() + k.slice(1)} unit={k === "kcal" ? "kcal" : "g"} value={Number.isNaN(f[k]) ? null : f[k]} bad={tried && !Number.isFinite(f[k])} onValue={(v) => set({ [k]: v ?? NaN })} />;
  const opt = (k: "sat_fat" | "sugars" | "fiber" | "salt", label: string) => <Num optional label={label} unit="g" value={f[k]} onValue={(v) => set({ [k]: v })} />;
  return (
    <Sheet label={isNew ? "New food" : "Edit food"} onClose={onClose}>{(close) => <>
      <SheetHead title={isNew ? "New food" : "Edit food"} sub="Copy the numbers from the label" onClose={() => close()} />
      <form onSubmit={(e) => { e.preventDefault(); setTried(true); if (errors.length || double?.by === "barcode") return; const row = { ...f, name: f.name.trim(), brand: f.brand.trim(), barcode: f.barcode || null, owner: userId }; store.put("nutri_foods", row); close(() => onSaved({ ...row, client_at: Date.now() })); }}>
        <label className="n-label" htmlFor="nf-name">Name</label><input id="nf-name" className="n-field" value={f.name} maxLength={160} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
        <label className="n-label" htmlFor="nf-brand">Brand <span className="n-s">optional</span></label><input id="nf-brand" className="n-field" value={f.brand} maxLength={120} autoComplete="off" onChange={(e) => set({ brand: e.target.value })} />
        <div className="n-between" style={{ marginTop: 20 }}><b className="n-sub">Per 100 {f.unit}</b><div className="n-seg" style={{ width: 130 }}>{(["g", "ml"] as const).map((u) => <button key={u} type="button" className={f.unit === u ? "on" : ""} aria-pressed={f.unit === u} onClick={() => set({ unit: u })}>{u}</button>)}</div></div>
        <div className="nu-grid">{num("kcal")}{num("protein")}{num("carbs")}{num("fat")}</div>
        <div className="nu-grid"><Num optional label="Usual serving" unit={f.unit} value={f.serving_size} onValue={(v) => set({ serving_size: v })} /><label className="nu-num"><span className="n-label">Called <span className="n-s">slice, cup</span></span><input className="n-field" value={f.serving_label} maxLength={40} autoComplete="off" onChange={(e) => set({ serving_label: e.target.value })} /></label></div>
        {more ? <><div className="nu-grid">{opt("sat_fat", "Saturated fat")}{opt("sugars", "Sugars")}{opt("fiber", "Fibre")}{opt("salt", "Salt")}</div>
          <label className="n-label" htmlFor="nf-code">Barcode <span className="n-s">optional</span></label><input id="nf-code" className="n-field n-num" inputMode="numeric" value={f.barcode ?? ""} onChange={(e) => set({ barcode: e.target.value.replace(/\D/g, "") || null })} />{f.barcode && eanProblem(f.barcode) && <p className="nu-warn">{eanProblem(f.barcode)}</p>}</>
          : <button type="button" className="n-link" onClick={() => setMore(true)}>More: fibre, sugars, salt, barcode</button>}
        {f.barcode && !more && <p className="n-s n-num">Barcode {f.barcode}</p>}
        {double && <p className="nu-warn">{double.by === "barcode" ? `This barcode already belongs to ${double.food.name}.` : `${double.food.name}${double.food.brand ? ` (${double.food.brand})` : ""} is already in the list.`}</p>}
        {tried && errors.length > 0 && <p className="nu-warn" role="alert">{errors[0]}</p>}
        {!errors.length && warnings.map((w) => <p key={w} className="nu-warn">{w}</p>)}
        <button className="n-btn" style={{ marginTop: 16 }}>{isNew ? "Save food" : "Save changes"}</button>
        {!isNew && <button type="button" className="n-quiet n-bad" onClick={() => { store.put("nutri_foods", { ...f, owner: userId, archived: true }); close(); }}>Remove from my foods</button>}
      </form>
    </>}</Sheet>
  );
}

/** One line in a list of foods: tap for the amount, plus adds it straight away. */
export function ItemRow({ item, sub, test, onOpen, onAdd }: { item: Item; sub?: string; test?: boolean; onOpen: () => void; onAdd: () => void }) {
  const n = itemNutrients(item);
  return (
    <div className="n-row sm" style={{ gap: 8 }}>
      <button className="t" style={{ textAlign: "left", minHeight: 44 }} onClick={onOpen}><b>{item.name}{test && <TestTag f={{ is_test: true }} />}</b><span className="n-s n-num">{sub ?? [item.brand, amountText(item), `${kcalText(n.kcal)} kcal`].filter(Boolean).join(" · ")}</span></button>
      <button className="n-round sm" aria-label={`Add ${item.name}, ${amountText(item)}`} onClick={onAdd}><I n="plus" /></button>
    </div>
  );
}
export const foodToItem = foodItem;
