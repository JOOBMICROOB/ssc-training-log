/** Shapes of the Nutrition module. Field names equal the columns of 0021_nutrition.sql. */

/** Per `basis` of a food: 100 g / 100 ml, or one serving of a recipe. */
import { T } from "../i18n";
import type { Topic } from "../program/externals";

export type Nutrients = {
  kcal: number; protein: number; carbs: number; fat: number;
  sat_fat?: number; sugars?: number; fiber?: number; salt?: number;
  [micro: string]: number | undefined;
};
export type Unit = "g" | "ml" | "serving";
type Row = { client_at: number; updated_at?: string };

export type Food = Row & {
  id: string;
  owner: string | null; // null = our own database, else the athlete who made it
  name: string; brand: string; barcode: string | null; other_barcodes?: string[]; // other sizes and editions of the same product (0022)
  category: string; image: string | null;
  unit: "g" | "ml";
  package_size: number | null; package_label: string;
  serving_size: number | null; serving_label: string;
  kcal: number; protein: number; carbs: number; fat: number;
  sat_fat: number | null; sugars: number | null; fiber: number | null; salt: number | null;
  micros: Record<string, number>;
  source: string; is_test: boolean; archived: boolean;
};

export type Entry = Row & {
  id: string; user_id: string; date: string; meal: string; sort: number;
  food_id: string | null; recipe_id: string | null;
  name: string; brand: string;
  amount: number; unit: Unit; basis: number;
  nutrients: Nutrients;
  serving_size: number | null; serving_label: string;
  plan_meal?: string | null; // the meal of a meal plan it came from (0023)
  deleted: boolean;
};
/** What goes into the diary, a recipe or a saved meal, before it has a place. */
export type Item = Pick<Entry, "food_id" | "recipe_id" | "name" | "brand" | "amount" | "unit" | "basis" | "nutrients" | "serving_size" | "serving_label" | "plan_meal">;

export type DayType = "training" | "heavy" | "rest" | "meet";
export const DAY_TYPE_LABEL: Record<DayType, string> = { training: T("Training day"), heavy: T("Heavy day"), rest: T("Rest day"), meet: T("Meet day") };

export type CheckinField =
  | "evening_kg" | "supp" | "strength" | "endurance" | "steps" | "cardio_min" | "cardio_kcal" | "sleep_hours" | "sleep" | "hrv" | "recovery" | "stress" | "hunger" | "cravings" | "mood"
  | "energy" | "wellbeing" | "resting_hr" | "bp_sys" | "bp_dia"; // asked before; old answers still show
/** The answers of a day. `supp_note` is the only one in words: which supplements were missed. */
/** `why_…` = the athlete's own words with an answer that stands out (needsWhy in checkin.ts). */
export type WhyKey = `why_${CheckinField}`;
export type Checkin = Partial<Record<CheckinField, number>> & { supp_note?: string } & Partial<Record<WhyKey, string>>;
export type DayRow = Row & { user_id: string; date: string; water_ml: number; day_type: DayType | null; checkin: Checkin };

export type Activity = "running" | "cycling" | "swimming" | "walking" | "rowing" | "other";
export const ACTIVITIES: [Activity, string][] = [["running", T("Running")], ["cycling", T("Cycling")], ["swimming", T("Swimming")], ["walking", T("Walking")], ["rowing", T("Rowing")], ["other", T("Other")]];
type SessionRow = Row & { id: string; user_id: string; date: string; sort: number; deleted: boolean };
export type Endurance = SessionRow & { kind: "endurance"; activity: Activity; minutes: number; speed_kmh: number | null; heart_rate: number | null; kcal: number | null };
export type SweatTest = SessionRow & { kind: "sweat"; training: "strength" | "endurance"; kg_before: number; kg_after: number; fluid_ml: number };
export type Session = Endurance | SweatTest;

/** One meal of a meal plan. `slot` = the diary meal it belongs to; empty = a moment of its own (Pre-workout). */
export type PlanMeal = { id: string; name: string; slot: string; items: Item[]; note?: string; options?: PlanOption[] }; // the meal itself is option 1
/** Another way to eat the same meal. */
export type PlanOption = { id: string; items: Item[]; note?: string };
/** One version of the template: Standard, Training Day, Rest Day… The daily targets are in Plan. */
export type MealPlan = Row & { id: string; user_id: string; name: string; note: string; sort: number; meals: PlanMeal[]; deleted: boolean };

