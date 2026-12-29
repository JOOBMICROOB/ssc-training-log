import { nutrientsOf } from "./calc";
import type { Entry, Food, Item, MealPlan, MealSlot, PlanMeal } from "./types";

/**
 * Meal plans in the diary. Nothing is copied: the diary looks at the version the athlete
 * follows now, so a change by the coach is there at once and switching version changes
 * nothing else. Only what is really logged becomes a diary line, marked with the meal it
 * came from.
 */
export const PLAN_NAMES = ["Standard Meal Plan", "Training Day", "Rest Day", "Competition Week", "Alternative Meal Plan"];
export const sortPlans = (l: MealPlan[]) => [...l].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
/** The version to show: the chosen one, or the first when it is gone. */
export const activePlan = (plans: MealPlan[], chosen?: string): MealPlan | null => plans.find((p) => p.id === chosen) ?? plans[0] ?? null;

/** The coach's amount with today's label, so plan, search and diary never disagree on a product. */
export function freshItem(it: Item, get: (id: string) => Food | undefined): Item {
  const f = it.food_id ? get(it.food_id) : undefined;
  return !f || f.unit !== it.unit ? it : { ...it, name: f.name, brand: f.brand, basis: 100, nutrients: nutrientsOf(f), serving_size: f.serving_size ? +f.serving_size : null, serving_label: f.serving_label };
}
export const freshPlan = (p: MealPlan, get: (id: string) => Food | undefined): MealPlan => ({ ...p, meals: p.meals.map((m) => ({ ...m, items: m.items.map((i) => freshItem(i, get)) })) });

/** Where a meal goes in the diary. A meal without a diary meal of its own is one itself. */
export const slotOf = (m: PlanMeal, own: MealSlot[]) => (own.some((s) => s.id === m.slot) ? m.slot : m.id);
/** The athlete's meals plus the plan's own moments, each right after the meal it follows in the plan. */
export function slotsWith(own: MealSlot[], plan: MealPlan | null): MealSlot[] {
  const out = [...own]; let at = -1;
  for (const m of plan?.meals ?? []) {
    const id = slotOf(m, own), i = out.findIndex((s) => s.id === id);
    if (i >= 0) { at = i; continue; }
    out.splice(++at, 0, { id, name: m.name });
  }
  return out;
}
export const slotName = (id: string, own: MealSlot[], plans: MealPlan[]) => [...own, ...plans.flatMap((p) => p.meals)].find((s) => s.id === id)?.name;

/** Diary lines for this meal, `times` as much. */
export const planItems = (m: PlanMeal, times = 1): Item[] => m.items.map((i) => ({ ...i, amount: +i.amount * times, plan_meal: m.id }));
export const isLogged = (m: PlanMeal, day: Entry[]) => day.some((e) => e.plan_meal === m.id);
/** What to offer in a diary meal: this plan's meals for it, as long as nothing else was eaten there. */
export function offered(plan: MealPlan | null, slot: string, own: MealSlot[], day: Entry[]): PlanMeal[] {
  if (!plan || day.some((e) => e.meal === slot && !e.plan_meal)) return [];
  return plan.meals.filter((m) => m.items.length > 0 && slotOf(m, own) === slot && !isLogged(m, day));
}
