import { known, LOCALE, T, upper } from "../../../lib/i18n";
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { subscribeDashboard } from "../../../lib/data/athleteData";
import { again } from "../../../lib/nutrition/measures";
import { dayTypeOn, foodItem, localIso, planOn, sum, targetsOf, totalsByDay, uid } from "../../../lib/nutrition/calc";
import type { AthleteData } from "../../../lib/nutrition/insights";
import { activePlan, freshPlan, slotName, sortPlans } from "../../../lib/nutrition/mealPlans";
import { goalLocked, withOwnGoals } from "../../../lib/nutrition/goal";
import { cachedModules } from "../../../lib/nutrition/access";
import type { Own } from "../../../lib/nutrition/own";
import { trainingSide, type TrainingSide } from "../../../lib/nutrition/training";
import { DEFAULT_MEALS, type DayType, type Entry, type Guide, type Item, type MealPlan, type MealSlot, type Plan, type SettingsData, type Targets } from "../../../lib/nutrition/types";
import type { Undo } from "./ui";
import { setCovered } from "../externalsSheet";

/** Everything the Nutrition screens share, worked out once per change. */
export type Nutri = Pick<Own, "store" | "foods" | "library"> & {
  athleteId: string; userId: string; today: string;
  entries: Entry[]; byDay: Map<string, Entry[]>; data: AthleteData; side: TrainingSide;
  settings: SettingsData;
  meals: MealSlot[]; // the meals of the day
  mealPlans: MealPlan[]; mealPlan: MealPlan | null; // all versions, and the one followed now
  checkinOn: boolean; guide: Guide; // both set by the coach, read only here
  goalLocked: boolean; // a coach sets the goal: the athlete reads it
  say: (text: string, undo?: () => void) => void;
  now: (i: Item) => Item; // eaten before: the same amount, with the values the product has today
  add: (items: Item[], date: string, meal: string, quiet?: boolean) => Entry[];
  change: (e: Entry, patch: Partial<Entry>) => void;
  remove: (list: Entry[], text?: string) => void;
};
const Ctx = createContext<Nutri | null>(null);
export const NutriProvider = Ctx.Provider;
export const useNutri = () => useContext(Ctx)!;

const useToday = () => {
  const [today, set] = useState(localIso());
  useEffect(() => { const f = () => set(localIso()), t = setInterval(f, 60_000); document.addEventListener("visibilitychange", f); return () => { clearInterval(t); document.removeEventListener("visibilitychange", f); }; }, []);
  return today;
};

