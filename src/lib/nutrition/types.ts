/** Shapes of the Nutrition module. Field names equal the columns of 0021_nutrition.sql. */

/** Per `basis` of a food: 100 g / 100 ml, or one serving of a recipe. */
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
  deleted: boolean;
};
/** What goes into the diary, a recipe or a saved meal, before it has a place. */
export type Item = Pick<Entry, "food_id" | "recipe_id" | "name" | "brand" | "amount" | "unit" | "basis" | "nutrients" | "serving_size" | "serving_label">;

export type DayType = "training" | "heavy" | "rest" | "meet";
export const DAY_TYPE_LABEL: Record<DayType, string> = { training: "Training day", heavy: "Heavy day", rest: "Rest day", meet: "Meet day" };

export type CheckinField = "sleep_hours" | "sleep" | "energy" | "hunger" | "stress" | "recovery" | "wellbeing" | "steps" | "cardio_min" | "resting_hr" | "bp_sys" | "bp_dia";
export type Checkin = Partial<Record<CheckinField, number>>;
export type DayRow = Row & { user_id: string; date: string; water_ml: number; day_type: DayType | null; checkin: Checkin };

export type Recipe = Row & {
  id: string; user_id: string; kind: "recipe" | "meal"; name: string; servings: number;
  items: Item[]; steps: string; image: string | null; deleted: boolean;
};

export type Phase = "maintain" | "gain" | "lose" | "recomp" | "prep" | "offseason";
export const PHASES: [Phase, string][] = [
  ["maintain", "Maintenance"], ["gain", "Weight gain"], ["lose", "Weight loss"],
  ["recomp", "Recomposition"], ["prep", "Meet prep"], ["offseason", "Offseason"],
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
};

export type MealSlot = { id: string; name: string };
export type SettingsData = {
  meals?: MealSlot[];
  checkin?: CheckinField[];
  favorites?: string[]; // food ids
  startedAt?: string; // when the athlete read what is stored and who sees it
};
export type Settings = Row & { user_id: string; data: SettingsData };

export type DayTotals = { user_id: string; date: string; items: number; kcal: number; protein: number; carbs: number; fat: number; fiber: number };

export const DEFAULT_MEALS: MealSlot[] = [
  { id: "breakfast", name: "Breakfast" }, { id: "lunch", name: "Lunch" }, { id: "dinner", name: "Dinner" }, { id: "snacks", name: "Snacks" },
];
export const DEFAULT_CHECKIN: CheckinField[] = ["sleep_hours", "sleep", "energy", "hunger", "stress", "recovery"];
