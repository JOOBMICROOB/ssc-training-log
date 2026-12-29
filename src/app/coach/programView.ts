import { exName, nameKey } from "../../lib/program/exerciseNames";
import {
  dayDate, weekOrder, toTemplate, toPainTemplate, isAmrapReps, diffDay, movementGroup, rowPresc,
  type DayDiff, type ExGroup, type ExRow, type Week,
} from "./coachProgram";
import { epleyE1rm } from "../../lib/calc/epley";
import { fmtKg } from "../../lib/calc/records";
import { viewDashboard, getSessionFor, loggedDatesForWeek } from "../../lib/data/athleteData";
import { partLogged, type MainLift, type SessionCardio } from "../../lib/program/program";

/** What the program page shows for a week: the plan, with the athlete's real numbers on top. */

export type ViewSet = { reps: string; target: string; loggedKg: number | null; rpe: number | null; note: string; repsDone: number | null };
// `skipped`: the athlete marked this exercise as not done (reason id, "" = none given).
// `row`: the built exercise behind it (absent on a day shown as the athlete swapped it).
export type ViewEx = { rowId: string; row?: ExRow; name: string; mainLift: MainLift | null; colorGroup: ExGroup; scheme: string; sets: ViewSet[]; canSuggest: boolean; suggest: string; skipped?: string | null };
export const SKIP_LABEL: Record<string, string> = { pain: "pain", time: "no time", equipment: "equipment", other: "other" };
// `swap`: the athlete did the day's Option B or the week's pain alternative instead of
// the planned session — the day then shows what they actually did.
export type ViewDay = { dayId: string; weekday: number; date: string | null; rest: boolean; done: boolean; /** "12 of 16 sets", when only some of it is logged */ part: string; note: string; alt?: ExRow[]; exercises: ViewEx[]; sessionRpe: number | null; pain: number | null; diff: DayDiff; cardio: SessionCardio[]; swap?: "B" | "P" };

