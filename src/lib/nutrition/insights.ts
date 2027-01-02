import { T } from "../i18n";
import { addDays, dayTypeOn, daysBetween, kcalText, kgText, planOn, range, signed, targetsOf, type DayInfo } from "./calc";
import { meetCountdown } from "../data/meets";
import type { Checkin, CheckinField, DayRow, DayTotals, DayType, Note, Plan, Targets } from "./types";
import { avg7, classOutlook, weeklyRate, type Weigh } from "./weight";

/**
 * What the numbers mean for a coach. Two rules keep it honest:
 *  1. Logging first. A day that is empty or clearly half logged is left out of every
 *     average, and the text always says how many days are behind it.
 *  2. No cause and effect: averages are put side by side, never explained.
 */
export type AthleteData = {
  plans: Plan[]; totals: Map<string, DayTotals>; days: Map<string, DayRow>; weights: Weigh[];
  notes?: Note[];
  info: (date: string) => DayInfo;
  classLimit: number | null; className: string;
  meet: { name: string; date: string } | null; // the next meet they are in for
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export const targetOn = (d: AthleteData, date: string): Targets | null => { const p = planOn(d.plans, date); return targetsOf(p, dayTypeOn(date, p, d.days.get(date), d.info(date))); };
export const typeOn = (d: AthleteData, date: string): DayType | null => dayTypeOn(date, planOn(d.plans, date), d.days.get(date), d.info(date));

export type LogState = "full" | "part" | "none";
/** A day counts when at least half of its calories are logged (800 kcal without a plan). */
export function logState(total: DayTotals | undefined, target: Targets | null): LogState {
  if (!total || !total.items) return "none";
  return total.kcal >= (target ? target.kcal * 0.5 : 800) ? "full" : "part";
}

export type Report = {
  from: string; to: string; days: number;
  counted: number; part: number; // days in the averages / days left out because half logged
  kcal: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null;
  target: Targets | null; // average target of the counted days
  kcalHit: number; proteinHit: number; withTarget: number; // days within 10% of calories / at 90% of protein or more
  water: number | null;
  training: { kcal: number; carbs: number; n: number } | null; rest: { kcal: number; carbs: number; n: number } | null;
  weight: number | null; weightChange: number | null; weighIns: number;
  checkin: Partial<Record<CheckinField, number>>; checkins: number;
};
/** Averages of a period. Today is still going on, so it never counts. */
export function report(d: AthleteData, from: string, to: string, today: string): Report {
  const all = range(from, to), past = all.filter((x) => x < today);
  const full = past.filter((x) => logState(d.totals.get(x), targetOn(d, x)) === "full");
  const avg = (k: "kcal" | "protein" | "carbs" | "fat" | "fiber", list = full) => mean(list.map((x) => +d.totals.get(x)![k]));
  const withT = full.map((x) => [d.totals.get(x)!, targetOn(d, x)] as const).filter((p): p is readonly [DayTotals, Targets] => !!p[1]);
  const tAvg = (k: keyof Targets) => mean(withT.map(([, t]) => t[k])) ?? 0;
  const group = (types: (DayType | null)[]) => { const list = full.filter((x) => types.includes(typeOn(d, x))); return list.length ? { kcal: avg("kcal", list)!, carbs: avg("carbs", list)!, n: list.length } : null; };
  const weighs = d.weights.filter((w) => w.date >= from && w.date <= to);
  const before = d.weights.filter((w) => w.date < from && w.date >= addDays(from, -all.length));
  const weight = mean(weighs.map((w) => w.kg)), prev = mean(before.map((w) => w.kg));
  const checks = all.map((x) => d.days.get(x)?.checkin).filter((c): c is Checkin => !!c && Object.keys(c).length > 0);
  const checkin: Report["checkin"] = {};
  for (const k of new Set(checks.flatMap((c) => (Object.keys(c) as (keyof Checkin)[]).filter((x): x is CheckinField => typeof c[x] !== "string")))) checkin[k] = mean(checks.map((c) => c[k]).filter((v): v is number => v != null))!;
  return {
    from, to, days: past.length, counted: full.length, part: past.filter((x) => logState(d.totals.get(x), targetOn(d, x)) === "part").length,
    kcal: avg("kcal"), protein: avg("protein"), carbs: avg("carbs"), fat: avg("fat"), fiber: avg("fiber"),
    target: withT.length ? { kcal: tAvg("kcal"), protein: tAvg("protein"), carbs: tAvg("carbs"), fat: tAvg("fat"), water: tAvg("water") } : null,
    kcalHit: withT.filter(([x, t]) => Math.abs(x.kcal - t.kcal) <= t.kcal * 0.1).length,
    proteinHit: withT.filter(([x, t]) => x.protein >= t.protein * 0.9).length, withTarget: withT.length,
    water: mean(past.map((x) => d.days.get(x)?.water_ml ?? 0).filter((x) => x > 0)),
    training: group(["training", "heavy", "meet"]), rest: group(["rest"]),
    weight, weightChange: weight != null && prev != null ? weight - prev : null, weighIns: weighs.length,
    checkin, checkins: checks.length,
  };
}

/**
 * What this athlete roughly burns a day: what they ate minus what their weight did with
 * it (about 7700 kcal per kg). Only with four weeks of steady data: at least 21 fully
 * logged days and 12 weigh-ins over three weeks. Shorter than that, water hides the answer.
 */
export type Maintenance = { kcal: number; days: number } | { missing: string };
export function maintenance(d: AthleteData, today: string): Maintenance {
  const from = addDays(today, -28), r = report(d, from, addDays(today, -1), today);
  const w = d.weights.filter((x) => x.date >= from && x.date <= today), rate = weeklyRate(d.weights, today, 29);
  if (r.counted < 21) return { missing: T`${r.counted} of the 21 fully logged days in the last 4 weeks` };
  if (w.length < 12 || rate == null || daysBetween(w[0].date, w[w.length - 1].date) < 20) return { missing: T`${w.length} of the 12 weigh-ins in the last 4 weeks` };
  return { kcal: Math.round((r.kcal! - (rate / 7) * 7700) / 50) * 50, days: r.counted };
}

/* ---------------------------------------------------------------------- attention --- */
export type Flag = { id: string; text: string; weight: number };
/**
 * The few things worth a coach's look, most pressing first. Advice about the plan only
 * appears when enough is logged to judge it.
 */
export function flags(d: AthleteData, today: string): Flag[] {
  const out: Flag[] = [], add = (id: string, weight: number, text: string) => out.push({ id, weight, text });
  const fresh = (d.notes ?? []).filter((n) => n.from_athlete && !n.seen_at && !n.deleted), unread = fresh.filter((n) => !n.week).length;
  if (fresh.length > unread) add("week", 88, "Note for the week");
  if (unread) add("message", 90, unread === 1 ? "New message" : `${unread} new messages`);

  const plan = planOn(d.plans, today);
  if (!plan) add("plan", 80, "No plan yet");

  const logged = [...d.totals.values()].filter((x) => x.items > 0).map((x) => x.date).sort();
  const quiet = logged.length ? daysBetween(logged[logged.length - 1], today) : null;
  if (quiet == null) add("never", 35, "Hasn't logged any food yet");
  else if (quiet >= 3) add("quiet", 70, `No food logged for ${quiet} days`);

  const week = report(d, addDays(today, -7), addDays(today, -1), today), enough = week.counted >= 5;
  const now = avg7(d.weights, today), rate = weeklyRate(d.weights, today), pct = rate != null && now ? (rate / now) * 100 : null;
  if (pct != null && pct < -1) add("fast", 95, `Losing ${kgText(-pct)}% a week`);
  if (d.meet && d.classLimit && daysBetween(today, d.meet.date) <= 112) {
    const o = classOutlook(d.weights, d.classLimit, d.meet.date, today);
    if (o && o.over > 0.05) add("class", o.pace === "fast" ? 100 : o.pace === "steady" ? 60 : 30, `${kgText(o.over)} kg over ${d.className}, ${meetCountdown(d.meet, today)}`);
  }
  const dir = plan?.goal?.rate ?? (plan?.phase === "lose" ? -0.5 : plan?.phase === "gain" ? 0.25 : null);
  if (enough && pct != null && dir && daysBetween(plan!.valid_from, today) >= 14) {
    if (dir < 0 && pct > -0.1) add("stall", 55, "Weight isn't coming down");
    if (dir > 0 && pct < 0.05) add("stall", 55, "Weight isn't going up");
    if (dir > 0 && pct > Math.max(0.6, dir * 2)) add("fastgain", 50, `Gaining ${kgText(pct)}% a week`);
  }
  if (!enough && week.counted > 0 && quiet != null && quiet < 3 && plan) add("thin", 25, `${week.counted} of 7 days logged`);
  if (enough && week.target && week.protein! < week.target.protein * 0.85) add("protein", 45, `Protein ${Math.round(week.protein!)} of ${Math.round(week.target.protein)} g`);
  const last3 = range(addDays(today, -4), today).map((x) => d.days.get(x)?.checkin).filter((c): c is Checkin => !!c && Object.keys(c).length > 0).slice(-3);
  for (const [k, name] of [["energy", "energy"], ["recovery", "recovery"], ["sleep", "sleep"]] as const) {
    const xs = last3.map((c) => c[k]).filter((v): v is number => v != null);
    if (xs.length === 3 && xs.every((v) => v <= 2)) { add("low", 65, `Low ${name} three check-ins in a row`); break; }
  }
  const lastW = d.weights[d.weights.length - 1]?.date;
  if (plan && (plan.goal?.kg || plan.goal?.rate || d.meet) && (!lastW || daysBetween(lastW, today) >= 7)) add("scale", 40, lastW ? `No weigh-in for ${daysBetween(lastW, today)} days` : "No weigh-ins yet");
  return out.sort((a, b) => b.weight - a.weight);
}

/** The week in plain sentences: read it, copy it, or use it to start a message. */
export function weekText(r: Report): string[] {
  const out: string[] = [];
  out.push(r.counted ? `${r.counted} of ${r.days} days fully logged${r.part ? `, ${r.part} half logged and left out` : ""}.` : "No fully logged days, so no averages.");
  if (r.counted && r.kcal != null) {
    out.push(r.target ? `${kcalText(r.kcal)} kcal a day on average, target ${kcalText(r.target.kcal)}. On target ${r.kcalHit} of ${r.withTarget} days.` : `${kcalText(r.kcal)} kcal a day on average.`);
    out.push(`Protein ${Math.round(r.protein!)} g a day${r.target ? `, reached ${r.proteinHit} of ${r.withTarget} days` : ""}.`);
  }
  if (r.training && r.rest) out.push(`Training days ${kcalText(r.training.kcal)} kcal and ${Math.round(r.training.carbs)} g carbs, rest days ${kcalText(r.rest.kcal)} kcal and ${Math.round(r.rest.carbs)} g.`);
  if (r.weight != null) out.push(`Weight ${kgText(r.weight)} kg on average over ${r.weighIns} weigh-in${r.weighIns === 1 ? "" : "s"}${r.weightChange != null ? `, ${signed(r.weightChange)} kg on the week before` : ""}.`);
  return out;
}
