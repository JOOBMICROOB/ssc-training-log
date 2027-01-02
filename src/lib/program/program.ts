import { T } from "../i18n";
import { sameExercise } from "./exerciseNames";
import { currentWeekWindow, type Weekday } from "../calc/adherence";
import { fmtKg } from "../calc/records";

/**
 * Training program model.
 *
 * The coach sets a weekly TEMPLATE (which weekday trains what, the exercises and
 * their prescribed sets). The athlete's LOGS (weight/RPE/notes per set, session
 * RPE, pain, finished) are keyed by calendar date and merged onto the template
 * to produce a concrete Session for any day. Session names always follow SBD
 * order (Squat → Bench → Deadlift).
 */

export type MainLift = "squat" | "bench" | "deadlift";

export type SetTemplate = {
  targetReps: string;
  targetRpe: string;
  requiresRpe: boolean;
  targetLoad?: string; // coach-prescribed working weight (kg)
  targetPercent?: string; // coach-prescribed %1RM
  targetSuggest?: string; // advisory working weight (kg) shown as a hint — NOT a cap
  backoffPct?: number; // auto-backdown: sets after the first are this % below the top set's logged load
  linkPct?: number; // linked %: this set's load = (linkEi exercise's top logged set) minus this %
  linkEi?: number; // index (within the day) of the source exercise the linked % reads from
  percentOfMax?: boolean; // %1RM whose kg (rounded to 2.5) is auto-shown from the athlete's 1RM
  fixedLoad?: boolean; // load is fixed — the athlete may only go lighter, with a warning
  toFailure?: boolean; // no target — push to failure and log what you did
  amrap?: boolean; // fixed load + goal RPE; athlete only logs the reps they hit
  timed?: boolean; // a time-based hold — no weight, athlete just marks it done
  holdSeconds?: string; // target duration for a timed set, e.g. "40-60"
};
export type ExerciseTemplate = {
  name: string;
  mainLift: MainLift | null; // null = accessory
  kind: "compound" | "accessory";
  scheme: string; // "Compound · log every set" or a block scheme
  cue?: string; // coach's per-exercise note / cue, shown to the athlete
  clip: boolean; // coach attached a video clip
  video?: string; // the clip URL the athlete can open
  sets: SetTemplate[];
  competition?: boolean; // the actual comp lift (not a paused/tempo/etc. variation)
};
// Coach-prescribed cardio for a day — alongside (or instead of) the lifting.
// kind picks what the value means: a duration, a distance, or an interval scheme.
export type CardioKind = "time" | "distance" | "interval";
// Cardio disciplines the coach can prescribe / the athlete can log.
export const CARDIO_DISCIPLINES = ["Lopen", "Fietsen", "Zwemmen", "Wandelen", "Roeien", "Andere"] as const;
export type CardioItem = { id: string; kind: CardioKind; value: string; note?: string; discipline?: string };
// What the athlete logs against a prescribed cardio item (all optional).
export type CardioLog = { type?: string; time?: string; distance?: string; rpe?: number | null; done?: boolean };
export type SessionCardio = CardioItem & { log: CardioLog };

export type DayTemplate = {
  rest: boolean;
  exercises: ExerciseTemplate[];
  alt?: ExerciseTemplate[]; // optional Option B session (e.g. an injury alternative)
  note?: string; // coach's word of info shown above the A/B picker
  cardio?: CardioItem[]; // coach-prescribed cardio for the day
  // The week's pain alternative (one per week, not tied to a day): attached to every
  // training day of that week, so the athlete can swap ONE day for it.
  pain?: ExerciseTemplate[];
  painNote?: string;
};
/** A = the planned session, B = the day's Option B, P = the week's pain alternative. */
export type SessionOption = "A" | "B" | "P";
export type WeekTemplate = DayTemplate[]; // length 7, index by weekday 0=Sun … 6=Sat

