import { T } from "../../../lib/i18n";
import { TOPICS } from "../../../lib/program/externals";
import { fineText, kcalText, kgText } from "../../../lib/nutrition/calc";
import { ACTIVITIES, type Activity, type Checkin, type CheckinField, type WhyKey } from "../../../lib/nutrition/types";

/** The questions of the daily check-in. `scale` = five answers, stored as 1 to 5. */
type Field = { name: string; short?: string; scale?: readonly string[]; pick?: "list" | "row"; unit?: string; min?: number; max?: number; whole?: boolean };
const LEVEL = [T("Very low"), T("Low"), T("Moderate"), T("High"), T("Very high")] as const, QUALITY = [T("Very poor"), T("Poor"), T("Average"), T("Good"), T("Very good")] as const, MOOD = [T("Very poor"), T("Poor"), T("Neutral"), T("Good"), T("Very good")] as const;
export const SUPP = [T("No"), T("Partly"), T("Yes")] as const; // stored as 1 to 3

export const CHECKIN: Record<CheckinField, Field> = {
  evening_kg: { name: T("Evening body weight"), short: T("Evening weight"), unit: "kg", min: 30, max: 300 },
  supp: { name: T("Supplements") },
  strength: { name: T("Strength performance feeling"), short: T("Strength feeling"), scale: QUALITY, pick: "row" },
  endurance: { name: T("Endurance performance feeling"), short: T("Endurance feeling"), scale: QUALITY, pick: "row" },
  steps: { name: T("Daily steps"), short: T("Steps"), max: 100000, whole: true },
  cardio_min: { name: T("Cardio duration"), short: T("Extra cardio"), unit: "min", max: 1440 },
  cardio_kcal: { name: T("Estimated energy expenditure"), short: T("Extra cardio, kcal"), unit: "kcal", max: 10000, whole: true },
  sleep_hours: { name: T("Sleep duration"), unit: T("hours"), max: 24 },
  sleep: { name: T("Sleep quality"), scale: QUALITY, pick: "list" },
  hrv: { name: "HRV", unit: "ms", min: 1, max: 300 },
  recovery: { name: T("Recovery"), scale: QUALITY, pick: "row" },
  stress: { name: T("Stress"), scale: LEVEL, pick: "list" },
  hunger: { name: T("Hunger"), scale: LEVEL, pick: "list" },
  cravings: { name: T("Cravings"), scale: LEVEL, pick: "list" },
  mood: { name: T("Mood"), scale: MOOD, pick: "list" },
  wellbeing: { name: T("How you feel"), scale: QUALITY, pick: "row" },
  // No longer asked; answers from before still show.
  energy: { name: T("Energy"), scale: LEVEL }, resting_hr: { name: T("Resting heart rate"), unit: "bpm" }, bp_sys: { name: T("Blood pressure, upper"), unit: "mmHg" }, bp_dia: { name: T("Blood pressure, lower"), unit: "mmHg" },
};
export const GROUPS: { title: string; sub?: string; fields: CheckinField[] }[] = [
  { title: T("Overall"), fields: ["wellbeing"] },
  { title: T("Body"), fields: ["evening_kg"] },
  { title: T("Supplements"), fields: ["supp"] },
  { title: T("Training"), fields: ["strength", "endurance"] },
  { title: T("Sleep and recovery"), fields: ["sleep_hours", "hrv", "sleep", "recovery"] },
  { title: T("Mind and appetite"), fields: ["stress", "hunger", "cravings", "mood"] },
  { title: T("Steps"), fields: ["steps"] },
  { title: T("Additional cardio"), sub: T("Only what you did on top of your plan."), fields: ["cardio_min", "cardio_kcal"] },
];
export const ASKED = GROUPS.flatMap((g) => g.fields);
/** Asked, but a day without them is still complete: they only count on days it happened. */
const EXTRA: CheckinField[] = ["strength", "endurance", "cardio_min", "cardio_kcal"];
/** The questions this athlete gets: the coach can leave some out. */
export const askedOf = (off: CheckinField[] = []) => ASKED.filter((f) => !off.includes(f));
/**
 * An answer that stands out asks for a few words: 1 or 2 of 5, or six hours of sleep or less. For stress, hunger and cravings a
 * high number is the hard side (1 = very low stress), so there it is 4 or 5.
 */