export type Recipe = Row & {
  id: string; user_id: string; kind: "recipe" | "meal"; name: string; servings: number;
  items: Item[]; steps: string; image: string | null; deleted: boolean;
};

/** A recipe the coaches made for everyone (0024). */
export type LibraryRecipe = Row & { id: string; name: string; category: string; servings: number; minutes: number | null; items: Item[]; steps: string; image: string | null; archived: boolean };
export const RECIPE_KINDS = ["Breakfast", "Lunch", "Dinner", "Snack", "Pre-workout", "Post-workout"];

/** One guideline of the coach: an amount or a range, when, and in words. */
export type GuideItem = { from?: number; to?: number; per?: string; timing?: string; note?: string; /** the coach keeps it, the athlete doesn't see it */ hide?: boolean };
export type Supplement = { id: string; name: string; dose: number | null; /** a dose from … to …, only when the coach chose a range for this one */ range?: boolean; dose_to?: number | null; unit: string; timing: string; frequency: string; note: string };
/** What the coach set for one athlete, on the athlete's settings row (0024). The athlete can only read it. */
export type Guide = { rpe?: Record<string, GuideItem>; hydration?: Record<string, GuideItem>; food?: Record<string, GuideItem>; supplements?: Supplement[]; checkin?: { off?: CheckinField[]; /** weekday of the weekly check-in, 0 = Sunday, and since when it is that day */ day?: number | null; since?: string } };

export type Phase = "maintain" | "gain" | "lose" | "recomp" | "prep" | "offseason";
export const PHASES: [Phase, string][] = [
  ["maintain", T("Maintenance")], ["gain", T("Weight gain")], ["lose", T("Weight loss")],
  ["recomp", T("Recomposition")], ["prep", T("Meet prep")], ["offseason", T("Offseason")],
];
export const phaseLabel = (p: Phase) => PHASES.find(([k]) => k === p)?.[1] ?? p;

export type Targets = { kcal: number; protein: number; carbs: number; fat: number; water: number };
export type PlanTargets = { base: Targets } & Partial<Record<DayType, Targets>>;
export type Plan = Row & {
  id: string; user_id: string; valid_from: string; phase: Phase; label: string;
  targets: PlanTargets;
  schedule: { training?: number[]; heavy?: number[] }; // weekdays, 0 = Sunday; no `training` = follow the training program
  goal: { kg?: number; by?: string; rate?: number }; // rate = % of bodyweight per week, negative = down
  message: string; deleted: boolean;
};

export type Note = Row & {
  id: string; user_id: string; author: string; author_name: string; from_athlete: boolean;
  kind: "message" | "private"; text: string; created_at: string; seen_at: string | null; deleted: boolean;
  week?: string | null; // a note for this week (its first day) instead of a loose message
};

export type MealSlot = { id: string; name: string };
/** What the athlete set for themselves, from which day; `set` = the day it was saved (goal.ts). */
export type OwnGoal = { from: string; set: string; kcal: number; protein: number; carbs: number; fat: number };
export type SettingsData = {
  goals?: OwnGoal[]; waterGoal?: number; // only count without a coach's plan
  meals?: MealSlot[]; // no longer set; only names old lines
  mealPlan?: string; // the version of the template the athlete follows now
  options?: Record<string, string>; // meal of the template → the option picked for it
  favorites?: string[]; // food ids
  weeks?: Record<string, { at: string; note?: string; topics?: Topic[] }>; // the weekly check-ins that were sent, by the day they were due (weekly.ts)
  startedAt?: string; // when the athlete read what is stored and who sees it
};
export type Settings = Row & { user_id: string; data: SettingsData; checkin_on?: boolean; coach?: Guide }; // checkin_on and coach: only the coach can change them

export type DayTotals = { user_id: string; date: string; items: number; kcal: number; protein: number; carbs: number; fat: number; fiber: number };

export const DEFAULT_MEALS: MealSlot[] = [
  { id: "breakfast", name: "Breakfast" }, { id: "snack_am", name: "Morning Snack" }, { id: "lunch", name: "Lunch" }, { id: "snack_pm", name: "Afternoon Snack" }, { id: "snack_pre", name: "Pre-Workout Snack" }, { id: "dinner", name: "Dinner" }, { id: "snack_late", name: "Late Evening Snack" },
];
/** No longer offered; what was logged there still shows on its day. */
export const OLD_MEALS: MealSlot[] = [{ id: "snacks", name: "Snacks" }];