export type SetLog = {
  weightKg?: number | null;
  rpe?: number | null;
  note?: string;
  failed?: boolean;
  done?: boolean; // a timed set the athlete marked complete (no weight)
  heldSeconds?: number | null; // for a timed set — how long the athlete actually held it
  repsDone?: number | null; // for an AMRAP set — the reps the athlete hit at the fixed load
  // Coach-prescribed fixed load, pre-filled on publish. It shows the weight but
  // does NOT count as the athlete's logging until they confirm/edit it.
  prefill?: boolean;
};
export type DayLog = {
  sets?: Record<string, SetLog>; // key `${exIdx}_${setIdx}`
  cardio?: Record<string, CardioLog>; // key = cardio item id → what the athlete logged
  sessionRpe?: number;
  pain?: number;
  finished?: boolean;
  // Session timing (ms epoch), stamped by the athlete app as they log:
  startedAt?: number; // when the 2nd set was logged — the session "starts" here (a
  // single tap could be a misclick, two means they're really training)
  editedAt?: number; // last time any set was touched — the auto-lock waits 2h from here
  remindAt?: number; // ms when a "not everything's logged" push is due (startedAt+1h),
  // cleared once the session is complete/confirmed. The server pushes in a short
  // window after this time; it never writes back, so it can't clobber a log.
  autoLocked?: boolean; // locked automatically (2h untouched), not hand-confirmed
  gymId?: string; // the gym this session was trained at (absent = the main gym)
  // Exercises the athlete marked "not done", keyed like their sets' prefix + index
  // ("0", "B1", "P0"). Newest `at` wins on sync; `off` = undone (a tombstone).
  skipped?: Record<string, { at: number; off?: boolean; reason?: string }>;
};
export type ProgramLogs = Record<string, DayLog>; // key = ISO date

/** Parse a coach load field: "105" → {lo:105,hi:105}; "80-90" → {lo:80,hi:90}; words → null. */
export function parseLoadRange(s?: string): { lo: number; hi: number } | null {
  if (!s) return null;
  const t = s.replace(/,/g, ".");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(?:kg)?\s*[-–]\s*(\d+(?:\.\d+)?)/i);
  if (m) { const lo = parseFloat(m[1]), hi = parseFloat(m[2]); return { lo: Math.min(lo, hi), hi: Math.max(lo, hi) }; }
  const n = parseFloat(t);
  return isFinite(n) ? { lo: n, hi: n } : null;
}

/**
 * The load a set gets when the athlete confirms it without typing a weight: the
 * coach's fixed load (low end of a range), an AMRAP's load, or the kg worked out
 * from a %1RM. Null when the athlete picks the load.
 */
export function prescribedKg(st: { fixedLoad?: boolean; amrap?: boolean; targetLoad?: string; percentOfMax?: boolean; targetSuggest?: string }): number | null {
  if (st.fixedLoad || st.amrap) return parseLoadRange(st.targetLoad)?.lo ?? null;
  return st.percentOfMax ? parseLoadRange(st.targetSuggest)?.lo ?? null : null;
}

/**
 * Reps actually performed on a set: what the athlete logged (repsDone), else the low
 * end of the prescription ("3-5" → 3). NaN when neither is a number ("AMRAP" unlogged).
 * Every RM / PR / e1RM / volume calculation goes through this, so a prescribed 4 that
 * was really 3 counts as a 3.
 */
export function setReps(st: { repsDone?: number | null; targetReps?: string }): number {
  if (st.repsDone != null) return st.repsDone;
  const m = String(st.targetReps ?? "").match(/\d+/);
  return m ? parseInt(m[0], 10) : NaN;
}

type SetFacts = { weightKg?: number | null; prefill?: boolean; failed?: boolean; done?: boolean; repsDone?: number | null };
/** A set the athlete marked "not done": 0 reps and no load. It is settled (nothing left to fill
 *  in, no RPE), but it never counts as logged: not for the week, the streak or the volume. */
export const setNotDone = (st: SetFacts): boolean => st.repsDone === 0 && st.weightKg == null && !st.failed && !st.done;
/** Really logged by the athlete: a load they confirmed, a failed attempt, a timed set or reps. */
export const setLogged = (st: SetFacts): boolean => (st.weightKg != null && !st.prefill) || !!st.failed || !!st.done || (st.repsDone != null && !setNotDone(st));

// --- merged (concrete) session ----------------------------------------------

