import { known, T } from "../../../lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { amountText, itemNutrients, kcalText, fineText, foodItem } from "../../../lib/nutrition/calc";
import { stepCount } from "../../../lib/nutrition/count";
import { measureIn, measuresOf, type Measure } from "../../../lib/nutrition/measures";
import { eanProblem } from "../../../lib/nutrition/ean";
import { emptyFood, findDouble, foodErrors, foodWarnings, type FoodDraft } from "../../../lib/nutrition/foods";
import { isLookedUp } from "../../../lib/nutrition/catalog";
import type { Food, Item, MealSlot } from "../../../lib/nutrition/types";
import { CountRuler } from "./CountRuler";
import { ReportFood, ReportLink } from "./ReportFood";
import { useNutri } from "./state";
import { I, Num, Sheet, SheetHead, Verified } from "./ui";

export const TestTag = ({ f }: { f?: Pick<Food, "is_test"> | null }) => (f?.is_test ? <span className="nu-test">{T("Test")}</span> : null);
export const Facts = ({ n }: { n: { kcal: number; protein: number; carbs: number; fat: number } }) => (
  <div className="nu-facts n-num">{([["kcal", kcalText(n.kcal)], ["protein", `${fineText(n.protein)} g`], ["carbs", `${fineText(n.carbs)} g`], ["fat", `${fineText(n.fat)} g`]] as const).map(([k, v]) => <div key={k}><b>{v}</b><span className="n-s">{k}</span></div>)}</div>
);

/**
 * How much of it: a number of servings, times 100 g or a kitchen measure, chosen on the ruler. What is logged is always the weight in
 * the field under it, which can be typed too. The measure goes along in the line of the diary ("2 × tablespoon (30 g)").
 */
