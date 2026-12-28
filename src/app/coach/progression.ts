import { nameKey } from "../../lib/program/exerciseNames";
import { isAmrapReps, type Day, type ExRow, type Mesocycle, type Program, type Week } from "./coachProgram";
import { rpeLoadRange } from "../../lib/calc/rpeChart";
import { inferLift, nameInLiftFamily } from "../../lib/program/deriveRecords";
import { looseLift, type MainLift } from "../../lib/program/program";

/**
 * Making a program heavier (or lighter): one exercise, a week, or a whole block.
 * Everything that raises an RPE or a load goes through `stepRow`, so the rules are the
 * same everywhere:
 *  - an RPE never passes 10, a load lands on 2.5 kg, a range ("7-8") stays a range;
 *  - back-offs and linked loads are left alone: they follow the set they come from;
 *  - an AMRAP's number is a load, its RPE is the goal RPE.
 */

/** `rpe`: points · `pct`: % more load · `kg`: kg more load · `points`: % of 1RM, in points. */
export type Step = { rpe?: number; pct?: number; kg?: number; points?: number };
export type OneRms = Partial<Record<MainLift, number>>;

const num = (s: string) => parseFloat(s.replace(",", "."));
const near = (n: number, to: number) => Math.round(n / to) * to;
const tidy = (n: number) => String(Math.round(n * 100) / 100);

/** Change every number in "8", "7-8" or "110-117,5" and keep how it was written. */
export function mapNumbers(text: string, fn: (n: number) => number, comma = false): string {
  const out = text.replace(/\d+(?:[.,]\d+)?/g, (m) => {
    const next = tidy(fn(num(m)));
    return m.includes(",") || (comma && !m.includes(".")) ? next.replace(".", ",") : next;
  });
  const same = out.match(/^\s*([\d.,]+)\s*[-–]\s*([\d.,]+)\s*$/);
  return same && same[1] === same[2] ? same[1] : out; // "9-10" + 1 → "10"
}
const rpeBy = (text: string, d: number) => mapNumbers(text, (n) => Math.max(1, Math.min(10, n + d)));
/** Suggested loads are written the way the chart writes them, with a comma. */
const heavier = (text: string, s: Step, comma = false) => mapNumbers(text, (n) => Math.max(0, near(n * (1 + (s.pct ?? 0) / 100) + (s.kg ?? 0), 2.5)), comma);

/** The 1RM an exercise runs off: squat, bench and deadlift by name, variations included. */
export function liftOf(name: string): MainLift | null {
  return inferLift(name) ?? (["squat", "bench", "deadlift"] as const).find((l) => nameInLiftFamily(name, l)) ?? null;
}
export function chartFor(row: ExRow, rms: OneRms) {
  const lift = liftOf(row.name);
  const rm = lift ? rms[lift] ?? 0 : 0;
  return rm && row.intensity === "rpe" && !isAmrapReps(row.reps) ? rpeLoadRange(rm, row.reps, row.value) : null;
}
/** A suggested load that came from the RPE chart moves along when the reps or the RPE change; one typed by hand stays. */
export function followChart(before: ExRow, after: ExRow, rms: OneRms): ExRow {
  if (!before.suggest || after.suggest !== before.suggest || chartFor(before, rms)?.text !== before.suggest.trim()) return after;
  const next = chartFor(after, rms)?.text;
  return next && next !== after.suggest ? { ...after, suggest: next } : after;
}

