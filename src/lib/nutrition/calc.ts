import { known, LOCALE, T } from "../i18n";
import type { DayRow, DayTotals, DayType, Entry, Food, Item, Nutrients, Plan, Targets } from "./types";

/**
 * All food arithmetic. One rule everywhere: calories come from the label and are never
 * worked back from the macros, totals are added up unrounded, and rounding happens only
 * when a number is shown.
 */

/** A new id. crypto.randomUUID only exists on https pages, so a phone testing over http needs the long way. */
export function uid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const localIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return localIso(d); };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
export const weekdayOf = (iso: string) => new Date(`${iso}T12:00:00`).getDay();
/** First day of the week `iso` falls in; weeks start on the athlete's own weekday. */
export const weekStart = (iso: string, startsOn = 1) => addDays(iso, -((weekdayOf(iso) - startsOn + 7) % 7));
export const range = (from: string, to: string, most = 800) => { const out: string[] = []; for (let d = from; d <= to && out.length < most; d = addDays(d, 1)) out.push(d); return out; };

// EU label factors (Reg. 1169/2011, annex XIV); carbs on an EU label exclude fibre.
export const macroKcal = (n: { protein: number; carbs: number; fat: number; fiber?: number | null }) => 4 * n.protein + 4 * n.carbs + 9 * n.fat + 2 * (n.fiber ?? 0);

export const NUTRIENT_KEYS = ["kcal", "protein", "carbs", "fat", "sat_fat", "sugars", "fiber", "salt"] as const;
export const NUTRIENT_LABEL: Record<(typeof NUTRIENT_KEYS)[number], string> = {
  kcal: T("Energy"), protein: T("Protein"), carbs: T("Carbs"), fat: T("Fat"), sat_fat: T("Saturated fat"), sugars: T("Sugar"), fiber: T("Fiber"), salt: T("Salt"),
};
const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

export const nutrientsOf = (f: Food): Nutrients => {
  const n: Nutrients = { kcal: +f.kcal, protein: +f.protein, carbs: +f.carbs, fat: +f.fat };
  for (const k of ["sat_fat", "sugars", "fiber", "salt"] as const) if (f[k] != null) n[k] = +f[k]!;
  for (const [k, v] of Object.entries(f.micros ?? {})) if (typeof v === "number" && !(k in n)) n[k] = v;
  return n;
};
/** What `amount` of this item holds. */
export function itemNutrients(e: Pick<Item, "nutrients" | "amount" | "basis">, amount = e.amount): Nutrients {
  const f = +amount / +e.basis, out: Nutrients = { ...ZERO };
  for (const [k, v] of Object.entries(e.nutrients)) if (v != null) out[k] = +v * f;
  return out;
}
export function sum(items: Pick<Item, "nutrients" | "amount" | "basis">[]): Nutrients {
  const out: Nutrients = { ...ZERO };
  for (const it of items) for (const [k, v] of Object.entries(itemNutrients(it))) out[k] = (out[k] ?? 0) + (v ?? 0);
  return out;
}
export const totalsByDay = (entries: Entry[]): Map<string, DayTotals> => {
  const by = new Map<string, Entry[]>();
  for (const e of entries) if (!e.deleted) by.set(e.date, [...(by.get(e.date) ?? []), e]);
  return new Map([...by].map(([date, list]) => {
    const s = sum(list);
    return [date, { user_id: list[0].user_id, date, items: list.length, kcal: s.kcal, protein: s.protein, carbs: s.carbs, fat: s.fat, fiber: s.fiber ?? 0 }];
  }));
};

export const foodItem = (f: Food, amount = f.serving_size ? +f.serving_size : 100): Item => ({
  food_id: f.id, recipe_id: null, name: f.name, brand: f.brand, amount, unit: f.unit, basis: 100,
  nutrients: nutrientsOf(f), serving_size: f.serving_size ? +f.serving_size : null, serving_label: f.serving_label,
});
/** The two amounts worth one tap: what it usually comes in, then the most useful other one. */
export function quickAmounts(it: Pick<Item, "unit" | "serving_size" | "serving_label">, pack?: Pick<Food, "package_size" | "package_label">): [string, number][] {
  if (it.unit === "serving") return [[T("1 serving"), 1], [T("2 servings"), 2]];
  const s = it.serving_size ? +it.serving_size : 0, p = pack?.package_size ? +pack.package_size : 0, label = known(it.serving_label || "serving");
  const all: [string, number][] = [...(s ? [[`1 ${label}`, s] as [string, number]] : []), ...(!s && p ? [[T`Whole ${known(pack!.package_label || "pack")}`, p] as [string, number]] : []), [`100 ${it.unit}`, 100], s ? [`2 × ${label}`, s * 2] : [`50 ${it.unit}`, 50]];
  return all.filter(([, v], i) => all.findIndex(([, x]) => x === v) === i).slice(0, 2);
}
/** A recipe goes into the diary per serving, so 1,5 servings is simply amount 1.5. */
export function recipeItem(r: { id: string; name: string; servings: number; items: Item[] }, servings = 1): Item {
  const all = sum(r.items), per: Nutrients = { ...ZERO };
  for (const [k, v] of Object.entries(all)) per[k] = (v ?? 0) / +r.servings;
  return { food_id: null, recipe_id: r.id, name: r.name, brand: "", amount: servings, unit: "serving", basis: 1, nutrients: per, serving_size: null, serving_label: "" };
}

