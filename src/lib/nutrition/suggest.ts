import { addDays } from "./calc";
import type { Entry, Item } from "./types";

/**
 * What someone probably wants to add now: the things they usually eat at this meal, in
 * the amount they had last time. Most meals repeat, so this saves the most taps.
 */
const itemOf = ({ food_id, recipe_id, name, brand, amount, unit, basis, nutrients, serving_size, serving_label }: Entry): Item => ({ food_id, recipe_id, name, brand, amount: +amount, unit, basis: +basis, nutrients, serving_size: serving_size == null ? null : +serving_size, serving_label });
export const itemKey = (i: Pick<Item, "food_id" | "recipe_id" | "name" | "brand">) => i.food_id ?? i.recipe_id ?? `${i.name}|${i.brand}`;

export function recentItems(entries: Entry[], meal: string, today: string, limit = 30): Item[] {
  const from = addDays(today, -60), by = new Map<string, { item: Item; last: string; sort: number; score: number }>();
  for (const e of entries) {
    if (e.deleted || e.date < from || e.date > today) continue;
    const k = itemKey(e), had = by.get(k), fresh = !had || e.date > had.last || (e.date === had.last && e.sort > had.sort);
    // Recent and at this meal counts most.
    const days = Math.max(0, (Date.parse(today) - Date.parse(e.date)) / 864e5), points = (e.meal === meal ? 3 : 0.5) * Math.exp(-days / 14);
    by.set(k, { item: fresh ? itemOf(e) : had!.item, last: fresh ? e.date : had!.last, sort: fresh ? e.sort : had!.sort, score: (had?.score ?? 0) + points });
  }
  return [...by.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.item);
}
/** How often each food was eaten lately, to rank search results. */
export function foodCounts(entries: Entry[], today: string): Map<string, number> {
  const from = addDays(today, -60), n = new Map<string, number>();
  for (const e of entries) if (!e.deleted && e.food_id && e.date >= from) n.set(e.food_id, (n.get(e.food_id) ?? 0) + 1);
  return n;
}
/** The last day before `date` on which this meal was logged (at most two weeks back). */
export function lastMeal(entries: Entry[], meal: string, date: string): { date: string; items: Entry[] } | null {
  const from = addDays(date, -14); let best = "";
  for (const e of entries) if (!e.deleted && e.meal === meal && e.date < date && e.date >= from && e.date > best) best = e.date;
  return best ? { date: best, items: entries.filter((e) => !e.deleted && e.meal === meal && e.date === best).sort((a, b) => a.sort - b.sort) } : null;
}
export { itemOf };