export const LIFTS: MainLift[] = ["squat", "bench", "deadlift"];
export const LIFT_LABEL: Record<MainLift, string> = { squat: "Squat", bench: "Bench", deadlift: "Deadlift" };
const parseReps = (s: string) => parseInt(s, 10) || 1;
const nf = (n: number) => Math.round(n).toLocaleString("nl-BE");
export const tons = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${nf(kg)} kg`);
export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtDay = (iso: string) => { const d = new Date(`${iso}T00:00:00`); return `${d.getDate()} ${MON[d.getMonth()]}`; };
export const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function fmtRange(startDate?: string) {
  if (!startDate) return "not dated";
  const s = new Date(`${startDate}T00:00:00`); const e = new Date(s); e.setDate(e.getDate() + 6);
  return `${s.getDate()} ${MON[s.getMonth()]} – ${e.getDate()} ${MON[e.getMonth()]}`;
}
export function rowTarget(r: ExRow): string {
  if (isAmrapReps(r.reps)) return `AMRAP · ${r.value || "?"} kg${r.goalRpe ? ` @ RPE ${r.goalRpe}` : ""}`;
  if (r.intensity === "seconds") return `${r.value || "?"} s`;
  if (r.intensity === "backoff") return `−${r.value || "?"}% off top set`;
  if (r.intensity === "linkpct") return `−${r.value || "?"}% linked`;
  if (r.intensity === "load" || r.intensity === "fixed") return `${r.value} kg`;
  // Advisory suggested kg (RPE / % / to-failure rows) shown alongside the target.
  const sug = r.suggest?.trim() ? ` · ~${r.suggest.trim()} kg` : "";
  if (r.intensity === "failure") return `to failure${sug}`;
  if (r.intensity === "percent") return `${r.value}%${sug}`;
  return (r.value ? `RPE ${r.value}` : "") + sug;
}

// Confirmation that what the coach built for a week is exactly what the athlete
// has in their app: compare the built week's template against the athlete's live
// published week (the coach console keeps every live athlete's real app_state in
// sync). "synced" = identical to their app; "stale" = edited since last publish
// (needs a re-publish); "unsent" = never published to them yet.
export type SyncStatus = "synced" | "stale" | "unsent";
export const SYNC_LABEL: Record<SyncStatus, { label: string; why: string }> = {
  synced: { label: "In sync with app", why: "What you see here is exactly what the athlete has in their app." },
  stale: { label: "Edited, not sent yet", why: "You've edited this week since it was last published. Publish it so the athlete sees it too." },
  unsent: { label: "Not published yet", why: "This week isn't in the athlete's app yet." },
};
// Canonical, athlete-facing projection of a week's template so the comparison sees
// only what actually reaches the athlete (exercise, sets, reps, target load/%, RPE,
// scheme flags) — not incidental format drift (fields added to the model over time,
// undefined-vs-absent, number-vs-string). This keeps already-published weeks GREEN
// and only flags a REAL content change made since the last publish.
type CanonSet = Record<string, string | number | boolean | null>;
const canonSet = (s: { targetReps?: string; targetRpe?: string; targetLoad?: string; targetPercent?: string; targetSuggest?: string; fixedLoad?: boolean; backoffPct?: number; linkPct?: number; linkEi?: number; percentOfMax?: boolean; toFailure?: boolean; amrap?: boolean; timed?: boolean; holdSeconds?: string; requiresRpe?: boolean }): CanonSet => ({
  r: String(s.targetReps ?? ""), rpe: String(s.targetRpe ?? ""), load: String(s.targetLoad ?? ""),
  pct: String(s.targetPercent ?? ""), sug: String(s.targetSuggest ?? ""), hs: String(s.holdSeconds ?? ""),
  bo: s.backoffPct ?? null, lp: s.linkPct ?? null, le: s.linkEi ?? null,
  fixed: !!s.fixedLoad, pm: !!s.percentOfMax, tf: !!s.toFailure, am: !!s.amrap, tm: !!s.timed, req: !!s.requiresRpe,
});
const canonEx = (e: { name: string; sets: Parameters<typeof canonSet>[0][] }) => ({ n: exName(e.name), s: e.sets.map(canonSet) });
type CanonCardio = { kind: string; value: string; note?: string; discipline?: string };
type CanonDayIn = { cardio?: CanonCardio[]; rest: boolean; exercises: { name: string; sets: Parameters<typeof canonSet>[0][] }[]; alt?: { name: string; sets: Parameters<typeof canonSet>[0][] }[]; note?: string };
const REST_DAY: CanonDayIn = { rest: true, exercises: [] };
const canonDay = (d: CanonDayIn): string =>
  JSON.stringify(d.rest ? { rest: true } : { ex: d.exercises.map(canonEx), alt: d.alt?.map(canonEx) ?? null, note: (d.note ?? "").trim(), ...(d.cardio?.length ? { cardio: d.cardio.map((c) => [c.kind, c.value.trim(), (c.note ?? "").trim(), c.discipline ?? ""]) } : {}) });

export function weekSyncStatus(athleteId: string, week: Week): SyncStatus | null {
  if (!week.startDate) return null;
  const hasTraining = week.days.some((d) => !d.rest && d.exercises.length > 0);
  if (!hasTraining) return null; // rest-only / empty week — nothing to confirm
  const published = viewDashboard(athleteId).publishedWeeks?.[week.startDate]?.week;
  if (!published) return "unsent";
  const built = toTemplate(week);
  // Already-logged days are intentionally preserved on publish (they keep the
  // athlete's session), so they're excluded from the match — otherwise choosing
  // "update upcoming days only" would forever read "edited". Compare only the
  // still-open days: if every open day matches what the athlete has, it's in sync.
  const logged = new Set(loggedDatesForWeek(athleteId, week.startDate));
  for (let wd = 0; wd < 7; wd++) {
    const date = dayDate(week, wd);
    if (date && logged.has(date)) continue;
    if (canonDay(built[wd] ?? REST_DAY) !== canonDay(published[wd] ?? REST_DAY)) return "stale";
  }
  // The week's pain alternative counts too: edited after publishing → "edited".
  const builtPain = toPainTemplate(week);
  const pubPain = viewDashboard(athleteId).publishedWeeks?.[week.startDate]?.pain;
  const canonPain = (p: typeof builtPain) => JSON.stringify(p ? { ex: p.exercises.map(canonEx), note: (p.note ?? "").trim() } : null);
  if (canonPain(builtPain) !== canonPain(pubPain)) return "stale";
  return "synced";
}

/**
 * Which logged exercise belongs to which built one. Logs are kept by position, so when
 * the plan is edited after the day was logged, the name decides: the numbers stay with
 * the exercise they were done on (or with its slot when it was only renamed).
 */
export function loggedIndex(rows: { name: string }[], logged: { name: string }[]): (number | undefined)[] {
  const key = (x: { name: string }) => nameKey(x.name);
  const built = rows.map(key), done = logged.map(key);
  return built.map((k, i) => {
    const nth = built.slice(0, i).filter((x) => x === k).length;
    const same = done.map((x, j) => (x === k ? j : -1)).filter((j) => j >= 0);
    if (same.length) return same[nth];
    return done[i] !== undefined && !built.includes(done[i]) ? i : undefined;
  });
}

/** `planOnly`: weekdays to show as planned although the athlete swapped that session. */
export function buildDays(week: Week, live: boolean, athleteId: string, prevWeek: Week | null, planOnly: Set<number> = new Set()): ViewDay[] {
  return weekOrder(week).map((wd) => {
    const d = week.days.find((x) => x.weekday === wd)!;
    const date = dayDate(week, wd);
    const dayCardio = d.cardio ?? [];
    const rest = d.rest || (!d.exercises.length && !dayCardio.length);
    // The prescription always comes from what the coach BUILT (so drafts show);
    // the athlete's logged loads (if any) are overlaid on top, by position.
    const found = live && date ? getSessionFor(athleteId, date) : null;
    const swapped = !!found && found.option !== "A";
    const session = rest || (swapped && planOnly.has(wd)) ? null : found;
    const base = { dayId: d.id, weekday: wd, date, rest, done: !!found?.finished, part: found ? partLogged(found) : "", note: d.note ?? "", alt: d.alt };
    // Swapped to Option B / the pain alternative → show the session they really did
    // (its own exercises + logs), not the planned rows with mismatched logs on top.
    if (session && session.option !== "A") {
      return {
        ...base,
        swap: session.option,
        cardio: session.cardio,
        diff: diffDay(d.exercises, null),
        sessionRpe: session.sessionRpe,
        pain: session.pain,
        exercises: session.exercises.map((ex, ei) => ({
          rowId: `${session.option}${ei}`,
          name: ex.name,
          mainLift: ex.mainLift,
          colorGroup: movementGroup(ex),
          skipped: ex.skipped ? ex.skipped.reason ?? "" : null,
          scheme: ex.scheme,
          canSuggest: false,
          suggest: "",
          sets: ex.sets.map((st) => {
            const real = !st.prefill;
            const target = st.targetLoad ? `${st.targetLoad} kg` : st.targetPercent ? `${st.targetPercent}%` : st.targetRpe ? `RPE ${st.targetRpe}` : "";
            return { reps: st.targetReps, target, loggedKg: real ? st.weightKg : null, rpe: real ? st.rpe : null, note: st.note ?? "", repsDone: real ? st.repsDone ?? null : null };
          }),
        })),
      };
    }
    // Diff vs the same weekday last week (null prevWeek ⇒ block's first week).
    const prevRows = prevWeek ? (() => { const pd = prevWeek.days.find((p) => p.weekday === wd); return pd && !pd.rest ? pd.exercises : []; })() : null;
    const at = session ? loggedIndex(d.exercises, session.exercises) : [];
    return {
      ...base,
      // As built, so an edit shows at once; what the athlete logged is matched by id.
      cardio: [
        ...dayCardio.map((c) => ({ ...c, log: session?.cardio.find((x) => x.id === c.id)?.log ?? {} })),
        ...(session?.cardio.filter((x) => Object.keys(x.log ?? {}).length && !dayCardio.some((c) => c.id === x.id)) ?? []),
      ],
      diff: diffDay(d.exercises, prevRows),
      sessionRpe: session?.sessionRpe ?? null,
      pain: session?.pain ?? null,
      exercises: d.exercises.map((r, ei) => {
        const sEx = at[ei] !== undefined ? session?.exercises[at[ei]!] : undefined;
        // A suggested kg is only meaningful when the row doesn't already carry a
        // concrete number (RPE / %1RM / to-failure rows) — same rule as rowToEx.
        const canSuggest = !isAmrapReps(r.reps) && (r.intensity === "rpe" || r.intensity === "percent" || r.intensity === "failure");
        return {
          rowId: r.id,
          row: r,
          name: r.name,
          mainLift: r.mainLift,
          colorGroup: movementGroup(r),
          skipped: sEx?.skipped ? sEx.skipped.reason ?? "" : null,
          scheme: r.scheme,
          canSuggest,
          suggest: r.suggest ?? "",
          sets: Array.from({ length: r.sets }, (_, si) => {
            const st = sEx?.sets[si];
            const real = st && !st.prefill;
            return { reps: r.intensity === "seconds" || isAmrapReps(r.reps) ? "" : r.reps, target: rowTarget(r), loggedKg: real ? st!.weightKg : null, rpe: real ? st!.rpe : null, note: st?.note ?? "", repsDone: real ? (st!.repsDone ?? null) : null };
          }),
        };
      }),
    };
  });
}

export type LiftStat = { planned: number; loggedSets: number; vol: number; e1rm: number };
export function computeStats(days: ViewDay[]) {
  const base: Record<MainLift, LiftStat> = {
    squat: { planned: 0, loggedSets: 0, vol: 0, e1rm: 0 },
    bench: { planned: 0, loggedSets: 0, vol: 0, e1rm: 0 },
    deadlift: { planned: 0, loggedSets: 0, vol: 0, e1rm: 0 },
  };
  for (const dv of days)
    for (const ex of dv.exercises) {
      if (!ex.mainLift) continue;
      const b = base[ex.mainLift];
      for (const s of ex.sets) {
        b.planned += 1;
        if (s.loggedKg == null) continue;
        const reps = parseReps(s.reps);
        b.loggedSets += 1;
        b.vol += s.loggedKg * reps;
        b.e1rm = Math.max(b.e1rm, epleyE1rm(s.loggedKg, reps));
      }
    }
  const totalVol = LIFTS.reduce((s, l) => s + base[l].vol, 0);
  return { base, totalVol, anyLogged: totalVol > 0 };
}


/** "5 @ RPE 8", "8 to failure", "40-60 s". */
export const setLine = (reps: string, target: string) => (!reps || !target ? reps || target : `${reps} ${/^to /.test(target) ? "" : "@ "}${target}`);

/** The same exercise a week earlier: what was planned and what was lifted. Null when it wasn't there. */
export function lastWeekLine(prevWeek: Week | null, weekday: number, rows: ExRow[], at: number, athleteId: string, live: boolean): string | null {
  const d = prevWeek?.days.find((x) => x.weekday === weekday);
  if (!prevWeek || !d || d.rest) return null;
  const key = (x: { name: string }) => nameKey(x.name);
  const nth = rows.slice(0, at).filter((x) => key(x) === key(rows[at])).length;
  const i = d.exercises.map((x, j) => (key(x) === key(rows[at]) ? j : -1)).filter((j) => j >= 0)[nth];
  if (i === undefined) return null;
  const date = dayDate(prevWeek, weekday);
  const s = live && date ? getSessionFor(athleteId, date) : null;
  const li = s?.option === "A" ? loggedIndex(d.exercises, s.exercises)[i] : undefined;
  const kg = li === undefined ? [] : s!.exercises[li].sets.filter((x) => x.weightKg != null && !x.prefill).map((x) => fmtKg(x.weightKg as number));
  return `${d.exercises[i].sets} × ${d.exercises[i].reps} · ${rowPresc(d.exercises[i])}${kg.length ? ` · did ${kg.join(" · ")} kg` : ""}`;
}
