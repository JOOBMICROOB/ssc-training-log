import { addDays } from "../program/program";

/**
 * The day streak: training days done in a row, counted back from today. It is worked out from
 * the logs every time, never stored, so a session logged later repairs it by itself.
 *
 * It should reward training, not punish a slip:
 *  - "done"    at least half of the session logged, or finished: counts;
 *  - "started" something logged, or every exercise marked as not done: neither counts nor breaks;
 *  - "rest"    nothing planned, or frozen by the coach: the same;
 *  - "missed"  nothing logged at all. The last two days stay open to log it after all, and one
 *              missed session per two weeks is forgiven. A second one within two weeks ends it.
 */
export type StreakDay = "done" | "started" | "rest" | "missed";
export type Streak = { streak: number; breakDay: string | null; forgiven: string[]; open: string[] };

export const DONE_FROM = 0.5; // the part of a session that has to be logged
const OPEN_DAYS = 2, FORGIVE_EVERY = 14, LOOK_BACK = 400;

export function walkStreak(kindOf: (date: string) => StreakDay, today: string, from = ""): Streak {
  const out: Streak = { streak: 0, breakDay: null, forgiven: [], open: [] };
  let lastMiss: string | null = null;
  let pending: string[] = []; // only forgiven when there is a streak behind it to save
  for (let i = 0, d = today; i < LOOK_BACK && d >= from; i++, d = addDays(d, -1)) {
    const kind = kindOf(d);
    if (kind === "done") { out.streak++; out.forgiven.push(...pending); pending = []; }
    if (kind !== "missed" || d === today) continue;
    if (i <= OPEN_DAYS) { out.open.push(d); continue; }
    if (lastMiss && addDays(d, FORGIVE_EVERY) > lastMiss) { out.breakDay = d; break; }
    lastMiss = d;
    pending.push(d);
  }
  return out;
}
