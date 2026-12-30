import { hasProgramForDate, sessionOnDate, eventsByDate, type DashboardData } from "../../lib/data/athleteData";
import { countsForLift } from "../../lib/program/deriveRecords";
import { setReps, type MainLift } from "../../lib/program/program";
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
/** A squat, bench or deadlift heavier than ever before. */
export type LiftRecord = { lift: MainLift; date: string; kg: number; reps: number | null; /** kg more than the best until then */ up: number };
export type Signals = { records: LiftRecord[]; quiet: Quiet | null; pain: { date: string; value: number } | null; week: Week | null };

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

const LIFTS: MainLift[] = ["squat", "bench", "deadlift"];
export const RECORD_DAYS = 7;
/** The heaviest set of each lift on one day, by the same rules as the records in the athlete's app (deriveRecords). */
function heaviest(d: DashboardData, date: string): Partial<Record<MainLift, { kg: number; reps: number | null }>> {
  const out: ReturnType<typeof heaviest> = {};
  for (const ex of sessionOnDate(d, date).exercises) {
    const lift = LIFTS.find((l) => countsForLift(ex, l));
    if (lift) for (const s of ex.sets) if (s.weightKg != null && !s.failed && !s.prefill && s.repsDone !== 0 && s.weightKg > (out[lift]?.kg ?? 0)) out[lift] = { kg: s.weightKg, reps: setReps(s) || null };
  }
  return out;
}
/** Records of the last week. The first time a lift is logged is no record: there has to be something to beat. */
function newRecords(d: DashboardData, today: string): LiftRecord[] {
  const from = addDays(today, -RECORD_DAYS + 1), dates = Object.keys(d.programLogs ?? {}).filter((x) => x <= today).sort(), late = dates.filter((x) => x >= from);
  const base = (l: MainLift) => parseFloat((d.prs ?? []).find((p) => (p.key ?? p.lift.toLowerCase()).startsWith(l === "deadlift" ? "dead" : l))?.value.replace(",", ".") ?? "") || 0;
  const best = Object.fromEntries(LIFTS.map((l) => [l, base(l)])) as Record<MainLift, number>, days = late.map((date) => ({ date, top: heaviest(d, date) }));
  // The whole history is only read when a lift went over the number the coach once filled in.
  if (!days.some(({ top }) => LIFTS.some((l) => (top[l]?.kg ?? 0) > best[l]))) return [];
  for (const date of dates) { if (date >= from) break; const top = heaviest(d, date); for (const l of LIFTS) best[l] = Math.max(best[l], top[l]?.kg ?? 0); }
  const out: LiftRecord[] = [];
  for (const { date, top } of days) for (const l of LIFTS) {
    const t = top[l];
    if (!t || t.kg <= best[l]) continue;
    if (best[l] > 0) out.push({ lift: l, date, kg: t.kg, reps: t.reps, up: Math.round((t.kg - best[l]) * 100) / 100 });
    best[l] = t.kg;
  }
  return out;
}

const kept = new WeakMap<DashboardData, { today: string; s: Signals }>();
export function signalsOf(d: DashboardData, today: string): Signals {
  const h = kept.get(d);
  if (h?.today === today) return h.s;
  const s = { records: newRecords(d, today), quiet: quietSince(d, today), pain: painLately(d, today), week: runningWeek(d, today) };
  kept.set(d, { today, s });
  return s;
}

/** Checked off: quiet comes back after three days (two weeks for who has been away long), pain only with a new session. */
export const quietKey = "quiet", painKey = (date: string) => `pain ${date}`, heavyKey = (start: string) => `heavy ${start}`, weekKey = (monday: string) => `week ${monday}`, recordKey = (r: Pick<LiftRecord, "date" | "lift">) => `pr ${r.date} ${r.lift}`;
export function isTicked(ticked: Record<string, number> | undefined, key: string, now: number, q?: Quiet): boolean {
  const at = ticked?.[key];
  if (!at || at < 0) return false; // never, or taken back
  return key !== quietKey || now - at < (q?.days == null ? 14 : 3) * 86_400_000;
}

/* ---------------------------------------------------------------- filter and order --- */
export type Kind = "message" | "checkin" | "pr" | "pain" | "quiet" | "week" | "order" | "heavy";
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