export function useNutriState(own: Own, athleteId: string, userId: string): { nutri: Nutri; undo: Undo | null; clearUndo: () => void } {
  const { store, foods, library } = own, today = useToday();
  const v = useSyncExternalStore(store.subscribe, store.snapshot);
  const fv = useSyncExternalStore(foods.subscribe, foods.snapshot);
  useSyncExternalStore(library.subscribe, library.snapshot);
  const [dash, setDash] = useState(0), [undo, setUndo] = useState<Undo | null>(null);
  useEffect(() => subscribeDashboard(() => setDash((n) => n + 1)), []);
  const side = useMemo(() => trainingSide(athleteId, today), [athleteId, today, dash]);
  const base = useMemo(() => {
    const entries = store.all("nutri_entries").filter((e) => !e.deleted), byDay = new Map<string, Entry[]>();
    for (const e of entries) { const l = byDay.get(e.date); if (l) l.push(e); else byDay.set(e.date, [e]); }
    for (const l of byDay.values()) l.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    const coach = store.all("nutri_plans").filter((p) => !p.deleted), settings = store.get("nutri_settings", userId)?.data ?? {};
    return { entries, byDay, totals: totalsByDay(entries), days: new Map(store.all("nutri_days").map((d) => [d.date, d])), plans: withOwnGoals(coach, settings, userId), goalLocked: goalLocked(coach, !!cachedModules(athleteId)?.followed), settings, checkinOn: !!store.get("nutri_settings", userId)?.checkin_on, guide: store.get("nutri_settings", userId)?.coach ?? {} };
  }, [store, v, userId, athleteId]);
  // Sleep and stress are not asked again on the Training side while they are in the daily check-in.
  const off = base.guide.checkin?.off ?? [], covers = base.checkinOn ? [...(off.includes("sleep") ? [] : ["sleep" as const]), ...(off.includes("stress") ? [] : ["stress" as const])] : [];
  useEffect(() => setCovered(athleteId, covers), [athleteId, covers.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const mealPlans = useMemo(() => sortPlans(store.all("nutri_meal_plans").filter((p) => !p.deleted)).map((p) => freshPlan(p, (id) => foods.get(id))), [store, foods, v, fv]);
  const nutri = useMemo((): Nutri => {
    const say = (text: string, undo?: () => void) => setUndo(text ? { text, undo, id: Date.now() + Math.random() } : null); // "" takes it away
    const mealPlan = activePlan(mealPlans, base.settings.mealPlan);
    const remove = (list: Entry[], text?: string) => {
      store.putAll("nutri_entries", list.map((e) => ({ ...e, deleted: true })));
      if (text) say(text, () => store.putAll("nutri_entries", list.map((e) => ({ ...e, deleted: false }))));
    };
    return {
      ...own, athleteId, userId, today, side, entries: base.entries, byDay: base.byDay, settings: base.settings, checkinOn: base.checkinOn, guide: base.guide, goalLocked: base.goalLocked, meals: DEFAULT_MEALS.map((m) => ({ ...m, name: known(m.name) })), mealPlans, mealPlan, say, remove, now: (i) => { const f = i.food_id ? own.foods.get(i.food_id) ?? store.get("nutri_foods", i.food_id) : undefined; return f ? (f.unit === i.unit ? again(foodItem(f), i, f) : i) : i; },
      data: { plans: base.plans, totals: base.totals, days: base.days, weights: side.weights, info: side.info, classLimit: side.classLimit, className: side.className, meet: side.meet },
      add: (items, date, meal, quiet) => {
        const at = Date.now(), rows = items.map((it, i): Entry => ({ ...it, id: uid(), user_id: userId, date, meal, sort: at + i, deleted: false, client_at: 0 }));
        store.putAll("nutri_entries", rows);
        if (!quiet) { const k = Math.round(sum(items).kcal); say(items.length === 1 ? T`${items[0].name} added · ${k} kcal` : T`${items.length} items added · ${k} kcal`, () => remove(rows)); }
        return rows;
      },
      change: (e, patch) => store.put("nutri_entries", { ...e, ...patch }),
    };
  }, [own, athleteId, userId, today, side, base, mealPlans]);
  return { nutri, undo, clearUndo: () => setUndo(null) };
}

export type DayFacts = { type: DayType | null; plan: Plan | null; target: Targets | null };
export function dayFacts(n: Nutri, date: string): DayFacts {
  const plan = planOn(n.data.plans, date), type = dayTypeOn(date, plan, n.data.days.get(date), n.data.info(date));
  return { plan, type, target: targetsOf(plan, type) };
}
/** Breakfast, lunch and dinner are always in the diary; a snack only once something is in it. */
export const isSnack = (id: string) => id.startsWith("snack");
/** Meals to show: those of every day, plus any other that has lines on that day (Pre-workout from the template, Snacks from before). */
export function mealsOf(n: Nutri, list: Entry[]): MealSlot[] {
  const gone = [...new Set(list.map((e) => e.meal))].filter((id) => !n.meals.some((m) => m.id === id));
  return [...n.meals, ...gone.map((id) => ({ id, name: known(slotName(id, n.mealPlans, n.settings.meals) ?? "Other") }))];
}
export const dayName = (iso: string, today: string) => {
  const diff = Math.round((Date.parse(iso) - Date.parse(today)) / 864e5);
  return diff === 0 ? T("Today") : diff === -1 ? T("Yesterday") : diff === 1 ? T("Tomorrow") : upper(new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE, { weekday: "long" }));
};
export { longDate, shortDate } from "../../../lib/nutrition/calc";