/** Raise one exercise. The same object comes back when there is nothing to change. */
export function stepRow(row: ExRow, s: Step, rms: OneRms = {}): ExRow {
  const next = { ...row };
  const amrap = isAmrapReps(row.reps);
  const load = amrap || row.intensity === "fixed" || row.intensity === "load";
  if (s.rpe) {
    if (amrap) { if (row.goalRpe) next.goalRpe = rpeBy(row.goalRpe, s.rpe); }
    else if (row.intensity === "rpe") next.value = rpeBy(row.value, s.rpe);
  }
  if (s.pct || s.kg) {
    if (load) next.value = heavier(row.value, s);
    else if (row.intensity === "percent" && s.pct) next.value = mapNumbers(row.value, (n) => near(n * (1 + s.pct! / 100), 0.5));
    if (!load && row.suggest?.trim()) next.suggest = heavier(row.suggest, s, true);
  }
  if (s.points && !amrap && row.intensity === "percent") next.value = mapNumbers(row.value, (n) => Math.max(0, n + s.points!));
  const out = s.rpe ? followChart(row, next, rms) : next;
  return out.value === row.value && out.goalRpe === row.goalRpe && out.suggest === row.suggest ? row : out;
}
/** Could this step mean anything for this exercise? (Tells "already at 10" from "not on RPE".) */
export function stepApplies(row: ExRow, s: Step): boolean {
  const amrap = isAmrapReps(row.reps);
  if (s.rpe) return amrap ? !!row.goalRpe : row.intensity === "rpe" && /\d/.test(row.value);
  if (amrap || row.intensity === "fixed" || row.intensity === "load") return /\d/.test(row.value);
  return (row.intensity === "percent" && !!s.pct && /\d/.test(row.value)) || (["rpe", "percent", "failure"].includes(row.intensity) && !!row.suggest?.trim());
}
/** The same step, `k` weeks further on. */
const times = (s: Step, k: number): Step => ({ rpe: (s.rpe ?? 0) * k, kg: (s.kg ?? 0) * k, points: (s.points ?? 0) * k, pct: s.pct ? ((1 + s.pct / 100) ** k - 1) * 100 : 0 });

// ---- which exercises, which weeks ----
export type Family = MainLift | "other";
export const FAMILIES: [Family, string][] = [["squat", "Squat"], ["bench", "Bench"], ["deadlift", "Deadlift"], ["other", "Accessories"]];
export const familyOf = (row: ExRow): Family => looseLift(row.name) ?? row.mainLift ?? "other";
/** Leave a list out to mean "all of them". */
export type Pick = { families?: Family[]; schemes?: string[] };
const picked = (row: ExRow, p: Pick) => (!p.families || p.families.includes(familyOf(row))) && (!p.schemes || p.schemes.includes(row.scheme));
export const isDeload = (w: Week) => /de-?load/i.test(w.name);
/** Days that must stay as they are (the athlete already logged them). */
export type Locked = (w: Week, d: Day) => boolean;

export type Scope =
  | "week" // only this week
  | "later" // this week and every later one, the same step
  | "build"; // this week stays; every later week is this one plus one more step each time
export type Plan = { step: Step; pick?: Pick; scope: Scope; skipDeloads?: boolean };

const mapRows = (d: Day, fn: (r: ExRow, i: number, list: ExRow[], alt: boolean) => ExRow): Day => ({ ...d, exercises: d.exercises.map((r, i, l) => fn(r, i, l, false)), ...(d.alt ? { alt: d.alt.map((r, i, l) => fn(r, i, l, true)) } : {}) });
const mapWeeks = (p: Program, mesoId: string, fn: (w: Week, i: number, m: Mesocycle) => Week): Program =>
  ({ ...p, mesocycles: p.mesocycles.map((m) => (m.id === mesoId ? { ...m, weeks: m.weeks.map((w, i) => fn(w, i, m)) } : m)) });
const key = (r: ExRow) => nameKey(r.name);
/** The same exercise on the same weekday of another week: by name, and by place among equal names. */
function twin(src: Week, d: Day, r: ExRow, i: number, list: ExRow[], alt: boolean): ExRow | undefined {
  const day = src.days.find((x) => x.weekday === d.weekday);
  const nth = list.slice(0, i).filter((x) => key(x) === key(r)).length;
  return ((alt ? day?.alt : day?.exercises) ?? []).filter((x) => key(x) === key(r))[nth];
}

