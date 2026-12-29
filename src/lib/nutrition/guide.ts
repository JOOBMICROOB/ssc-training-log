import type { Guide, GuideItem, Supplement } from "./types";

/** Guidelines the coach writes per athlete. Nothing here has a built-in amount: empty = not shown. */
export const RANGE = 0.15;
/** The recommended range around a target: 15% either side. */
export const rangeOf = (target: number): [number, number] => [Math.round(target * (1 - RANGE)), Math.round(target * (1 + RANGE))];

export type GuideRow = { key: string; title: string; hint?: string; unit: "g" | "ml"; per?: boolean };
export type GuideGroup = { title: string; rows: GuideRow[] };
export type GuidePart = "rpe" | "hydration" | "food";
export const GUIDE: Record<GuidePart, GuideGroup[]> = {
  rpe: [{ title: "", rows: [{ key: "rpe8", title: "RPE 8 training", hint: "About 2 reps left in your top sets", unit: "g" }, { key: "rpe9", title: "RPE 9 training", hint: "About 1 rep left in your top sets", unit: "g" }] }],
  hydration: [{ title: "", rows: [
    { key: "daily", title: "General daily hydration", unit: "ml", per: true }, { key: "pre", title: "Pre-workout", unit: "ml", per: true },
    { key: "strength", title: "Intra-workout, strength training", unit: "ml", per: true }, { key: "endurance", title: "Intra-workout, endurance training", unit: "ml", per: true },
  ] }],
  food: [
    { title: "Fiber", rows: [{ key: "fiberTraining", title: "Training day", unit: "g" }, { key: "fiberRest", title: "Rest day", unit: "g" }] },
    { title: "Pre-workout nutrition", rows: [{ key: "preSnack", title: "Carbohydrate snack", hint: "Something small", unit: "g" }, { key: "preMeal", title: "Carbohydrate meal", hint: "A full meal", unit: "g" }] },
    { title: "Post-workout nutrition", rows: [{ key: "postCarbs", title: "Carbohydrates", unit: "g" }, { key: "postProtein", title: "Protein", unit: "g" }] },
  ],
};
export const PER = ["a day", "an hour", "a session"];
export const UNITS = ["g", "mg", "µg", "IU", "ml", "capsules", "tablets", "scoops", "drops"];
export const FREQUENCIES = ["Every day", "Training days", "Rest days", "Before heavy sessions", "Competition day", "As needed"];

export const hasItem = (i?: GuideItem | null) => !!i && (i.from != null || i.to != null || !!i.timing?.trim() || !!i.note?.trim());
/** The rows of a part that the coach filled in, per group. */
export const shownRows = (g: Guide, part: GuidePart): GuideGroup[] => GUIDE[part].map((x) => ({ ...x, rows: x.rows.filter((r) => hasItem(g[part]?.[r.key])) })).filter((x) => x.rows.length > 0);

const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
/** "40 g", "500 – 750 ml an hour"; from a litre up in litres. Empty when there is no amount. */
export function guideAmount(i: GuideItem | undefined, unit: "g" | "ml"): string {
  const l = [i?.from, i?.to].filter((x): x is number => x != null);
  if (!l.length) return "";
  const big = unit === "ml" && Math.min(...l) >= 1000;
  return `${[...new Set(l)].map((n) => num(big ? n / 1000 : n)).join(" – ")} ${big ? "L" : unit}${i!.per ? ` ${i!.per}` : ""}`;
}
export const doseText = (s: Supplement) => (s.dose == null ? "" : `${num(s.dose)} ${s.dose === 1 ? s.unit.replace(/(capsule|tablet|scoop|drop)s$/, "$1") : s.unit}`);

/** What the editor hands over: trimmed, without what is empty, amounts in the right order. */
export function cleanItems(o: Record<string, GuideItem>): Record<string, GuideItem> {
  return Object.fromEntries(Object.entries(o).filter(([, i]) => hasItem(i)).map(([k, i]) => {
    const [a, b] = i.from != null && i.to != null && i.from > i.to ? [i.to, i.from] : [i.from, i.to], out: GuideItem = {};
    if (a != null) out.from = a;
    if (b != null) out.to = b;
    if (i.per && (a != null || b != null)) out.per = i.per;
    if (i.timing?.trim()) out.timing = i.timing.trim();
    if (i.note?.trim()) out.note = i.note.trim();
    return [k, out];
  }));
}
export const oddAmount = (n: number | null | undefined, unit: "g" | "ml") => n != null && !(n >= 0 && n <= (unit === "ml" ? 20000 : 1000));