export type LoggedSet = SetTemplate & {
  key: string;
  weightKg: number | null;
  rpe: number | null;
  note: string;
  failed: boolean;
  done: boolean; // timed set marked complete
  heldSeconds: number | null; // logged hold duration for a timed set
  repsDone: number | null; // reps hit on an AMRAP set
  prefill: boolean; // shown but not yet confirmed by the athlete
  lastWeek: string; // "5 × 137,5 kg @ RPE 8" or "" — reps, load and RPE of the same set last week
  lastWeekKg: number | null; // that set's load as a number (for ↺ seeding / typo checks)
};
export type SessionExercise = {
  name: string;
  mainLift: MainLift | null;
  kind: "compound" | "accessory";
  scheme: string;
  cue?: string; // coach's per-exercise note / cue
  clip: boolean;
  video?: string;
  competition: boolean;
  sets: LoggedSet[];
  setCount: number;
  loggedCount: number;
  lastWeekLabel: string; // header summary of last week's sets, e.g. "3 sets · 5 × 142,5 kg @ RPE 8"
  // Set when this exercise is tracked per gym: the "last" numbers are the last time
  // it was done AT THIS GYM (not simply last week). date null = never done there yet.
  lastAt?: { gym: string; date: string | null };
  // The athlete marked this exercise as not done (optional reason), else null.
  skipped: { reason?: string } | null;
};
export type Session = {
  date: string;
  weekday: number;
  rest: boolean;
  name: string;
  exercises: SessionExercise[];
  setCount: number;
  loggedCount: number;
  rpeRequired: number;
  rpeLogged: number;
  sessionRpe: number | null;
  pain: number | null;
  finished: boolean; // "done" for display: nothing left to log (what is marked "not done" is settled)
  confirmed: boolean; // hand-confirmed or auto-locked — this is what makes it READ-ONLY
  startedAt: number | null; // ms when the 2nd set was logged (the session's clock start)
  editedAt: number | null; // ms of the last edit (auto-lock is 2h after this)
  hasAlt: boolean; // an Option B exists for this day
  hasPain: boolean; // this week has a pain alternative the athlete can swap in
  note: string; // coach's info for the day (shown above the A/B picker)
  option: SessionOption; // which session this is
  cardio: SessionCardio[]; // coach-prescribed cardio + the athlete's log (may be empty)
};