/** The pain alternative is never touched: it has to stay easy. */
export function progress(p: Program, weekId: string, plan: Plan, rms: OneRms = {}, locked: Locked = () => false): Program {
  const meso = p.mesocycles.find((m) => m.weeks.some((w) => w.id === weekId));
  if (!meso) return p;
  const from = meso.weeks.findIndex((w) => w.id === weekId), src = meso.weeks[from];
  const { step, pick = {}, scope, skipDeloads = true } = plan;
  let k = 0;
  return mapWeeks(p, meso.id, (w, i) => {
    if (i < from || (scope === "week" && i > from) || (scope === "build" && i === from)) return w;
    if (i > from && skipDeloads && isDeload(w)) return w;
    k++;
    const s = scope === "build" ? times(step, k) : step;
    return {
      ...w,
      days: w.days.map((d) => (locked(w, d) ? d : mapRows(d, (r, ri, list, alt) => {
        if (!picked(r, pick)) return r;
        if (scope !== "build") return stepRow(r, s, rms);
        const base = twin(src, d, r, ri, list, alt);
        if (!base || !stepApplies(base, step)) return r;
        const to = stepRow(base, s, rms);
        return { ...r, reps: isAmrapReps(base.reps) ? base.reps : r.reps, intensity: base.intensity, value: to.value, suggest: to.suggest, goalRpe: to.goalRpe };
      }))),
    };
  });
}

/** One RPE per week for the whole block (null = leave that week as it is). Only exercises that run on RPE. */
export function setBlockRpe(p: Program, mesoId: string, rpe: (string | null)[], pick: Pick = {}, rms: OneRms = {}, locked: Locked = () => false): Program {
  return mapWeeks(p, mesoId, (w, i) => {
    const v = rpe[i];
    if (!v) return w;
    return { ...w, days: w.days.map((d) => (locked(w, d) ? d : mapRows(d, (r) => (r.intensity !== "rpe" || isAmrapReps(r.reps) || !picked(r, pick) ? r : followChart(r, { ...r, value: v }, rms))))) };
  });
}
/** Evenly from the first to the last value, in halves. */
export const evenly = (from: number, to: number, n: number): number[] => Array.from({ length: n }, (_, i) => near(n < 2 ? from : from + ((to - from) * i) / (n - 1), 0.5));
/** The RPE most of the picked exercises have in a week. */
export function usualRpe(w: Week, pick: Pick = {}): string {
  const count = new Map<string, number>();
  for (const d of w.days) for (const r of d.exercises) if (r.intensity === "rpe" && r.value.trim() && !isAmrapReps(r.reps) && picked(r, pick)) count.set(r.value, (count.get(r.value) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

// ---- what a change did ----
const RESULT = (r: ExRow) => {
  if (isAmrapReps(r.reps)) return `${r.value || "?"} kg${r.goalRpe ? `, goal RPE ${r.goalRpe}` : ""}`;
  const v = r.intensity === "rpe" ? `RPE ${r.value || "–"}` : r.intensity === "percent" ? `${r.value || "?"}%` : r.intensity === "failure" ? "to failure" : `${r.value || "?"} kg`;
  return r.suggest?.trim() ? `${v}, ~${r.suggest.trim()} kg` : v;
};
export type Change = { weekId: string; week: string; weekday: number; name: string; from: string; to: string };
export function changesBetween(before: Program, after: Program): Change[] {
  const old = new Map<string, ExRow>();
  const each = (p: Program, fn: (w: Week, d: Day, r: ExRow) => void) => { for (const m of p.mesocycles) for (const w of m.weeks) for (const d of w.days) for (const r of [...d.exercises, ...(d.alt ?? [])]) fn(w, d, r); };
  each(before, (_, __, r) => old.set(r.id, r));
  const out: Change[] = [];
  each(after, (w, d, r) => {
    const o = old.get(r.id);
    if (!o || o === r) return;
    const from = RESULT(o), to = RESULT(r);
    if (from !== to) out.push({ weekId: w.id, week: w.name, weekday: d.weekday, name: r.name, from, to });
  });
  return out;
}
