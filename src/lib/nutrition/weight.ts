import { addDays, daysBetween, kgText, longDate, range, signed, weekStart } from "./calc";

/**
 * Bodyweight, read the way a coach reads it: one weigh-in says little (water, salt, a
 * late meal), the 7-day average says a lot. The daily numbers are never thrown away,
 * just never the headline.
 */
export type Weigh = { date: string; kg: number; at?: number };
const DAY = 864e5;
const t = (iso: string) => Date.parse(`${iso}T12:00:00Z`) / DAY;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export const sorted = (w: Weigh[]) => [...w].filter((x) => x.kg > 0).sort((a, b) => a.date.localeCompare(b.date));

/** Average of the weigh-ins in the 7 days up to and including `date`. */
export function avg7(w: Weigh[], date: string): number | null {
  const from = addDays(date, -6), xs = w.filter((x) => x.date >= from && x.date <= date).map((x) => x.kg);
  return xs.length ? mean(xs) : null;
}
export type TrendPoint = { date: string; trend: number | null; kg: number | null };
export function trendSeries(w: Weigh[], from: string, to: string, today = to): TrendPoint[] {
  const by = new Map(w.map((x) => [x.date, x.kg]));
  return range(from, to, 5000).map((date) => ({ date, trend: date > today ? null : avg7(w, date), kg: by.get(date) ?? null })); // the days still to come stay empty
}

