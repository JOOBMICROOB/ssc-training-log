import { addDays, range, weekStart } from "../../../lib/nutrition/calc";
import { RANGE } from "../../../lib/nutrition/guide";
import { logState, report, targetOn, typeOn, type AthleteData, type Report } from "../../../lib/nutrition/insights";
import type { CheckinField, DayType, Endurance, Guide, SettingsData, Targets } from "../../../lib/nutrition/types";
import type { TrainingBlock } from "../../../lib/nutrition/weight";
import { HARD_WHEN_HIGH, CHECKIN } from "../../athlete/nutrition/checkin";

/**
 * The recap: a week of an athlete in days next to each other, like the program of Training. Only reads. One colour means one
 * thing: how close a value is to what the coach set, with the same range the athlete sees around the targets (guide.ts). A day
 * that is still going on, or clearly half logged, gets no colour: it says nothing about the plan.
 */
export type Mark = "good" | "near" | "off";
const TWICE = RANGE * 2;
/** Inside the range, just outside it, or further away. */
export function against(value: number, target: number | null | undefined): Mark | null {
  if (!target) return null;
  const away = Math.abs(value - target) / target - 1e-9;
  return away <= RANGE ? "good" : away <= TWICE ? "near" : "off";
}
/** For what has no upper end: water, fiber. */
export const atLeast = (value: number, target: number | null | undefined): Mark | null => (!target ? null : value >= target ? "good" : against(value, target));
/** An answer of the check-in: the easy side, the hard side, or neither. The middle gets no colour. */
export function answerMark(f: CheckinField, v: number): Mark | null {
  if (f === "supp") return v >= 3 ? "good" : v === 2 ? "near" : "off";
  if (f === "sleep_hours") return v >= 7 ? "good" : v <= 5 ? "off" : v <= 6 ? "near" : null;
  if (!CHECKIN[f].scale) return null;
  const good = HARD_WHEN_HIGH.includes(f) ? 6 - v : v;
  return good >= 4 ? "good" : good === 3 ? null : good === 2 ? "near" : "off";
}

export const MACROS = ["kcal", "protein", "carbs", "fat"] as const;
export type Macro = (typeof MACROS)[number];
export type DayState = "ahead" | "today" | "none" | "part" | "full";
export type RecapDay = { date: string; state: DayState; type: DayType | null; target: Targets | null; value: Partial<Record<Macro | "fiber" | "water", number>>; mark: Partial<Record<Macro | "fiber" | "water", Mark | null>>; /** of calories and the three macros; null = nothing to compare */ hit: number | null; /** the least fiber the coach asks for that day */ fiberMin: number | null };

export function dayOf(d: AthleteData, guide: Guide, date: string, today: string): RecapDay {
  const total = d.totals.get(date), target = targetOn(d, date), type = typeOn(d, date), water = +(d.days.get(date)?.water_ml ?? 0), logged = logState(total, target);
  const state: DayState = date > today ? "ahead" : date === today ? "today" : logged, fiberMin = guide.food?.[type === "rest" ? "fiberRest" : "fiberTraining"]?.from ?? null;
  const value: RecapDay["value"] = { ...(total?.items ? { kcal: total.kcal, protein: total.protein, carbs: total.carbs, fat: total.fat, fiber: total.fiber } : {}), ...(water ? { water } : {}) }, mark: RecapDay["mark"] = {};
  if (state === "full") { for (const k of MACROS) mark[k] = against(value[k]!, target?.[k]); mark.fiber = atLeast(value.fiber!, fiberMin); }
  if (water && state !== "today" && state !== "ahead") mark.water = atLeast(water, target?.water);
  return { date, state, type, target, value, mark, hit: state === "full" && target ? MACROS.filter((k) => mark[k] === "good").length : null, fiberMin };
}
export const hitMark = (hit: number): Mark => (hit === 4 ? "good" : hit >= 2 ? "near" : "off");

