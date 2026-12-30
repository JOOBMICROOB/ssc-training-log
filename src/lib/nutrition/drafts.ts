import { sortPlans } from "./mealPlans";
import type { Guide, MealPlan, Plan } from "./types";

/**
 * Publishing in Nutrition, the way a training program is published: what a coach changes for an athlete waits as a draft
 * (table nutri_drafts, 0032, which the athlete can't read) until Publish. One draft per thing: a plan, a template, a part of
 * the guidelines, the check-in switch. Pure: what the coach sees, and what Publish has to do.
 */
export type GuideKey = keyof Guide & string;
export type Drafts = Record<string, unknown>; // by item: plan:<id>, meal:<id>, guide:<part>, checkin_on
export type Live = { plans: Plan[]; mealPlans: MealPlan[]; guide: Guide; checkinOn: boolean | null };
export type Step = { item: string } & ({ is: "plan"; row: Plan } | { is: "meal"; row: MealPlan } | { is: "guide"; part: Guide } | { is: "checkin"; on: boolean } | { is: "drop" });

const SKIP = ["client_at", "updated_at"];
/** The database gives keys back in another order; nothing filled in and not there are the same. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b || (a == null && b == null)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => SKIP.includes(k) || same(x[k], y[k]));
}
const put = <T extends { id: string; deleted: boolean }>(live: T[], d: Drafts, kind: string): T[] => {
  const mine = Object.entries(d).filter(([k]) => k.startsWith(kind)).map(([, v]) => v as T), ids = new Set(mine.map((x) => x.id));
  return mine.length ? [...live.filter((x) => !ids.has(x.id)), ...mine.filter((x) => !x.deleted)] : live;
};
/** What the coach works on: what the athlete has, with the drafts over it. */
export function withDrafts<T extends Live>(p: T, d: Drafts): T {
  if (!Object.keys(d).length) return p;
  const guide = { ...p.guide } as Record<string, unknown>;
  for (const [k, v] of Object.entries(d)) if (k.startsWith("guide:")) guide[k.slice(6)] = v;
  return { ...p, plans: put(p.plans, d, "plan:"), mealPlans: sortPlans(put(p.mealPlans, d, "meal:")), guide: guide as Guide, checkinOn: p.checkinOn == null ? null : ((d.checkin_on as boolean | undefined) ?? p.checkinOn) };
}
/** A draft that says what the athlete already has is no draft: changed and changed back, or made and removed again. */
export function isLive(p: Live, item: string, data: unknown): boolean {
  if (item === "checkin_on") return p.checkinOn === data;
  if (item.startsWith("guide:")) return same((p.guide as Record<string, unknown>)[item.slice(6)], data);
  const row = data as Plan | MealPlan, had = (item.startsWith("plan:") ? p.plans : p.mealPlans).find((x) => x.id === row.id);
  return row.deleted ? !had : same(had, row);
}

const NAME: Record<string, string> = { rpe: "Training intensity", hydration: "Hydration", food: "Nutrition", supplements: "Supplements", checkin: "Check-in" };
/** What is waiting, in words, each once. */
export function draftNames(d: Drafts): string[] {
  const out = Object.keys(d).map((k) => (k.startsWith("plan:") ? "Daily targets" : k.startsWith("meal:") ? "Template" : k === "checkin_on" ? "Check-in" : NAME[k.slice(6)]));
  return ["Daily targets", "Template", ...Object.values(NAME)].filter((x) => out.includes(x));
}

/**
 * What Publish does, in order. A plan never starts in the past: one that waited starts today, and one that already ran under this id
 * stays in the history while its new version follows it up. One plan per start day: of two that would start today, the later one counts.
 */
export function publishSteps(live: Live, d: Drafts, today: string, id: () => string): Step[] {
  const steps: Step[] = [], g = live.guide.checkin;
  for (const [item, v] of Object.entries(d)) {
    if (item.startsWith("guide:")) {
      const key = item.slice(6), x = v as Guide["checkin"];
      // A day that is new counts from today, so no earlier week is suddenly late.
      steps.push({ item, is: "guide", part: { [key]: key === "checkin" && x?.day != null ? { ...x, since: x.day === g?.day ? g?.since : today } : v } as Guide });
    } else if (item === "checkin_on") steps.push({ item, is: "checkin", on: !!v });
    else if (item.startsWith("meal:")) steps.push({ item, is: "meal", row: v as MealPlan });
  }
  const plans = Object.entries(d).filter(([k]) => k.startsWith("plan:")).map(([item, v]) => ({ item, row: v as Plan })), ran = (p: Plan) => live.plans.some((x) => x.id === p.id && x.valid_from < today), gone = plans.filter((x) => x.row.deleted);
  // Removed, but it started in the meantime: that is history now, and history stays.
  for (const { item, row } of gone) steps.push(ran(row) ? { item, is: "drop" } : { item, is: "plan", row });
  const kept = plans.filter((x) => !x.row.deleted).sort((a, b) => a.row.valid_from.localeCompare(b.row.valid_from)), last = kept.filter((x) => x.row.valid_from <= today).pop();
  for (const x of kept) {
    if (x.row.valid_from <= today && x !== last) { steps.push({ item: x.item, is: "drop" }); continue; }
    const from = x.row.valid_from < today ? today : x.row.valid_from, there = live.plans.find((p) => p.valid_from === from && p.id !== x.row.id && !gone.some((o) => o.row.id === p.id) && !kept.some((o) => o.row.id === p.id));
    // The plan that starts that same day gives way; its id is used again, so there is never a second one.
    steps.push({ item: x.item, is: "plan", row: { ...x.row, valid_from: from, id: there ? there.id : ran(x.row) ? id() : x.row.id } });
    if (there && !ran(x.row) && live.plans.some((p) => p.id === x.row.id)) steps.push({ item: x.item, is: "plan", row: { ...x.row, valid_from: from, deleted: true } });
  }
  return steps;
}