/* ------------------------------------------------------------------- periods --- */
/** Consecutive published weeks with the same block name. */
export type TrainingBlock = { name: string; from: string; to: string };
export function blocksOf(weeks: Record<string, { blockName?: string }> | undefined): TrainingBlock[] {
  const blocks: TrainingBlock[] = [];
  for (const [start, w] of Object.entries(weeks ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const last = blocks[blocks.length - 1], name = w.blockName ?? "";
    if (last && last.name === name && addDays(last.to, 1) >= start) last.to = addDays(start, 6);
    else blocks.push({ name, from: start, to: addDays(start, 6) });
  }
  return blocks;
}
/** Weight is looked at in the rhythm of the training: this week, this block, or everything. */
export type Period = "week" | "block" | "all";
export type Rhythm = { today: string; startsOn: number; blocks: TrainingBlock[] };
/** The block that runs now; it stays a week longer when the next one isn't written yet. */
export const blockNow = ({ today, blocks }: Rhythm) => [...blocks].reverse().find((b) => b.from <= today && addDays(b.to, 7) >= today) ?? null;
export const periodsFor = (r: Rhythm): [Period, string][] => [["week", "This week"], ...(blockNow(r) ? [["block", "This block"] as [Period, string]] : []), ["all", "From start"]];
/** What opens first: the block, or everything as long as the block says too little. */
export function firstPeriod(w: Weigh[], r: Rhythm): Period {
  const b = blockNow(r);
  return b && w.filter((x) => x.date >= b.from && x.date <= r.today).length >= 3 ? "block" : "all";
}
/** First and last day on the graph; never shorter than a week, so a new block isn't one dot. */
export function periodDays(p: Period, w: Weigh[], r: Rhythm): { from: string; to: string } {
  const week = weekStart(r.today, r.startsOn), b = blockNow(r), first = w[0]?.date ?? r.today;
  if (p === "week") return { from: week, to: addDays(week, 6) };
  const from = p === "block" && b && b.from > first ? b.from : first;
  return { from, to: [r.today, addDays(from, 6)].sort()[1] };
}
/** One sentence under the graph: what the weight did in that period. */
export function periodText(p: Period, w: Weigh[], r: Rhythm): string {
  const { from } = periodDays(p, w, r);
  if (p === "week") {
    const all = weeklyAverages(w, r.startsOn), now = all.find((b) => b.key === from), before = all.find((b) => b.key === addDays(from, -7));
    const diff = now && before ? signed(now.avg - before.avg) : null;
    return !now ? "No weigh-ins this week yet." : `${kgText(now.avg)} kg on average${diff == null ? "" : /^0/.test(diff) ? ", the same as last week" : `, ${diff} on last week`}.`;
  }
  const change = changeOver(w, from, r.today);
  return change == null ? "" : p === "block" && from === blockNow(r)?.from ? `${signed(change)} kg since this block started on ${longDate(from)}.` : `${signed(change)} kg between ${longDate(from)} and now.`;
}

/** kg per week over the last `days` days (a straight line through every weigh-in). Null
 *  when there is too little to go on: at least 5 weigh-ins over 10 days or more. */
export function weeklyRate(w: Weigh[], today: string, days = 21): number | null {
  const xs = w.filter((x) => x.date > addDays(today, -days) && x.date <= today);
  if (xs.length < 5 || daysBetween(xs[0].date, xs[xs.length - 1].date) < 10) return null;
  const mx = mean(xs.map((x) => t(x.date))), my = mean(xs.map((x) => x.kg));
  const den = xs.reduce((s, x) => s + (t(x.date) - mx) ** 2, 0);
  return (xs.reduce((s, x) => s + (t(x.date) - mx) * (x.kg - my), 0) / den) * 7;
}

export type Bucket = { key: string; label: string; avg: number; count: number; change: number | null };
function buckets(w: Weigh[], keyOf: (d: string) => string, label: (k: string) => string): Bucket[] {
  const by = new Map<string, number[]>();
  for (const x of w) { const k = keyOf(x.date); by.set(k, [...(by.get(k) ?? []), x.kg]); }
  const out = [...by].sort(([a], [b]) => a.localeCompare(b)).map(([key, xs]) => ({ key, label: label(key), avg: mean(xs), count: xs.length, change: null as number | null }));
  out.forEach((b, i) => { if (i) b.change = b.avg - out[i - 1].avg; });
  return out;
}
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", o);
export const weeklyAverages = (w: Weigh[], startsOn = 1) =>
  buckets(w, (d) => weekStart(d, startsOn), (k) => `${fmt(k, { day: "numeric", month: "short" })} – ${fmt(addDays(k, 6), { day: "numeric", month: "short" })}`);
export const monthlyAverages = (w: Weigh[]) => buckets(w, (d) => d.slice(0, 7), (k) => fmt(`${k}-01`, { month: "long", year: "numeric" }));

/** Difference between the average around the start and the end of a period. */
export function changeOver(w: Weigh[], from: string, to: string): number | null {
  const inside = w.filter((x) => x.date >= from && x.date <= to);
  if (inside.length < 2) return null;
  const a = avg7(inside, addDays(inside[0].date, 6)), b = avg7(inside, inside[inside.length - 1].date);
  return a == null || b == null || daysBetween(inside[0].date, inside[inside.length - 1].date) < 6 ? null : b - a;
}

/* ------------------------------------------------------------------- weight class --- */
/** "83 KG" → 83; "120+ KG" or nothing → no upper limit. */
export function classLimit(goalClass: string | undefined): number | null {
  const m = (goalClass ?? "").trim().match(/^(\d+(?:\.\d+)?)(\+?)/);
  return m && !m[2] ? parseFloat(m[1]) : null;
}
export const className = (goalClass: string | undefined): string => {
  const m = (goalClass ?? "").trim().match(/^(\d+)(\+?)/);
  return !m ? "" : m[2] ? `${m[1]}+ kg` : `−${m[1]} kg`;
};

export type Outlook = {
  weeks: number; // to the meet
  now: number; // 7-day average
  over: number; // kg above (+) or below (−) the limit
  neededRate: number | null; // % of bodyweight a week to be on the limit at the meet; null when already under
  atMeet: number | null; // where today's trend would end up
  reach: number | null; // weeks until the limit at today's trend, when that is before the meet
  pace: "in" | "ontrack" | "steady" | "fast"; // fast = needs more than 1% a week
};
/** How the athlete stands towards their class for a meet. Gradual change only: the app
 *  never suggests water or sauna cuts. */
export function classOutlook(w: Weigh[], limit: number, meetDate: string, today: string): Outlook | null {
  const now = avg7(w, today) ?? w[w.length - 1]?.kg ?? null;
  if (now == null || meetDate < today) return null;
  const weeks = daysBetween(today, meetDate) / 7, over = now - limit, rate = weeklyRate(w, today);
  // A straight line only says something about the near future.
  const atMeet = rate != null && weeks <= 12 ? now + rate * weeks : null;
  const neededRate = over > 0 ? (-over / Math.max(weeks, 0.5) / now) * 100 : null;
  const pace = over <= 0 ? "in" : neededRate! < -1 ? "fast" : atMeet != null && atMeet <= limit ? "ontrack" : "steady";
  const reach = over > 0 && rate != null && rate < 0 && -over / rate <= weeks ? -over / rate : null;
  return { weeks, now, over, neededRate, atMeet, reach, pace };
}