export const HARD_WHEN_HIGH: CheckinField[] = ["stress", "hunger", "cravings"];
export const SHORT_SLEEP = 6, WHY_MAX = 240;
export const needsWhy = (f: CheckinField, v: number | null | undefined): boolean => v != null && (f === "sleep_hours" ? v <= SHORT_SLEEP : !!CHECKIN[f].scale && f !== "energy" && (HARD_WHEN_HIGH.includes(f) ? v >= 4 : v <= 2));
/** The same topics as the weekly check-in of Training: tapped, so it takes a second; words only when the athlete wants to. */
const REASONS = [...TOPICS.map((t) => t.name), "Hard training", "Something else"];
const SELF: Partial<Record<CheckinField, string>> = { sleep: "Sleep", sleep_hours: "Sleep", stress: "Stress", hunger: "Food or weight", cravings: "Food or weight" };
export const reasonsFor = (f: CheckinField) => REASONS.filter((r) => r !== SELF[f]);
export const WHY_NOTE = 120;
/** Kept as one line: "Stress, travel: late flight". */
export const whyText = (picked: string[], note: string): string => { const t = REASONS.filter((r) => picked.includes(r)).join(", ").toLowerCase(), n = note.replace(/\s+/g, " ").trim(); return `${t.charAt(0).toUpperCase()}${t.slice(1)}${t && n ? ": " : ""}${n}`.slice(0, WHY_MAX); };
/** The same line in the language of the app; what is stored stays English. */
export const whyShown = (text: string): string => { const { picked, note } = whyParts(text), t = picked.map((r) => T(r)).join(", ").toLowerCase(); return picked.length ? `${t.charAt(0).toUpperCase()}${t.slice(1)}${note ? `: ${note}` : ""}` : text; };
export function whyParts(text: string): { picked: string[]; note: string } {
  const at = text.indexOf(": "), head = (at < 0 ? text : text.slice(0, at)).split(", ").map((x) => REASONS.find((r) => r.toLowerCase() === x.toLowerCase()));
  return head.every((x): x is string => !!x) ? { picked: head, note: at < 0 ? "" : text.slice(at + 2) } : { picked: [], note: text };
}
export const whyKey = (f: CheckinField): WhyKey => `why_${f}`;
export const whyAsk = (f: CheckinField): string => (f === "sleep_hours" ? T`You reported ${SHORT_SLEEP} hours of sleep or less. What affected your sleep?` : HARD_WHEN_HIGH.includes(f) ? T("You selected a high rating. What plays a part?") : T("You selected a low rating. What plays a part?"));
/** The first answer that still needs words. What was saved before this was asked stays fine as long as it isn't changed. */
export const missingWhy = (asked: CheckinField[], v: Partial<Record<CheckinField, number | null>> & Partial<Record<WhyKey, string | null>>, had: Checkin): CheckinField | undefined => asked.find((f) => needsWhy(f, v[f]) && !v[whyKey(f)]?.trim() && !(had[f] === v[f] && !had[whyKey(f)]));
export type CheckinStatus = { state: "done" | "part" | "none" | "off"; filled: number; of: number };
export const STATUS_TEXT: Record<CheckinStatus["state"], string> = { done: T("Completed"), part: T("Incomplete"), none: T("Not Completed"), off: T("Unavailable") };
/** How far the check-in of a day is, counted over the questions this athlete gets. */
export function checkinStatus(on: boolean, c: Checkin, off?: CheckinField[]): CheckinStatus {
  const asked = askedOf(off), must = asked.filter((f) => !EXTRA.includes(f)), list = must.length ? must : asked, filled = list.filter((f) => c[f] != null).length, any = asked.some((f) => c[f] != null);
  return { state: !on || !asked.length ? "off" : filled === list.length ? "done" : any ? "part" : "none", filled, of: list.length };
}
export const inRange = (f: CheckinField, v: number | null | undefined) => v == null || (v >= (CHECKIN[f].min ?? 0) && v <= (CHECKIN[f].max ?? Infinity));

/** One answer, short enough for a table. */
export const answerText = (f: CheckinField, v: number) => (f === "supp" ? SUPP[v - 1] ?? "" : f === "evening_kg" ? kgText(v) : v > 999 ? kcalText(v) : fineText(v));
/** An average over some days. */
export const averageText = (f: CheckinField, v: number) => (f === "supp" ? `${Math.round(((v - 1) / 2) * 100)}%` : CHECKIN[f].scale ? `${kgText(v)} / 5` : `${v > 999 ? kcalText(v) : kgText(v)}${CHECKIN[f].unit ? ` ${CHECKIN[f].unit}` : ""}`);
export const activityName = (a: Activity) => ACTIVITIES.find(([k]) => k === a)?.[1] ?? T("Other");