export type RecapWeek = { days: RecapDay[]; avg: Report; /** on how many of the counted days each was inside the range */ hits: Record<Macro, number>; of: number };
export function weekOf(d: AthleteData, guide: Guide, from: string, to: string, today: string): RecapWeek {
  const days = range(from, to).map((x) => dayOf(d, guide, x, today)), judged = days.filter((x) => x.hit != null);
  return { days, avg: report(d, from, to, today), hits: Object.fromEntries(MACROS.map((k) => [k, judged.filter((x) => x.mark[k] === "good").length])) as Record<Macro, number>, of: judged.length };
}
/** The colour of an average: against the average target of the same days. */
export const avgMark = (r: Report, k: Macro | "water"): Mark | null => { const v = r[k], t = r.target?.[k]; return v == null ? null : k === "water" ? atLeast(v, t) : against(v, t); };

/* ------------------------------------------------------- which weeks there are --- */
export type WeekAt = { from: string; to: string; name: string };
export type Span = { id: string; name: string; weeks: WeekAt[] };
export const RECENT = "recent", RECENT_WEEKS = 12;
/**
 * The blocks of the training, the newest first, and the last twelve weeks for who has no program or eats on between two
 * blocks. Only weeks that started, and only as far back as the numbers are read.
 */
export function spansOf(t: { startsOn: number; blocks: TrainingBlock[]; weekNames: Record<string, string> }, today: string, since: string): Span[] {
  const weeks = (from: string, to: string, name: (from: string, i: number) => string) => { const out: WeekAt[] = []; for (let a = from, i = 0; a <= to && a <= today; a = addDays(a, 7), i++) if (addDays(a, 6) >= since) out.push({ from: a, to: addDays(a, 6), name: name(a, i) }); return out; };
  const blocks = t.blocks.map((b) => ({ id: b.from, name: b.name || "Block", weeks: weeks(b.from, b.to, (a, i) => t.weekNames[a] || `Week ${i + 1}`) })).filter((b) => b.weeks.length).reverse();
  const first = weekStart(today, t.startsOn);
  return [...blocks, { id: RECENT, name: `Last ${RECENT_WEEKS} weeks`, weeks: weeks(addDays(first, -7 * (RECENT_WEEKS - 1)), first, () => "") }];
}
/** Where the page opens: the week that runs, in its block when there is one. */
export function landing(spans: Span[], today: string): { span: Span; week: WeekAt } {
  const runs = (s: Span) => s.weeks.find((w) => w.from <= today && today <= w.to), span = spans.find(runs) ?? spans[spans.length - 1];
  return { span, week: runs(span) ?? span.weeks[span.weeks.length - 1] };
}

/** The weekly check-in that looks back on this week: the one of which the last day falls in it. */
export function sentFor(sent: SettingsData["weeks"], w: WeekAt): { due: string; note?: string; topics?: NonNullable<SettingsData["weeks"]>[string]["topics"] } | null {
  const due = Object.keys(sent ?? {}).sort().reverse().find((x) => { const last = addDays(x, -1); return last >= w.from && last <= w.to; });
  return due ? { due, note: sent![due].note, topics: sent![due].topics } : null;
}
/** The check-in answers of the week, in groups; a question nobody answered this week takes no room. */
const GROUPS: [string, CheckinField[]][] = [
  ["Training", ["strength", "endurance", "cardio_min", "cardio_kcal"]],
  ["Sleep and recovery", ["sleep_hours", "sleep", "recovery", "hrv", "resting_hr", "bp_sys", "bp_dia"]],
  ["Mind and appetite", ["wellbeing", "energy", "mood", "stress", "hunger", "cravings"]],
  ["Steps and supplements", ["steps", "supp", "evening_kg"]],
];
export const askedIn = (d: AthleteData, days: string[]): [string, CheckinField[]][] => GROUPS.map(([t, l]) => [t, l.filter((f) => days.some((x) => d.days.get(x)?.checkin?.[f] != null))]);
export const runsOn = (runs: Endurance[], date: string) => runs.filter((r) => r.date === date);
