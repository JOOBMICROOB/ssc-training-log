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

export type Week = { start: string; n: number; block: string; done: number; total: number; /** the next session still to do */ next: { date: string; name: string } | null };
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
  return total ? { start, n: weekNumber(d.publishedWeeks, start), block: d.publishedWeeks![start].blockName ?? "", done, total, next } : null;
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
export const quietKey = "quiet", painKey = (date: string) => `pain ${date}`, heavyKey = (start: string) => `heavy ${start}`, weekKey = (monday: string) => `week ${monday}`;
export function isTicked(ticked: Record<string, number> | undefined, key: string, now: number, q?: Quiet): boolean {
  const at = ticked?.[key];
  if (!at || at < 0) return false; // never, or taken back
  return key !== quietKey || now - at < (q?.days == null ? 14 : 3) * 86_400_000;
}

/* ---------------------------------------------------------------- filter and order --- */
export type Kind = "message" | "checkin" | "pain" | "quiet" | "week" | "order" | "heavy";
export type Order = "topic" | "new" | "old";
export type Entry = { kind: Kind; who: string; /** when it happened, ms */ at: number };
/** Who is in week 4 has its own place on the page: in the list only when asked for. */
export const shows = (x: Entry, kind: Kind | "all", who: string) => (kind === "all" ? x.kind !== "heavy" : x.kind === kind) && (!who || x.who === who);

const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const daysAgo = (date: string, today: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
/** "Today", "Yesterday", "Sun 27 Dec" */
export function dayName(date: string, today: string): string {
  const n = daysAgo(date.slice(0, 10), today);
  return n === 0 ? "Today" : n === 1 ? "Yesterday" : new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
}
/** One line of time: a heading per day, everything of more than a week ago under one. */
export function byDay<T extends Entry>(list: T[], today: string, order: "new" | "old"): { title: string; items: T[] }[] {
  const out: { title: string; items: T[] }[] = [], way = order === "new" ? -1 : 1;
  for (const x of [...list].sort((a, b) => way * (a.at - b.at))) {
    const date = dayOf(x.at), title = daysAgo(date, today) > 7 ? "Earlier" : dayName(date, today), last = out[out.length - 1];
    if (last?.title === title) last.items.push(x); else out.push({ title, items: [x] });
  }
  return out;
}
