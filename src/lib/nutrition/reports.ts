import { T } from "../i18n";
import { foodErrors, type FoodDraft } from "./foods";
import type { Food } from "./types";
import type { Sb } from "./store";

/**
 * "These values aren't right" (0035): an athlete says what the label says. Nothing changes until a coach agrees; then the
 * suggestion becomes the product, for everyone. What the product has now is read by the database, never taken from the phone.
 */
export const VALUES = [["kcal", T("Calories"), "kcal"], ["protein", T("Protein"), "g"], ["carbs", T("Carbs"), "g"], ["fat", T("Fat"), "g"], ["sat_fat", T("Saturated fat"), "g"], ["sugars", T("Sugar"), "g"], ["fiber", T("Fiber"), "g"], ["salt", T("Salt"), "g"]] as const;
export type Value = (typeof VALUES)[number][0];
export type Values = Partial<Record<Value, number | null>>;
export type Report = { id: string; food_id: string; who: string | null; name: string; brand: string; unit: "g" | "ml"; was: Values; val: Values; note: string; at: string; /** the product of the big list, when it isn't ours */ big: Record<string, unknown> | null };

const same = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? a == b : Math.abs(+a - +b) < 0.005);
/** Only what is different. */
export const changesIn = (was: Values, val: Values) => VALUES.filter(([k]) => k in val && val[k] != null && !same(was[k], val[k])).map(([k, label, unit]) => ({ k, label, unit, was: was[k] == null ? null : +was[k]!, now: +val[k]! }));
export const valuesOf = (f: Pick<Food, Value>): Values => Object.fromEntries(VALUES.map(([k]) => [k, f[k] == null ? null : +f[k]!]));
/** What is wrong with a suggestion, in words; null when it can go. */
export function reportProblem(f: Food, val: Values, note: string): string | null {
  const d = { ...f, name: "x", barcode: null, other_barcodes: [], package_size: null, serving_size: null, ...Object.fromEntries(VALUES.map(([k]) => [k, val[k] ?? (k === "kcal" || k === "protein" || k === "carbs" || k === "fat" ? NaN : null)])) } as FoodDraft;
  return foodErrors(d)[0] ?? (!changesIn(valuesOf(f), val).length && !note.trim() ? T("Change the value that is wrong, or write what is wrong.") : null);
}
/** Null when it was sent, otherwise what to say. */
export async function sendReport(sb: Sb, f: Food, val: Values, note: string): Promise<string | null> {
  const only = Object.fromEntries(changesIn(valuesOf(f), val).map((c) => [c.k, c.now]));
  try {
    const { error } = await sb.rpc("nutri_report_food", { food: f.id, val: only, note: note.trim() }); if (!error) return null;
    return error.code === "PGRST202" ? T("Reporting isn't switched on yet.") : /too many/.test(error.message) ? T("That's a lot of reports for one day. Try again tomorrow.") : /unknown product/.test(error.message) ? T("This product isn't in our list yet, so it can't be reported.") : /fetch|network|load failed|abort|time/i.test(error.message) ? T("No internet. Your report wasn't sent, try again in a moment.") : T("That didn't work. Try again in a moment.");
  } catch { return T("No internet. Your report wasn't sent, try again in a moment."); }
}