const ORDER: MainLift[] = ["squat", "bench", "deadlift"];
// Local-date string (NOT toISOString, which is UTC and shifts the day in +TZ).
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromISO = (s: string) => new Date(`${s}T00:00:00`);
export const addDays = (s: string, n: number) => {
  const d = fromISO(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};

// Loose lift detection for NAMING ONLY — matches comp lifts AND their variations
// (2CT paused squat, larsen bench, stiff-legged deadlift, RDL…) by substring, so a
// session full of squat variants still reads "SQUAT SESSION" instead of "ACCESSORY".
// PR / volume attribution stays strict (see inferLift) — this never feeds those.
const LIFT_PATTERN: [MainLift, RegExp][] = [
  ["squat", /squat/],
  ["bench", /bench|larsen/],
  ["deadlift", /deadlift|dead ?lift|\brdl\b|romanian|stiff.?leg/],
];
export function looseLift(name: string): MainLift | null {
  const n = name.trim().toLowerCase();
  for (const [lift, re] of LIFT_PATTERN) if (re.test(n)) return lift;
  return null;
}
export function sessionLifts(ex: ExerciseTemplate[]): MainLift[] {
  return ORDER.filter((l) => ex.some((e) => (e.mainLift ?? looseLift(e.name)) === l));
}

/** Session title in SBD order, e.g. "BENCH & DEADLIFT SESSION". */
export function sessionName(ex: ExerciseTemplate[]): string {
  const lifts = sessionLifts(ex);
  if (!lifts.length) return T("ACCESSORY SESSION");
  return T`${lifts.map((l) => l.toUpperCase()).join(" & ")} SESSION`;
}

const BARE_LIFT: Record<MainLift, string[]> = {
  squat: ["squat"],
  bench: ["bench", "bench press", "benchpress"],
  deadlift: ["deadlift", "dead lift"],
};
/** The competition lift for a main movement: a "COMP …" name or the bare name. */
function isCompLift(name: string, mainLift: MainLift | null): boolean {
  if (mainLift == null) return false;
  const n = name.trim().toLowerCase();
  return /^comp\b|^competition\b/.test(n) || BARE_LIFT[mainLift].includes(n);
}

const round2p5 = (kg: number) => Math.round(kg / 2.5) * 2.5;

/** One logged set as "5 × 100 kg @ RPE 8" (reps done, else the prescription then). */
/** Header summary of previous sets: "3 sets · 5 × 100 kg @ RPE 8", or each set listed. */
export function summarizeLastSets(sets: string[]): string {
  const xs = sets.filter(Boolean);
  if (!xs.length) return "";
  return xs.every((x) => x === xs[0]) ? `${xs.length > 1 ? `${T`${xs.length} sets`} · ` : ""}${xs[0]}` : xs.join("  ·  ");
}

export function fmtLastSet(p: SetLog, prescribedReps: string | undefined): string {
  if (p.failed) return T`✕ ${fmtKg(p.weightKg as number)} kg (failed)`;
  const reps = setReps({ repsDone: p.repsDone, targetReps: prescribedReps });
  return `${isFinite(reps) ? `${reps} × ` : ""}${fmtKg(p.weightKg as number)} kg${p.rpe != null ? ` @ RPE ${String(p.rpe).replace(".", ",")}` : ""}`;
}

export function getSession(template: WeekTemplate, logs: ProgramLogs, date: string, option: SessionOption = "A", prevTemplate?: WeekTemplate, oneRm?: Partial<Record<MainLift, number>>, frozen?: Record<string, DayTemplate>, todayISO?: string): Session {
  const weekday = fromISO(date).getDay();
  // Frozen day: the template the athlete actually LOGGED this date against, snapped
  // at first log. Logs are keyed by exercise position, so reading them against a
  // since-edited template misaligns them (sets vanish / attach to the wrong lift).
  // Using the frozen day keeps every logged session readable no matter how the
  // coach later edits or re-publishes the week.
  //
  // BUT only for PAST dates. Today and the future always use the live (freshly
  // published) template: publishing a week must overwrite those days, and an
  // athlete can't legitimately have logged a session before its full program
  // existed — so a frozen snapshot on today/future is stale (a leftover from an
  // earlier/overlapping week) and is ignored. `todayISO` omitted → old behaviour.
  const useFrozen = !!frozen?.[date] && (!todayISO || date < todayISO);
  const day = (useFrozen ? frozen![date] : template[weekday]) ?? { rest: true, exercises: [] };
  const hasAlt = !!day.alt && day.alt.length > 0;
  const hasPain = !day.rest && !!day.pain && day.pain.length > 0;
  // Option B (the injury alternative) and the week's pain alternative (P) each use
  // their own exercises + a "B"/"P"-prefixed log key namespace, so the planned
  // session's logs never collide with them when the athlete switches.
  const usePain = option === "P" && hasPain;
  const useB = !usePain && option === "B" && hasAlt;
  const exSource = usePain ? day.pain! : useB ? day.alt! : day.exercises;
  const kp = usePain ? "P" : useB ? "B" : "";
  const dayLog = logs[date] ?? {};
  const prevLog = logs[addDays(date, -7)] ?? {};
  // "Last week" is only trustworthy when the SAME exercise sat in this slot a week
  // ago. On a fresh block a slot's neighbour was a different movement, which is
  // what showed up as random last-week numbers — so match by exercise name.
  const prevDay = frozen?.[addDays(date, -7)] ?? prevTemplate?.[weekday];
  const prevExSource = prevDay && !prevDay.rest ? (usePain ? prevDay.pain : useB ? prevDay.alt : prevDay.exercises) : undefined;
  const samePrevEx = (ei: number, name: string) => {
    const p = prevExSource?.[ei];
    return !!p && sameExercise(p.name, name);
  };

  let setCount = 0;
  let loggedCount = 0;
  let rpeRequired = 0;
  let rpeLogged = 0;

  const exercises: SessionExercise[] = day.rest
    ? []
    : exSource.map((ex, ei) => {
        const sets: LoggedSet[] = ex.sets.map((st, si) => {
          const key = `${kp}${ei}_${si}`;
          const log = dayLog.sets?.[key] ?? {};
          const weightKg = log.weightKg ?? null;
          const rpe = log.rpe ?? null;
          const failed = log.failed ?? false;
          const done = log.done ?? false;
          const heldSeconds = log.heldSeconds ?? null;
          const repsDone = log.repsDone ?? null;
          const prefill = log.prefill ?? false;
          const prev = samePrevEx(ei, ex.name) ? prevLog.sets?.[key] : undefined;
          setCount++;
          // Athlete-logged = a real weight they confirmed (not a coach prefill), a
          // failed attempt, a timed set marked done, or an AMRAP set's reps. Coach
          // prefills don't count.
          if (setLogged({ weightKg, prefill, failed, done, repsDone })) loggedCount++;
          if (st.requiresRpe) {
            rpeRequired++;
            if (rpe != null) rpeLogged++;
          }
          // Last week's same set: reps actually done (else what was prescribed then),
          // load and RPE. Unconfirmed coach prefills aren't something they did.
          const prevSet = prev?.weightKg != null && !prev.prefill ? prev : undefined;
          const lw = prevSet ? fmtLastSet(prevSet, prevExSource?.[ei]?.sets?.[si]?.targetReps) : "";
          // Auto-backdown: every set after the first is a fixed load computed live
          // from the top set's LOGGED weight, e.g. 10% ⇒ 100 kg top → 90 kg backoffs.
          let targetLoad = st.targetLoad;
          let fixedLoad = st.fixedLoad;
          let targetSuggest = st.targetSuggest;
          if (st.backoffPct != null && si >= 1) {
            const topKg = dayLog.sets?.[`${kp}${ei}_0`]?.weightKg;
            if (topKg != null && topKg > 0) {
              targetLoad = String(round2p5(topKg * (1 - st.backoffPct / 100)));
              fixedLoad = true;
            } else {
              targetLoad = undefined; // top set not logged yet — show the % hint instead
              fixedLoad = false;
            }
          }
          // Tool 1 — linked %: this set's load = the heaviest LOGGED set of the source
          // exercise (linkEi), minus linkPct. Updates live as the source is logged.
          if (st.linkPct != null && st.linkEi != null) {
            const srcSets = dayLog.sets ?? {};
            let topKg = 0;
            for (const k of Object.keys(srcSets)) {
              if (k.startsWith(`${kp}${st.linkEi}_`)) {
                const w = srcSets[k]?.weightKg;
                if (w != null && w > topKg) topKg = w;
              }
            }
            if (topKg > 0) {
              targetLoad = String(round2p5(topKg * (1 - st.linkPct / 100)));
              fixedLoad = true;
            } else {
              targetLoad = undefined; // source not logged yet
              fixedLoad = false;
            }
          }
          // Tool 2 — %1RM auto-load: show the athlete the concrete kg (their 1RM ×
          // the %, rounded to 2.5) as a suggestion, so they don't do the maths.
          if (st.percentOfMax && st.targetPercent && ex.mainLift && !targetSuggest) {
            const rm = oneRm?.[ex.mainLift] ?? 0;
            const pct = parseFloat(st.targetPercent.replace(",", "."));
            if (rm > 0 && isFinite(pct)) targetSuggest = String(round2p5((rm * pct) / 100));
          }
          return { ...st, targetLoad, fixedLoad, targetSuggest, key, weightKg, rpe, note: log.note ?? "", failed, done, heldSeconds, repsDone, prefill, lastWeek: lw, lastWeekKg: prevSet?.weightKg ?? null };
        });
        // Last-week summary for the header — same-exercise only: reps, load and RPE.
        // Identical sets collapse to "3 sets · 5 × 100 kg @ RPE 8"; otherwise each set.
        const prevSets = (samePrevEx(ei, ex.name) ? ex.sets : [])
          .map((_, si) => {
            const p = prevLog.sets?.[`${kp}${ei}_${si}`];
            return p?.weightKg != null && !p.prefill ? fmtLastSet(p, prevExSource?.[ei]?.sets?.[si]?.targetReps) : "";
          })
          .filter(Boolean);
        const lastWeekLabel = summarizeLastSets(prevSets);
        return {
          name: ex.name,
          mainLift: ex.mainLift,
          kind: ex.kind,
          scheme: ex.scheme,
          cue: ex.cue,
          clip: ex.clip,
          video: ex.video,
          // The comp lift: flagged by the coach, or auto-detected from "COMP <lift>".
          // The competition movement: a "COMP …" name or the bare lift name
          // (so "COMP SQUATS", "Competition Squat" and "Squat" all feed the
          // rep-max, while paused/tempo/front variants stay separate).
          competition: ex.competition ?? isCompLift(ex.name, ex.mainLift),
          sets,
          setCount: sets.length,
          loggedCount: sets.filter(setLogged).length,
          lastWeekLabel,
          skipped: (() => { const sk = dayLog.skipped?.[`${kp}${ei}`]; return sk && !sk.off ? { reason: sk.reason } : null; })(),
        };
      });

  const { sets: toLog, setsLeft } = openWork({ exercises });
  return {
    date,
    weekday,
    rest: day.rest,
    name: day.rest ? T("REST DAY") : exSource.length ? sessionName(exSource) : "CARDIO",
    exercises,
    setCount,
    loggedCount,
    rpeRequired,
    rpeLogged,
    sessionRpe: dayLog.sessionRpe ?? null,
    pain: dayLog.pain ?? null,
    // Done = every set logged or marked "not done". A session that locked by itself with sets still open is
    // closed, not done; one the athlete unlocked again is not done either. This is DISPLAY only.
    finished: setsLeft === 0 && (dayLog.finished ?? toLog > 0),
    // What actually locks the session to read-only: a hand-confirm or the 2h
    // auto-lock (both set dayLog.finished === true).
    confirmed: dayLog.finished === true,
    startedAt: dayLog.startedAt ?? null,
    editedAt: dayLog.editedAt ?? null,
    hasAlt,
    hasPain,
    note: usePain ? day.painNote ?? "" : day.note ?? "",
    option: usePain ? "P" : useB ? "B" : "A",
    // The pain alternative replaces the whole day, cardio included.
    cardio: usePain ? [] : (day.cardio ?? []).map((c) => ({ ...c, log: dayLog.cardio?.[c.id] ?? {} })),
  };
}

// --- week view (the day buttons + "sessions this week" list) -----------------

export type WeekDay = {
  date: string;
  weekday: number;
  rest: boolean;
  sessionLabel: string; // "S1" or "REST"
  name: string;
  exerciseCount: number;
  setCount: number;
  loggedCount: number;
  status: "done" | "started" | "upcoming" | "partial" | "rest"; // started = some of it logged, partial = nothing yet
};

export function weekDates(weekStartsOn: Weekday, ref: string): string[] {
  const start = iso(currentWeekWindow(weekStartsOn, fromISO(ref)).start);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function getWeek(
  template: WeekTemplate,
  logs: ProgramLogs,
  weekStartsOn: Weekday,
  ref: string,
  today: string,
  frozen?: Record<string, DayTemplate>,
  // Resolve each date's OWN week template. A displayed week (Mon–Sun) can straddle
  // two program weeks when a block starts mid-week, so each day must read the week
  // that actually covers it — otherwise one week's sessions/logs bleed onto the
  // other's dates. Falls back to the single `template` when not provided.
  resolve?: (date: string) => WeekTemplate,
  // Which session the athlete picked per date (A / B / pain alternative).
  choice?: (date: string) => SessionOption,
): WeekDay[] {
  const dates = weekDates(weekStartsOn, ref);
  let sIdx = 0;
  return dates.map((date) => {
    const s = getSession(resolve ? resolve(date) : template, logs, date, choice?.(date) ?? "A", undefined, undefined, frozen, today);
    const label = s.rest ? "REST" : `S${++sIdx}`;
    const status: WeekDay["status"] = s.rest
      ? "rest"
      : s.finished
        ? "done"
        : s.loggedCount > 0
          ? "started"
        : date > today
          ? "upcoming"
          : "partial";
    return {
      date,
      weekday: s.weekday,
      rest: s.rest,
      sessionLabel: label,
      name: s.name,
      exerciseCount: s.exercises.length,
      setCount: s.setCount,
      loggedCount: s.loggedCount,
      status,
    };
  });
}

/**
 * Adherence counts for the sessions DUE SO FAR this week: from the week-start
 * day up to and including today. Future days aren't counted until they arrive,
 * and it resets each week (previous weeks never carry over) — a real-time
 * "so far this week" figure, not a running backlog.
 */
export function dueSoFarAdherence(
  template: WeekTemplate,
  logs: ProgramLogs,
  weekStartsOn: Weekday,
  today: string,
  frozen?: Record<string, DayTemplate>,
  choice?: (date: string) => SessionOption,
): { setsDone: number; setsTotal: number; rpeDone: number; rpeTotal: number } {
  let d = iso(currentWeekWindow(weekStartsOn, fromISO(today)).start);
  let setsDone = 0;
  let setsTotal = 0;
  let rpeDone = 0;
  let rpeTotal = 0;
  // A training week is 7 days — bound the loop so a date-math slip can never hang.
  for (let i = 0; i < 7 && d <= today; i++) {
    const s = getSession(template, logs, d, choice?.(d) ?? "A", undefined, undefined, frozen);
    if (!s.rest) {
      setsTotal += s.setCount;
      setsDone += s.loggedCount;
      rpeTotal += s.rpeRequired;
      rpeDone += s.rpeLogged;
    }
    d = addDays(d, 1);
  }
  return { setsDone, setsTotal, rpeDone, rpeTotal };
}

/** Adherence counts for a whole (completed) week starting on weekStartISO. */
export function fullWeekCounts(
  template: WeekTemplate,
  logs: ProgramLogs,
  weekStartISO: string,
  frozen?: Record<string, DayTemplate>,
  choice?: (date: string) => SessionOption,
): { setsDone: number; setsTotal: number; rpeDone: number; rpeTotal: number } {
  let d = weekStartISO;
  let setsDone = 0;
  let setsTotal = 0;
  let rpeDone = 0;
  let rpeTotal = 0;
  for (let i = 0; i < 7; i++) {
    const s = getSession(template, logs, d, choice?.(d) ?? "A", undefined, undefined, frozen);
    if (!s.rest) {
      setsTotal += s.setCount;
      setsDone += s.loggedCount;
      rpeTotal += s.rpeRequired;
      rpeDone += s.rpeLogged;
    }
    d = addDays(d, 1);
  }
  return { setsDone, setsTotal, rpeDone, rpeTotal };
}

// --- month view (calendar grid) ---------------------------------------------

export type MonthCell = {
  date: string | null; // null = padding cell
  day: number;
  status: "training" | "logged" | "part" | "rest";
  isToday: boolean;
};

/** Monday-first grid of the given month. */
export function getMonth(
  template: WeekTemplate,
  logs: ProgramLogs,
  year: number,
  month: number, // 0-11
  today: string,
  frozen?: Record<string, DayTemplate>,
  // Resolve each date's OWN week template (so a month spanning different published
  // weeks — or a future month — shows the real sessions, not one week repeated).
  resolve?: (date: string) => WeekTemplate,
  choice?: (date: string) => SessionOption,
): MonthCell[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: MonthCell[] = [];
  for (let i = 0; i < lead; i++) cells.push({ date: null, day: 0, status: "rest", isToday: false });
  for (let d = 1; d <= daysInMonth; d++) {
    const date = iso(new Date(year, month, d));
    const s = getSession(resolve ? resolve(date) : template, logs, date, choice?.(date) ?? "A", undefined, undefined, frozen, today);
    const status: MonthCell["status"] = s.rest ? "rest" : s.finished ? "logged" : s.loggedCount > 0 ? "part" : "training";
    cells.push({ date, day: d, status, isToday: date === today });
  }
  return cells;
}

/**
 * What still has to be logged before a session can be confirmed. An exercise the
 * athlete marked "not done" is settled (a single set too), so its sets and RPEs don't count as open —
 * otherwise a session with a skipped exercise could never be finished. `sets` is how
 * many sets there are to log at all (0 = everything was skipped).
 */
export function openWork(s: Pick<Session, "exercises">): { sets: number; setsLeft: number; rpeLeft: number } {
  const sets = s.exercises.filter((e) => !e.skipped).flatMap((e) => e.sets).filter((st) => !setNotDone(st));
  const logged = sets.filter(setLogged).length;
  const rpeLeft = sets.filter((st) => st.requiresRpe && st.rpe == null && !st.failed).length;
  return { sets: sets.length, setsLeft: sets.length - logged, rpeLeft };
}
/** "12 of 16 sets" once something is logged and something is still open, else "". */
export function partLogged(s: Pick<Session, "exercises">): string {
  const { sets, setsLeft } = openWork(s);
  return setsLeft > 0 && setsLeft < sets ? T`${sets - setsLeft} of ${sets} sets` : "";
}

/** The coach's RPE as one number: "8" → 8, "8,5" → 8.5, a range "7-8" → its middle, 7.5.
 *  Null when there is no number in it. */
export function plannedRpe(goal?: string): number | null {
  const r = parseLoadRange((goal ?? "").replace(/^[^\d]*/, ""));
  const v = r ? Math.round(r.lo + r.hi) / 2 : NaN; // to the nearest half, like the picker
  return v >= 1 && v <= 10 ? v : null;
}
/** The sets that only miss their RPE (the same ones `openWork` counts), with what the coach asked. */
export function openRpes(s: Session): { key: string; name: string; goal: string; rpe: number | null }[] {
  return s.exercises.filter((e) => !e.skipped).flatMap((e) =>
    e.sets.filter((st) => st.requiresRpe && st.rpe == null && !st.failed && !setNotDone(st)).map((st) => ({ key: st.key, name: e.name, goal: st.targetRpe, rpe: plannedRpe(st.targetRpe) })));
}
