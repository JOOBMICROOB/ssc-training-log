import { T, known } from "../i18n";
import type { Guide, GuideItem, Supplement } from "./types";

/** Guidelines the coach writes per athlete. Nothing here has a built-in amount: empty = not shown. */
export const RANGE = 0.15;
/** The recommended range around a target: 15% either side. */
export const rangeOf = (target: number): [number, number] => [Math.round(target * (1 - RANGE)), Math.round(target * (1 + RANGE))];

/** `is`: at least or at most one amount, never a range. `one`: no upper amount. `anytime`: no field for when. */
export type GuideRow = { key: string; title: string; hint?: string; unit: "g" | "ml"; per?: boolean; is?: "min" | "max"; one?: boolean; anytime?: boolean };
/** `block`: the rows belong together and are shown or hidden as one. */
export type GuideGroup = { title: string; rows: GuideRow[]; block?: boolean };
export type GuidePart = "rpe" | "hydration" | "food";
export const GUIDE: Record<GuidePart, GuideGroup[]> = {
  rpe: [{ title: "", rows: [{ key: "rpe8", title: "RPE 8 training", unit: "g", one: true, anytime: true }, { key: "rpe9", title: "RPE 9 training", unit: "g", one: true, anytime: true }] }],
  hydration: [{ title: "", rows: [
    { key: "daily", title: T("General hydration"), unit: "ml", per: true, anytime: true }, { key: "pre", title: T("Pre-workout hydration"), unit: "ml", per: true, anytime: true },
    { key: "strength", title: T("Intra-workout hydration, strength"), unit: "ml", per: true, anytime: true }, { key: "endurance", title: T("Intra-workout hydration, endurance"), unit: "ml", per: true, anytime: true },
  ] }],
  food: [
    { title: T("Minimum fiber intake"), rows: [{ key: "fiberTraining", title: T("Training day"), unit: "g", is: "min" }, { key: "fiberRest", title: T("Rest day"), unit: "g", is: "min" }] },
    { title: T("Pre-workout nutrition"), rows: [{ key: "preSnack", title: T("Pre-workout snack"), hint: T("Carbohydrates, something small"), unit: "g" }, { key: "preMeal", title: T("Pre-workout meal"), hint: T("Carbohydrates, a full meal"), unit: "g" }] },
    { title: T("Post-workout nutrition"), block: true, rows: [{ key: "postCarbs", title: T("Minimum carbohydrates"), unit: "g", is: "min" }, { key: "postProtein", title: T("Minimum protein"), unit: "g", is: "min" }, { key: "postFat", title: T("Maximum fat"), unit: "g", is: "max" }] },
  ],
};
export const LIMIT_TEXT = { min: T("Reach this or more"), max: T("Stay at or under this") } as const;
/** Something from before with a field that is gone now: when it was for moves to the instructions; an upper amount next to a minimum goes, that was the point. */
export function folded(i: GuideItem, r: GuideRow): GuideItem {
  const out: GuideItem = { ...i }, single = !!r.is || !!r.one, when = i.timing?.trim();
  if ((!single || i.to == null) && !(r.anytime && when)) return i;
  if (single && i.to != null) { delete out.to; out.from = r.is === "max" ? i.to : i.from ?? i.to; }
  if (r.anytime && when) { delete out.timing; out.note = [`${when.replace(/[.!]$/, "")}.`, i.note?.trim()].filter(Boolean).join(" "); }
  return out;
}
export const PER = ["a day", "an hour", "a session"];
export const UNITS = ["g", "mg", "µg", "g/kg", "mg/kg", "IU", "ml", "capsules", "tablets", "scoops", "drops"];
export const FREQUENCIES = ["Every day", "Training days", "Rest days", "Before heavy sessions", "Competition day", "As needed"];

export const hasItem = (i?: GuideItem | null) => !!i && (i.from != null || i.to != null || !!i.timing?.trim() || !!i.note?.trim());
/** The rows of a part that the coach filled in, per group; `hidden` also gives what the athlete doesn't get to see. */
export const shownRows = (g: Guide, part: GuidePart, hidden = false): GuideGroup[] => GUIDE[part].map((x) => ({ ...x, rows: x.rows.filter((r) => { const i = g[part]?.[r.key]; return hasItem(i) && (hidden || !i!.hide); }) })).filter((x) => x.rows.length > 0);

const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
/** "40 g", "500 – 750 ml an hour"; from a litre up in litres. Empty when there is no amount. */
export function guideAmount(i: GuideItem | undefined, unit: "g" | "ml"): string {
  const l = [i?.from, i?.to].filter((x): x is number => x != null);
  if (!l.length) return "";
  const big = unit === "ml" && Math.min(...l) >= 1000;
  return `${[...new Set(l)].map((n) => num(big ? n / 1000 : n)).join(" – ")} ${big ? "L" : unit}${i!.per ? ` ${known(i!.per)}` : ""}`;
}
/** "5 g", or "3 – 6 mg/kg" when the coach chose a range for this one. */
export function doseText(s: Supplement): string {
  if (s.dose == null) return "";
  if (s.range && s.dose_to != null && s.dose_to !== s.dose) return `${[s.dose, s.dose_to].sort((a, b) => a - b).map(num).join(" – ")} ${s.unit}`;
  return `${num(s.dose)} ${s.dose === 1 ? s.unit.replace(/(capsule|tablet|scoop|drop)s$/, "$1") : s.unit}`;
}
export const badDose = (n: number | null | undefined) => n != null && !(n > 0 && n <= 100000);
/** A range needs both ends; a fixed dose may stay empty. */
export const doseReady = (s: Supplement) => !badDose(s.dose) && (!s.range || (s.dose != null && s.dose_to != null && !badDose(s.dose_to) && s.dose !== s.dose_to));

/** What the editor hands over: trimmed, without what is empty, amounts in the right order. */
export function cleanItems(o: Record<string, GuideItem>): Record<string, GuideItem> {
  return Object.fromEntries(Object.entries(o).filter(([, i]) => hasItem(i) || i.hide).map(([k, i]) => {
    const [a, b] = i.from != null && i.to != null && i.from > i.to ? [i.to, i.from] : [i.from, i.to], out: GuideItem = {};
    if (a != null) out.from = a;
    if (b != null) out.to = b;
    if (i.per && (a != null || b != null)) out.per = i.per;
    if (i.timing?.trim()) out.timing = i.timing.trim();
    if (i.note?.trim()) out.note = i.note.trim();
    if (i.hide) out.hide = true;
    return [k, out];
  }));
}
export const oddAmount = (n: number | null | undefined, unit: "g" | "ml") => n != null && !(n >= 0 && n <= (unit === "ml" ? 20000 : 1000));