type By = { id: "serving" | "pack" | "100" | "measure"; label: string; size: number };
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1);
const one = (n: number) => Math.round(n * 10) / 10;
export function AmountSheet({ item, title, cta, meals, meal, onMeal, onSave, onDelete, onEditFood, onClose }: { item: Item; title?: string; cta: string; meals?: MealSlot[]; meal?: string; onMeal?: (id: string) => void; onSave: (it: Item) => void; onDelete?: () => void; /** a food of their own: change its label */ onEditFood?: (f: Food) => void; onClose: () => void }) {
  const { foods, store, settings, say } = useNutri();
  const food = item.food_id ? foods.get(item.food_id) ?? store.get("nutri_foods", item.food_id) : undefined;
  const [amount, setAmount] = useState<number | null>(+item.amount), [img, setImg] = useState<string | null>(food?.image ?? null);
  useEffect(() => { if (food && !food.owner && !food.image) void foods.image(food.id).then((x) => x && setImg(x)); }, [food?.id]);
  const [learned, setLearned] = useState(false); useEffect(() => { let on = true; void foods.catalog.learned.get(item.food_id ?? "")?.then((x) => on && setLearned(x)); return () => { on = false; }; }, [item.food_id]);
  const n = itemNutrients(item, amount ?? 0), ok = amount != null && amount > 0 && amount <= 20000;
  // What can be counted, in this order: the serving on the pack, the weight, and only for who asks for it an average (spoon, glass).
  const own = useMemo(() => {
    const was = measureIn(item, food), f = food && food.unit === item.unit ? food : null, size = was ? f?.serving_size : f?.serving_size ?? item.serving_size, label = (was ? f?.serving_label : f?.serving_size ? f.serving_label : item.serving_label) || "serving";
    const list: By[] = item.unit === "serving" ? [{ id: "serving", label: "serving", size: 1 }] : [...(size ? [{ id: "serving", label, size: +size } as By] : f?.package_size ? [{ id: "pack", label: f.package_label || "pack", size: +f.package_size } as By] : []), { id: "100", label: `100 ${item.unit}`, size: 100 }];
    return { list, was, serving: size ? { serving_size: +size, serving_label: label === "serving" && !(f ?? item).serving_label ? "" : label } : { serving_size: null, serving_label: "" }, measures: measuresOf({ name: item.name, category: f?.category, unit: item.unit, serving_label: f?.serving_label, serving_size: f?.serving_size }) };
  }, [item, food]);
  const [by, setBy] = useState<By>(() => { if (own.was) return { id: "measure", ...own.was }; const first = own.list[0], q = (+item.amount / first.size) * 4; return Math.abs(q - Math.round(q)) < 0.02 ? first : own.list.at(-1)!; });
  const [pick, setPick] = useState(false), [report, setReport] = useState(false), fine = by.id === "100", count = (amount ?? 0) / by.size, set = (c: number) => setAmount(one(c * by.size)), choose = (b: By) => { setBy(b); setAmount(b.size); };
  const step = (way: 1 | -1) => <button type="button" className="n-round" aria-label={way < 0 ? T("Less") : T("More")} disabled={way < 0 && count <= (fine ? 0.1 : 0.25)} onClick={() => set(stepCount(count, way, fine))}>{way < 0 ? "−" : "+"}</button>;
  const fav = !!item.food_id && (settings.favorites ?? []).includes(item.food_id);
  const star = () => store.setSettings({ favorites: fav ? settings.favorites!.filter((x) => x !== item.food_id) : [...(settings.favorites ?? []), item.food_id!] });
  return (
    <Sheet label={item.name} onClose={onClose}>{(close) => <>
      <SheetHead title={title ?? item.name} sub={<>{title ? item.name : item.brand || (item.recipe_id ? T("Recipe") : "")}<TestTag f={food} /><Verified f={food} text /></>} onClose={() => close()} extra={item.food_id ? <button className="n-round" aria-label={T("Favourite")} aria-pressed={fav} style={fav ? { color: "var(--c-coral)" } : undefined} onClick={star}><I n="care" cls={fav ? "nu-full-ic" : ""} /></button> : undefined} />
      {img && <img src={img} alt="" style={{ width: "100%", height: 104, objectFit: "contain", borderRadius: 18, marginTop: 8 }} />}
      {isLookedUp(food) && <p className="nu-info"><I n="scan" sm /><span><b>{learned ? T("New: found at Open Food Facts") : T("From Open Food Facts")}</b>{learned && `${T("It wasn't in our list yet and is saved there now.")} `}{T("Nobody has checked it yet, so compare the numbers with the label.")}</span></p>}
      <form onSubmit={(e) => { e.preventDefault(); if (ok) close(() => onSave({ ...item, amount: amount!, ...(item.unit === "serving" ? {} : by.id === "measure" || by.id === "pack" ? { serving_size: by.size, serving_label: by.label } : own.serving) })); }}>
        {item.unit !== "serving" && <div className="nu-by" role="group" aria-label={T("Count in")}>
          {own.list.map((b) => <button key={b.id} type="button" className={by.id === b.id ? "on" : ""} aria-pressed={by.id === b.id} onClick={() => choose(b)}><b><em>{b.id === "100" ? (item.unit === "ml" ? T("By volume") : T("By weight")) : b.id === "pack" ? T("Whole pack") : T("Serving")}</em></b><span>{b.id === "100" ? T`per ${b.label}` : <>{b.label !== "serving" && b.label !== "pack" && <em>{known(b.label)},&nbsp;</em>}{fineText(b.size)} {item.unit}</>}</span></button>)}
          <button type="button" className={by.id === "measure" ? "on" : ""} aria-pressed={by.id === "measure"} aria-haspopup="dialog" onClick={() => setPick(true)}><b><em>{by.id === "measure" ? cap(known(by.label)) : T("Estimate")}</em><I n="down" sm /></b><span>{by.id === "measure" ? T`about ${fineText(by.size)} ${item.unit}` : T("no scale")}</span></button>
        </div>}
        <CountRuler count={count} onCount={set} label={known(by.label)} fine={fine} />
        <div className="nu-much">{step(-1)}<Num big value={amount} onValue={setAmount} label={T("Amount")} unit={item.unit === "serving" ? "×" : item.unit} />{step(1)}</div>
        <Facts n={n} />
        {meals && onMeal && <label className="nu-num" style={{ marginBottom: 14 }}><span className="n-label">{T("Meal")}</span><select className="n-field nu-sel" value={meal} onChange={(e) => onMeal(e.target.value)}>{meals.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
        <button className="n-btn" disabled={!ok}>{cta}</button>
      </form>
      {onEditFood && food?.owner && <button className="n-quiet" onClick={() => close(() => onEditFood(food))}>{T("Edit this food of mine")}</button>}
      {onDelete && <button className="n-quiet n-bad" onClick={() => close(onDelete)}>{T("Remove")}</button>}
      {food && !food.owner && <ReportLink food={food} onOpen={() => { say(""); setReport(true); }} />}
      {pick && <Measures list={own.measures} unit={item.unit} on={by.id === "measure" ? by.label : ""} onPick={(m) => choose({ id: "measure", ...m })} onClose={() => setPick(false)} />}
      {report && food && <ReportFood food={food} onClose={() => setReport(false)} />}
    </>}</Sheet>
  );
}

/** Spoons, glasses and hands, with what they weigh for this food. */
function Measures({ list, unit, on, onPick, onClose }: { list: Measure[]; unit: string; on: string; onPick: (m: Measure) => void; onClose: () => void }) {
  return (
    <Sheet label={T("Estimate a portion")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("Estimate a portion")} sub={T("Averages for when you can't weigh it, with a level spoon. Choose one and its weight is filled in.")} onClose={() => close()} />
      <div className="nu-pickmeal">{list.map((m) => <button key={m.label} className="n-row sm" aria-pressed={on === m.label} onClick={() => { onPick(m); close(); }}><span className="t"><b>{cap(known(m.label))}</b></span>{on === m.label && <I n="check" sm />}<span className="v n-num">{T`about ${fineText(m.size)} ${unit}`}</span></button>)}</div>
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
  const num = (k: "kcal" | "protein" | "carbs" | "fat") => <Num label={({ kcal: T("Calories"), protein: T("Protein"), carbs: T("Carbs"), fat: T("Fat") })[k]} unit={k === "kcal" ? "kcal" : "g"} value={Number.isNaN(f[k]) ? null : f[k]} bad={tried && !Number.isFinite(f[k])} onValue={(v) => set({ [k]: v ?? NaN })} />;
  const opt = (k: "sat_fat" | "sugars" | "fiber" | "salt", label: string) => <Num label={label} unit="g" value={f[k]} onValue={(v) => set({ [k]: v })} />;
  return (
    <Sheet label={isNew ? T("New food") : T("Edit food")} onClose={onClose}>{(close) => <>
      <SheetHead title={isNew ? T("New food") : T("Edit food")} sub={T("Copy the numbers from the label")} onClose={() => close()} />
      {isNew && <p className="nu-info"><I n="check" sm />{T("All newly submitted food products will be reviewed. Once the nutritional information has been checked, the product may receive verified status.")}</p>}
      <form onSubmit={(e) => { e.preventDefault(); setTried(true); if (errors.length || double?.by === "barcode") return; const row = { ...f, name: f.name.trim(), brand: f.brand.trim(), barcode: f.barcode || null, owner: userId }; store.put("nutri_foods", row); close(() => onSaved({ ...row, client_at: Date.now() })); }}>
        <label className="n-label" htmlFor="nf-name">{T("Name")}</label><input id="nf-name" className="n-field" value={f.name} maxLength={160} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
        <label className="n-label" htmlFor="nf-brand">{T("Brand")}</label><input id="nf-brand" className="n-field" value={f.brand} maxLength={120} autoComplete="off" onChange={(e) => set({ brand: e.target.value })} />
        <div className="n-between" style={{ marginTop: 20 }}><b className="n-sub">{T`Per 100 ${f.unit}`}</b><div className="n-seg" style={{ width: 130 }}>{(["g", "ml"] as const).map((u) => <button key={u} type="button" className={f.unit === u ? "on" : ""} aria-pressed={f.unit === u} onClick={() => set({ unit: u })}>{u}</button>)}</div></div>
        <div className="nu-grid">{num("kcal")}{num("protein")}{num("carbs")}{num("fat")}</div>
        <div className="nu-grid"><Num label={T("Usual serving")} unit={f.unit} value={f.serving_size} onValue={(v) => set({ serving_size: v })} /></div>
        {more ? <><div className="nu-grid">{opt("sat_fat", T("Saturated fat"))}{opt("sugars", T("Sugar"))}{opt("fiber", T("Fiber"))}{opt("salt", T("Salt"))}</div>
          <label className="n-label" htmlFor="nf-code">{T("Barcode")}</label><input id="nf-code" className="n-field n-num" inputMode="numeric" value={f.barcode ?? ""} onChange={(e) => set({ barcode: e.target.value.replace(/\D/g, "") || null })} />{f.barcode && eanProblem(f.barcode) && <p className="nu-warn">{eanProblem(f.barcode)}</p>}</>
          : <button type="button" className="n-link" onClick={() => setMore(true)}>{T("More: fiber, sugar, salt, barcode")}</button>}
        {f.barcode && !more && <p className="n-s n-num">{T`Barcode ${f.barcode}`}</p>}
        {double && <p className="nu-warn">{double.by === "barcode" ? T`This barcode already belongs to ${double.food.name}.` : T`${double.food.name}${double.food.brand ? ` (${double.food.brand})` : ""} is already in the list.`}</p>}
        {tried && errors.length > 0 && <p className="nu-warn" role="alert">{errors[0]}</p>}
        {!errors.length && warnings.map((w) => <p key={w} className="nu-warn">{w}</p>)}
        <button className="n-btn" style={{ marginTop: 16 }}>{isNew ? T("Save food") : T("Save changes")}</button>
        {!isNew && <button type="button" className="n-quiet n-bad" onClick={() => { store.put("nutri_foods", { ...f, owner: userId, archived: true }); close(); }}>{T("Remove from my foods")}</button>}
      </form>
    </>}</Sheet>
  );
}

/** One line in a list of foods: tap for the amount, plus adds it straight away. */
export function ItemRow({ item, sub, food, onOpen, onAdd }: { item: Item; sub?: string; food?: Food; onOpen: () => void; onAdd: () => void }) {
  const n = itemNutrients(item);
  return (
    <div className="n-row sm" style={{ gap: 8 }}>
      <button className="t" style={{ textAlign: "left", minHeight: 44 }} onClick={onOpen}><b>{item.name}<TestTag f={food} />{isLookedUp(food) && <span className="nu-test nu-out">{T("Looked up")}</span>}<Verified f={food} /></b><span className="n-s n-num">{sub ?? [item.brand, amountText(item), `${kcalText(n.kcal)} kcal`].filter(Boolean).join(" · ")}</span></button>
      <button className="n-round sm" aria-label={T`Add ${item.name}, ${amountText(item)}`} onClick={onAdd}><I n="plus" /></button>
    </div>
  );
}
export const foodToItem = foodItem;
