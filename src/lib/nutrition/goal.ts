import { T } from "../i18n";
import { carbsFor } from "./calc";
import type { OwnGoal, Plan, SettingsData, Targets } from "./types";

/**
 * The goal an athlete sets themselves. It lives in their own settings and is shown as an ordinary plan, so every bar, graph and
 * average follows it. From the first day of a coach's plan only the coach's plans count: an own goal never overrules a coach.
 */
/** Less than this is not something to set for yourself in an app; a coach still can. */
export const LEAST_KCAL = 1200, MOST_KCAL = 9000, MOST_WATER = 10000;
/** Where the first goal starts: there was nothing before it, so the days already logged get their bars too. */
const ALWAYS = "2000-01-01";
const PREFIX = "own-";
export const isOwnPlan = (p: Pick<Plan, "id"> | null | undefined): boolean => !!p?.id.startsWith(PREFIX);

export function withOwnGoals(coach: Plan[], settings: SettingsData, userId = ""): Plan[] {
  const first = coach.filter((p) => !p.deleted).map((p) => p.valid_from).sort()[0];
  const own = (settings.goals ?? []).filter((g) => g.kcal > 0 && (!first || g.from < first)).map((g): Plan => ({
    id: PREFIX + g.from, user_id: userId, valid_from: g.from, phase: "maintain", label: "", schedule: {}, goal: {}, message: "", deleted: false, client_at: 0,
    targets: { base: { kcal: g.kcal, protein: g.protein, carbs: g.carbs, fat: g.fat, water: 0 } },
  }));
  return own.length ? [...own, ...coach] : coach;
}
/** Water: the coach's plan decides, also when it names none; without one the athlete's own number. 0 = no goal. */
export const waterGoal = (plans: Plan[], settings: SettingsData, target: Targets | null): number => +(plans.some((p) => !isOwnPlan(p)) ? target?.water ?? 0 : settings.waterGoal ?? 0);
/** Who sets the goal: a coach who made a plan, or the nutrition coach who follows this athlete. Then the athlete only reads it. */
export const goalLocked = (coach: Plan[], followed: boolean): boolean => followed || coach.some((p) => !p.deleted);

/** A new goal counts from today; what was the goal before stays with its days. Changed again on the same day = corrected. */
export function setGoal(list: OwnGoal[] | undefined, g: Pick<Targets, "kcal" | "protein" | "carbs" | "fat">, today: string): OwnGoal[] {
  const old = list ?? [], last = old[old.length - 1], same = last?.set === today;
  return [...(same ? old.slice(0, -1) : old), { kcal: g.kcal, protein: g.protein, carbs: g.carbs, fat: g.fat, from: same ? last.from : old.length ? today : ALWAYS, set: today }].slice(-60);
}
export const goalNow = (s: SettingsData, today: string): OwnGoal | null => (s.goals ?? []).filter((g) => g.from <= today).pop() ?? null;

const PER = { protein: 4, carbs: 4, fat: 9 } as const;
export type Macro = keyof typeof PER;
export const gramsOf = (m: Macro, pct: number, kcal: number) => Math.round((kcal * pct) / 100 / PER[m]);
/** Share of the calories each macro gives; together always 100. Counted on the macros themselves, so rounding never makes 101. */
export function shares(t: Pick<Targets, Macro>): Record<Macro, number> | null {
  const k = { protein: t.protein * 4, carbs: t.carbs * 4, fat: t.fat * 9 }, all = k.protein + k.carbs + k.fat;
  if (!(all > 0)) return null;
  const protein = Math.round((k.protein / all) * 100), fat = Math.round((k.fat / all) * 100);
  return { protein, fat, carbs: Math.max(0, 100 - protein - fat) };
}
/** Protein and fat are chosen, carbs are the rest. Null = not (yet) a goal, with the reason when there is one to give. */
export function goalFrom(kcal: number | null, protein: number | null, fat: number | null): { goal: Pick<Targets, "kcal" | "protein" | "carbs" | "fat"> | null; why?: string } {
  if (kcal == null || !(kcal > 0) || protein == null || fat == null) return { goal: null };
  if (kcal < LEAST_KCAL) return { goal: null, why: T`Under ${LEAST_KCAL} kcal is too little for someone who trains. Talk to your coach first.` };
  if (kcal > MOST_KCAL) return { goal: null, why: T`More than ${MOST_KCAL} kcal? Check the number.` };
  if (4 * protein + 9 * fat > kcal + 9) return { goal: null, why: T("Protein and fat together are more than your calories. Lower one of them.") };
  return { goal: { kcal: Math.round(kcal), protein: Math.round(protein), fat: Math.round(fat), carbs: carbsFor(kcal, protein, fat) } };
}
