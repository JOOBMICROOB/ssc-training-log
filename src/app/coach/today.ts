import { hasProgramForDate, sessionOnDate, eventsByDate, type DashboardData } from "../../lib/data/athleteData";
import { addDays } from "../../lib/program/program";
import type { DayLog } from "../../lib/program/program";

/**
 * What the coach's Today page says about one athlete, worked out from their dashboard and never stored.
 * On purpose it says little: only what asks something of the coach. Pure, so every rule is tested.
 */

/** The week that is followed closely: the heavy one, at the end of a block. */
export const HEAVY = 4;
/** From this pain (of 10) a session is worth a question. */
export const PAIN_FROM = 5;

export type Week = { n: number; block: string; done: number; total: number; /** the next session still to do */ next: { date: string; name: string } | null };
export type Quiet = { /** null = more than three weeks */ days: number | null; missed: number };
export type Signals = { quiet: Quiet | null; pain: { date: string; value: number } | null; week: Week | null };

const real = (day: DayLog | undefined) =>
  Object.values(day?.sets ?? {}).some((x) => (x.weightKg != null && !x.prefill) || x.done || x.failed || x.repsDone != null || x.heldSeconds != null) ||
  Object.values(day?.cardio ?? {}).some((c) => c.done || !!c.time || !!c.distance);

/** Which week of its block runs on this day: the number in its name, else its place among the weeks of that block. */
export function weekNumber(weeks: DashboardData["publishedWeeks"], start: string): number {
  const w = weeks?.[start];
  if (/deload|taper/i.test(w?.weekName ?? "")) return 0;
  const named = w?.weekName?.match(/\d+/)?.[0];
  if (named) return Number(named);
  const keys = Object.keys(weeks ?? {}).filter((k) => k <= start).sort().reverse();
  let n = 0;
  for (const k of keys) { if (weeks![k].blockName !== w?.blockName) break; n++; }
  return n;
}

function runningWeek(d: DashboardData, today: string): Week | null {
  const start = Object.keys(d.publishedWeeks ?? {}).filter((k) => k <= today).sort().pop();
  if (!start || today > addDays(start, 6)) return null;
  let done = 0, total = 0, next: Week["next"] = null;
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i), s = sessionOnDate(d, date);
    if (s.rest || !(s.exercises.length || s.cardio.length)) continue;
    total++;
    if (real(d.programLogs?.[date])) done++;
    else if (!next && date >= today) next = { date, name: s.name };
  }
  return total ? { n: weekNumber(d.publishedWeeks, start), block: d.publishedWeeks![start].blockName ?? "", done, total, next } : null;
}

/** Not trained for a while although it was planned: two sessions missed, or one and six days without any. */
function quietSince(d: DashboardData, today: string): Quiet | null {
  const logs = d.programLogs ?? {}, away = eventsByDate((d.events ?? []).filter((e) => e.type === "vacation"));
  if (real(logs[today]) || away[today] || !hasProgramForDate(d, today)) return null;
  let missed = 0, days: number | null = null;
  for (let i = 1; i <= 21; i++) {
    const date = addDays(today, -i);
    if (real(logs[date])) { days = i; break; }
    if (away[date] || d.streakFreezes?.[date]?.on || !hasProgramForDate(d, date)) continue;
    const s = sessionOnDate(d, date);
    if (!s.rest && s.exercises.length) missed++;
  }
  return missed >= 2 || (missed === 1 && (days ?? 99) >= 6) ? { days, missed } : null;
}

function painLately(d: DashboardData, today: string): Signals["pain"] {
  for (let i = 0; i <= 7; i++) {
    const date = addDays(today, -i), value = d.programLogs?.[date]?.pain;
    if (value != null) return value >= PAIN_FROM ? { date, value } : null; // the last session counts
  }
  return null;
}

const kept = new WeakMap<DashboardData, { today: string; s: Signals }>();
export function signalsOf(d: DashboardData, today: string): Signals {
  const h = kept.get(d);
  if (h?.today === today) return h.s;
  const s = { quiet: quietSince(d, today), pain: painLately(d, today), week: runningWeek(d, today) };
  kept.set(d, { today, s });
  return s;
}

/** Checked off: quiet comes back after three days (two weeks for who has been away long), pain only with a new session. */
export const quietKey = "quiet", painKey = (date: string) => `pain ${date}`;
export function isTicked(ticked: Record<string, number> | undefined, key: string, now: number, q?: Quiet): boolean {
  const at = ticked?.[key];
  if (!at || at < 0) return false; // never, or taken back
  return key !== quietKey || now - at < (q?.days == null ? 14 : 3) * 86_400_000;
}
