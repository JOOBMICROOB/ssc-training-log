import { useMemo, useState } from "react";
import { foodItem, itemNutrients, kcalText, quickAmounts, sum } from "../../../lib/nutrition/calc";
import { searchFoods } from "../../../lib/nutrition/foods";
import type { Item } from "../../../lib/nutrition/types";
import { useCatalog } from "../../athlete/nutrition/useCatalog";
import { Verified } from "../../athlete/nutrition/ui";
import { Icon } from "../Icon";
import { NumIn, useCoach } from "./shared";

export const Sum = ({ items }: { items: Item[] }) => { const t = sum(items); return <span className="cc-cell-s n-num">{kcalText(t.kcal)} kcal · {Math.round(t.protein)} P · {Math.round(t.carbs)} C · {Math.round(t.fat)} F</span>; };
export const badAmount = (i: Item) => !(+i.amount > 0 && +i.amount <= 20000);

/** Foods with their amounts, for a template meal or a recipe. */
export function ItemsEditor({ items, onItems }: { items: Item[]; onItems: (items: Item[]) => void }) {
  const [adding, setAdding] = useState(false), { foods } = useCoach();
  return <>
    {items.map((it, k) => <div key={k} className="cn-item-row n-num"><span><b className="cn-vname">{it.name}<Verified f={it.food_id ? foods.get(it.food_id) : undefined} /></b><span className="cc-cell-s">{[it.brand, it.serving_size && it.serving_label ? `1 ${it.serving_label} = ${+it.serving_size} ${it.unit}` : ""].filter(Boolean).join(", ")}</span></span><NumIn label="" unit={it.unit} value={Number.isFinite(+it.amount) ? +it.amount : null} bad={badAmount(it)} aria={`Amount of ${it.name}`} onValue={(n) => onItems(items.map((x, j) => (j === k ? { ...x, amount: n ?? NaN } : x)))} /><span className="kc">{+it.amount > 0 ? kcalText(itemNutrients(it).kcal) : "—"} kcal</span><button className="cc-more" aria-label={`Remove ${it.name}`} onClick={() => onItems(items.filter((_, j) => j !== k))}><Icon name="x" className="sm" /></button></div>)}
    {adding ? <Finder onPick={(it) => onItems([...items, it])} onClose={() => setAdding(false)} /> : <div className="cn-between"><button className="cn-link" onClick={() => setAdding(true)}>+ Add food</button>{items.length > 0 && <Sum items={items.filter((x) => +x.amount > 0)} />}</div>}
  </>;
}
/** Our own products first, then the big list; what is picked comes in with its usual serving. */
function Finder({ onPick, onClose }: { onPick: (it: Item) => void; onClose: () => void }) {
  const c = useCoach(), [q, setQ] = useState(""), list = useMemo(() => c.foods.list(), [c.foods.snapshot()]), own = q.trim() ? searchFoods(list, q, new Map(), 8) : [], big = useCatalog(c.foods.catalog, q), hits = [...own, ...big.hits.filter((f) => !own.some((x) => x.id === f.id))].slice(0, 14);
  return <div className="cn-finder"><div className="cn-between" style={{ flexWrap: "nowrap" }}><input className="cc-db-search" autoFocus aria-label="Search a product" placeholder="Search a product or brand" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } if (e.key === "Enter" && hits[0]) { e.preventDefault(); onPick(foodItem(hits[0], quickAmounts(foodItem(hits[0]))[0][1])); setQ(""); } }} /><button className="cc-xbtn" onClick={onClose}>Done</button></div>
    {hits.map((f) => <button key={f.id} className="cn-hit n-num" onClick={() => { if (!c.foods.get(f.id)) c.foods.catalog.keep(f); onPick(foodItem(f, quickAmounts(foodItem(f))[0][1])); setQ(""); }}><span><b className="cn-vname">{f.name}<Verified f={f} /></b><span className="cc-cell-s">{f.brand || "No brand"}</span></span><span className="cc-cell-s">{kcalText(+f.kcal)} kcal per 100 {f.unit}</span></button>)}
    {q.trim() && !hits.length && <p className="cn-say">{big.state === "busy" ? "Searching…" : "Nothing found."} New products go in through Food database.</p>}</div>;
}
