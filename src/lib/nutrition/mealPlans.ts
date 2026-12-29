import { nutrientsOf } from "./calc";
import { DEFAULT_MEALS, OLD_MEALS, type Entry, type Food, type Item, type MealPlan, type MealSlot, type PlanMeal, type PlanOption } from "./types";

/**
 * The template: what the coach suggests to eat, in one or more versions, with one or more
 * options per meal. Nothing is copied: the athlete looks at the coach's version, so a change
 * is there at once and picking another option changes nothing else. Only what is really
 * logged becomes a diary line, marked with the option it came from.
 */
export const PLAN_NAMES = ["Standard", "Training Day", "Rest Day", "Competition Week", "Alternative"];
export const MAX_OPTIONS = 6;
export const sortPlans = (l: MealPlan[]) => [...l].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
/** The version to show: the chosen one, or the first when it is gone. */
export const activePlan = (plans: MealPlan[], chosen?: string): MealPlan | null => plans.find((p) => p.id === chosen) ?? plans[0] ?? null;

/** The coach's amount with today's label, so plan, search and diary never disagree on a product. */
export function freshItem(it: Item, get: (id: string) => Food | undefined): Item {
  const f = it.food_id ? get(it.food_id) : undefined;
  return !f || f.unit !== it.unit ? it : { ...it, name: f.name, brand: f.brand, basis: 100, nutrients: nutrientsOf(f), serving_size: f.serving_size ? +f.serving_size : null, serving_label: f.serving_label };
}
export const freshPlan = (p: MealPlan, get: (id: string) => Food | undefined): MealPlan => {
  const fresh = (l: Item[]) => l.map((i) => freshItem(i, get));
  return { ...p, meals: p.meals.map((m) => ({ ...m, items: fresh(m.items), ...(m.options ? { options: m.options.map((o) => ({ ...o, items: fresh(o.items) })) } : {}) })) };
};

/** The ways to eat this meal. The meal itself is option 1, so a plan without options stays as it was. */
export const optionsOf = (m: PlanMeal): PlanOption[] => [{ id: m.id, items: m.items, note: m.note }, ...(m.options ?? [])].filter((o) => o.items.length > 0);
/** The option the athlete picked for this meal, or the first. */
export const optionOf = (m: PlanMeal, picked: Record<string, string> = {}): PlanOption | null => { const l = optionsOf(m); return l.find((o) => o.id === picked[m.id]) ?? l[0] ?? null; };

/** Where a meal goes in the diary. A moment of its own (Pre-workout) keeps its own name there. */
export function slotOf(m: Pick<PlanMeal, "id" | "name" | "slot">): string {
  if (DEFAULT_MEALS.some((s) => s.id === m.slot)) return m.slot;
  if (m.slot !== "snacks") return m.id;
  return /morning/i.test(m.name) ? "snack_am" : /evening|late|night/i.test(m.name) ? "snack_late" : "snack_pm"; // made before snacks had a time
}
/** The name of a diary meal: one of the day's meals, one from before, or a moment of a plan. */
export const slotName = (id: string, plans: MealPlan[], own: MealSlot[] = []) => [...DEFAULT_MEALS, ...own, ...OLD_MEALS, ...plans.flatMap((p) => p.meals)].find((s) => s.id === id)?.name;

/** Diary lines for this option, `times` as much. */
export const planItems = (o: PlanOption, times = 1): Item[] => o.items.map((i) => ({ ...i, amount: +i.amount * times, plan_meal: o.id }));
/** Logged, whichever option it was. */
export const isLogged = (m: PlanMeal, day: Entry[]) => { const ids = new Set(optionsOf(m).map((o) => o.id)); return day.some((e) => !!e.plan_meal && ids.has(e.plan_meal)); };