/* ---------------------------------------------------------------- showing numbers --- */
/** "2150": no separator, because the app writes 69,4 kg with a comma. From 10 000 a thin space. */
export const kcalText = (n: number) => { const t = String(Math.round(n)); return t.length > 4 ? t.replace(/\B(?=(\d{3})+$)/g, "\u202f") : t; };
export const gText = (n: number) => String(Math.round(n));
/** One decimal where it matters: 0,4 g salt, 7,5 g fat. */
export const fineText = (n: number) => (Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10).replace(".", ","));
export const kgText = (n: number, digits = 1) => n.toFixed(digits).replace(".", ",");
export const signed = (n: number, digits = 1) => { const t = kgText(Math.abs(n), digits); return /^[0,]+$/.test(t) ? kgText(0, digits) : `${n > 0 ? "+" : "−"}${t}`; };
export const litres = (ml: number) => `${(ml / 1000).toFixed(ml % 1000 === 0 ? 0 : ml % 100 === 0 ? 1 : 2).replace(".", ",")} L`;
/** "2 slices (70 g)", "150 g", "1,5 servings". */
export function amountText(e: Pick<Item, "amount" | "unit" | "serving_size" | "serving_label">): string {
  if (e.unit === "serving") return `${fineText(+e.amount)} ${+e.amount === 1 ? T("serving") : T("servings")}`;
  const plain = `${fineText(+e.amount)} ${e.unit}`;
  if (!e.serving_size || !e.serving_label) return plain;
  const n = Math.round((+e.amount / +e.serving_size) * 100) / 100;
  return n > 0 && Math.abs(n * 2 - Math.round(n * 2)) < 0.01 ? `${fineText(n)} × ${known(e.serving_label)} (${plain})` : plain;
}
/** Read what someone typed: "12,5", "1.250"… Null when it isn't a number. */
export function parseNum(s: string): number | null {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? parseFloat(t) : null;
}

/* ------------------------------------------------------------------------ targets --- */
/** The plan that counts on a date: the last one that started on or before it. */
export function planOn(plans: Plan[], date: string): Plan | null {
  let best: Plan | null = null;
  for (const p of plans) if (!p.deleted && p.valid_from <= date && (!best || p.valid_from > best.valid_from)) best = p;
  return best;
}
export const nextPlan = (plans: Plan[], today: string): Plan | null =>
  plans.filter((p) => !p.deleted && p.valid_from > today).sort((a, b) => a.valid_from.localeCompare(b.valid_from))[0] ?? null;

/** What the training side knows about a day. `trains` null = no program there. */
export type DayInfo = { trains: boolean | null; meet: boolean };
export function dayTypeOn(date: string, plan: Plan | null, day: Pick<DayRow, "day_type"> | undefined, info: DayInfo): DayType | null {
  if (day?.day_type) return day.day_type;
  if (info.meet) return "meet";
  const wd = weekdayOf(date), own = plan?.schedule?.training;
  const trains = own ? own.includes(wd) : info.trains;
  if (trains == null) return null;
  return !trains ? "rest" : plan?.schedule?.heavy?.includes(wd) ? "heavy" : "training";
}
export function targetsOf(plan: Plan | null, type: DayType | null): Targets | null {
  if (!plan) return null;
  const t = plan.targets, order: Record<DayType, DayType[]> = { meet: ["meet", "heavy", "training"], heavy: ["heavy", "training"], training: ["training"], rest: ["rest"] };
  for (const k of type ? order[type] : []) if (t[k]) return t[k]!;
  return t.base;
}
export const splitsDays = (p: Plan | null) => !!p && (["training", "heavy", "rest", "meet"] as DayType[]).some((k) => p.targets[k]);

/** Carbs fill what protein and fat leave open, so a target's calories always match its macros. */
export const carbsFor = (kcal: number, protein: number, fat: number) => Math.max(0, Math.round((kcal - 4 * protein - 9 * fat) / 4));
export const targetKcal = (t: Pick<Targets, "protein" | "carbs" | "fat">) => 4 * t.protein + 4 * t.carbs + 9 * t.fat;

export const longDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: iso.slice(0, 4) === localIso().slice(0, 4) ? undefined : "numeric" });
export const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" });
export const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
