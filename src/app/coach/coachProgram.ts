/**
 * Coach-side program model for the builder. A program is mesocycles → weeks →
 * days → exercise rows. It seeds from the athlete's built-in DEFAULT_WEEK so the
 * builder opens showing what the athlete already trains, and `toTemplate` maps a
 * built week back to the athlete `WeekTemplate` that `publishProgramWeek` writes
 * — so "Publish week to athlete" flows straight to the phone app.
 */
import { nameKey, resolveName, sameExercise, standardName } from "../../lib/program/exerciseNames";
import { DEFAULT_WEEK } from "../../lib/program/seedProgram";
import { addDays, looseLift } from "../../lib/program/program";
export { looseLift };
import { getSharedData, sealed, setSharedData, viewDashboard } from "../../lib/data/athleteData";
import { inferLift } from "../../lib/program/deriveRecords";
import { stepRow } from "./progression";
import type { ExerciseTemplate, MainLift, WeekTemplate, CardioItem } from "../../lib/program/program";
export type { CardioItem, CardioKind } from "../../lib/program/program";
export { CARDIO_DISCIPLINES } from "../../lib/program/program";
import reneeProgram from "./reneeProgram.json";
import liezeProgram from "./liezeProgram.json";
import stefProgram from "./stefProgram.json";
import zitaProgram from "./zitaProgram.json";
import merelProgram from "./merelProgram.json";
import nielsProgram from "./nielsProgram.json";
import phebeProgram from "./phebeProgram.json";
import woutProgram from "./woutProgram.json";

export type IntensityType = "rpe" | "percent" | "load" | "fixed" | "failure" | "seconds" | "backoff" | "linkpct";

/** The Reps-column sentinel that turns a row into an AMRAP set. */
export const AMRAP_REPS = "AMRAP";
export const isAmrapReps = (reps: string | undefined) => (reps ?? "").trim().toUpperCase() === AMRAP_REPS;
export type ExRow = {
  id: string;
  name: string;
  cue: string;
  video: string;
  sets: number;
  reps: string;
  intensity: IntensityType;
  value: string;
  suggest?: string; // advisory working weight (kg) shown to the athlete as a hint
  goalRpe?: string; // for an AMRAP row (reps === AMRAP): the goal RPE at the fixed load
  linkEi?: number; // for intensity "linkpct": index (in the day) of the source exercise
  // Perceived-RPE prompt on the athlete's app. "auto" = on for SBD lifts + their
  // variations (tempo/paused/RDL…), off for isolation; "each" = every set; "last" =
  // one RPE for the whole exercise (rated on the last set); "off" = never ask.
  rpeMode?: RpeMode;
  scheme: string;
  mainLift: MainLift | null;
};
export type RpeMode = "auto" | "each" | "last" | "off";
export const RPE_MODES: RpeMode[] = ["auto", "each", "last", "off"];
export const RPE_MODE_LABEL: Record<RpeMode, string> = { auto: "Auto", each: "Every set", last: "Last set", off: "Off" };
/**
 * The RPE mode that actually applies to a row: an explicit per-instance choice wins,
 * else this exercise's saved default (set via "always for this exercise"), else auto.
 */
export function effectiveRpeMode(row: { name: string; rpeMode?: RpeMode }): RpeMode {
  if (row.rpeMode && row.rpeMode !== "auto") return row.rpeMode;
  const db = getExerciseRpe(row.name);
  return db && db !== "auto" ? db : "auto";
}
/** Resolve a row's perceived-RPE behaviour (whether to ask, and once vs every set). */
export function resolveRpe(row: { name: string; rpeMode?: RpeMode }): { ask: boolean; once: boolean } {
  const mode = effectiveRpeMode(row);
  if (mode === "off") return { ask: false, once: false };
  if (mode === "each") return { ask: true, once: false };
  if (mode === "last") return { ask: true, once: true };
  return { ask: looseLift(row.name) != null, once: false }; // auto: SBD + variations
}
/** Human summary of what a row's RPE will do — used to show the resolved "auto" value. */
export function rpeSummary(row: { name: string; rpeMode?: RpeMode }): string {
  const { ask, once } = resolveRpe(row);
  return ask ? (once ? "last set" : "every set") : "off";
}
/** This exercise's saved global RPE default (by name), if any. */
export function getExerciseRpe(name: string): RpeMode | undefined {
  return loadExercises().find((x) => sameExercise(x.name, name))?.rpe;
}
/** Save "always for this exercise" — the default used whenever this exercise is on auto. */
export function setExerciseRpe(name: string, mode: RpeMode) {
  const list = loadExercises();
  const i = list.findIndex((x) => sameExercise(x.name, name));
  if (i >= 0) { const next = [...list]; next[i] = { ...next[i], rpe: mode }; saveExercises(next); }
  else saveExercises([{ id: uid("ex"), name: name.trim(), group: inferGroup(inferLift(name)), rpe: mode }, ...list]);
}
export type Day = { id: string; weekday: number; rest: boolean; exercises: ExRow[]; alt?: ExRow[]; note?: string; cardio?: CardioItem[] };
// `pain`: the week's pain alternative — one extra session, not tied to a day, that the
// athlete may swap in for ONE training day of the week when pain is too high.
export type Week = { id: string; name: string; status: "draft" | "published"; days: Day[]; startDate?: string; hidden?: boolean; pain?: ExRow[]; painNote?: string };
export type Mesocycle = { id: string; name: string; color: string; weeks: Week[]; hidden?: boolean };
export type Program = { athleteId: string; mesocycles: Mesocycle[]; currentWeekId?: string; seedVersion?: number };

export type ExGroup = "squat" | "bench" | "deadlift" | "pull" | "accessory";
export type DbExercise = { id: string; name: string; group: ExGroup; video?: string; rpe?: RpeMode };

/** Which database column an exercise belongs to, inferred from its main lift. */
export function inferGroup(mainLift: MainLift | null): ExGroup {
  return mainLift ?? "accessory";
}

// Back / vertical-and-horizontal pull work — rows, pulldowns, pull-/chin-ups,
// face pulls, pull-throughs. Its own colour group; everything unmatched that
// isn't a main lift stays "accessory".
const PULL_RE =
  /\b(rows?|pulldowns?|lat\s*pull|pull-?ups?|chin-?ups?|face\s*pulls?|pull-?throughs?|pull-?ins?|pendlay|seal\s*row|t-?bar)\b/i;

// Colour families — broad, by NAME, so every variation lands with its lift:
//  · squat: paused/tempo/front/box/pin/pause/hack/belt/SSB/split squat…
//  · bench: paused/tempo/midgrip/close-grip/larsen/spoto/floor/board bench&press…
//  · deadlift: RDL, romanian, stiff-leg/SLDL, deficit, rack/block pull, sumo,
//    snatch-grip, good-morning…
// This drives COLOUR only (not PR attribution), so it can be generous without
// risking inflated 1RMs. Deadlift is tested first so "rack pull" reads as a
// deadlift variation, not generic back/pull.
const SQUAT_RE = /\bsquat/i;
const BENCH_RE = /\bbench|larsen|spoto|floor\s*press|board\s*press/i;
const DEAD_RE = /dead\s*lift|deadlift|\brdl\b|romanian|\bsldl\b|stiff.?leg|deficit|rack\s*pull|block\s*pull|snatch.?grip|good\s*morning/i;

/**
 * Movement group for colour-coding the viewer, by exercise NAME so that every
 * variation (paused/tempo squats, larsen bench, RDLs, rack pulls…) colours with
 * its main lift. A leg press / accessory matches none of the families and stays
 * neutral. Independent of the stored main-lift tag, so a mis-tag can't mislead.
 */
export function movementGroup(ex: { name: string; mainLift: MainLift | null; competition?: boolean }): ExGroup {
  const n = ex.name;
  if (DEAD_RE.test(n)) return "deadlift";
  if (SQUAT_RE.test(n)) return "squat";
  if (BENCH_RE.test(n)) return "bench";
  if (PULL_RE.test(n)) return "pull";
  return "accessory";
}

// Monday-first weekday order for display (0=Sun … 6=Sat).
/** Set schemes the coach can tag a row with — shown on the athlete's app too. */
export const SCHEMES = ["Warm-up", "Top set", "Working set", "Back-off", "Auto backdown", "M.Fatigue", "Fatigue", "Accessory", "Optional", "Timed"] as const;
export type Scheme = (typeof SCHEMES)[number];

export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const WEEKDAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

let SEQ = 0;
export const uid = (p = "id") => `${p}_${Date.now().toString(36)}_${(SEQ++).toString(36)}`;

// --- dates -------------------------------------------------------------------
/** The Monday on or before the given date. */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  const off = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  return addDays(iso, -off);
}
/** The weekday (0=Sun … 6=Sat) a dated week begins on — its start day. */
export function startWeekday(week: Week): number | null {
  return week.startDate ? new Date(`${week.startDate}T00:00:00`).getDay() : null;
}
/** Display order of the 7 weekdays, beginning on the week's chosen start day. */
export function weekOrder(week: Week): number[] {
  const sw = startWeekday(week);
  if (sw == null) return WEEK_ORDER;
  return Array.from({ length: 7 }, (_, i) => (sw + i) % 7);
}
/** Real date for a weekday within a dated week that starts on any day. */
export function dayDate(week: Week, weekday: number): string | null {
  if (!week.startDate) return null;
  const sw = new Date(`${week.startDate}T00:00:00`).getDay();
  const pos = (weekday - sw + 7) % 7;
  return addDays(week.startDate, pos);
}
export const nextWeekStart = (startDate?: string) => (startDate ? addDays(startDate, 7) : undefined);

/** A block whose last week is behind us. Never the running one, also not when nothing follows it. */
export function blockIsOver(p: Program, m: Mesocycle, todayIso: string): boolean {
  const current = weekForToday(p, todayIso);
  return m.weeks.every((w) => w.id !== current && !!w.startDate && addDays(w.startDate, 6) < todayIso);
}
/** Where to land in a program: the block and week of today, else the last block. */
export function landingWeek(p: Program, todayIso: string): { meso: Mesocycle; week: Week } {
  const current = weekForToday(p, todayIso);
  const meso = p.mesocycles.find((m) => m.weeks.some((w) => w.id === current)) ?? p.mesocycles[p.mesocycles.length - 1];
  return { meso, week: meso.weeks.find((w) => w.id === current) ?? meso.weeks[meso.weeks.length - 1] };
}

/** The week that contains `todayIso` (latest dated week starting on/before it). */
export function weekForToday(p: Program, todayIso: string): string | undefined {
  let chosen: { id: string; start: string } | undefined;
  for (const m of p.mesocycles)
    for (const w of m.weeks) {
      if (!w.startDate || w.startDate > todayIso) continue;
      if (!chosen || w.startDate > chosen.start) chosen = { id: w.id, start: w.startDate };
    }
  return chosen?.id ?? p.currentWeekId;
}

// --- converters --------------------------------------------------------------
function exToRow(ex: ExerciseTemplate): ExRow {
  const first = ex.sets[0];
  const amrap = !!first?.amrap;
  const intensity: IntensityType = first?.linkPct != null
    ? "linkpct"
    : first?.backoffPct != null
    ? "backoff"
    : first?.timed
    ? "seconds"
    : first?.toFailure
      ? "failure"
      : !amrap && (first?.fixedLoad || first?.targetLoad)
        ? "fixed"
        : first?.targetPercent
          ? "percent"
          : "rpe";
  // AMRAP: load lives in the Value column, goal RPE in the Suggest column.
  const value =
    amrap ? first?.targetLoad ?? "" : intensity === "linkpct" ? String(first?.linkPct ?? "") : intensity === "backoff" ? String(first?.backoffPct ?? "") : intensity === "seconds" ? first?.holdSeconds ?? "" : intensity === "fixed" ? first?.targetLoad ?? "" : intensity === "percent" ? first?.targetPercent ?? "" : intensity === "failure" ? "" : first?.targetRpe ?? "";
  return {
    id: uid("ex"),
    name: ex.name,
    cue: "",
    video: ex.video ?? (ex.clip ? "https://" : ""),
    sets: ex.sets.length || 1,
    reps: amrap ? AMRAP_REPS : first?.targetReps ?? "",
    intensity,
    value,
    suggest: amrap ? "" : first?.targetSuggest ?? "",
    goalRpe: amrap ? first?.targetRpe ?? "" : undefined,
    linkEi: first?.linkEi,
    scheme: "Top set",
    mainLift: ex.mainLift,
  };
}

function rowToEx(row: ExRow): ExerciseTemplate {
  // Safety net: if the coach didn't pick a main lift but the name is clearly a
  // comp/main lift ("comp squat" / "squat"…), tag it so PRs, progress and volume
  // all attribute it correctly. Variations (paused, RDL…) stay accessories.
  const mainLift = row.mainLift ?? inferLift(row.name);
  // AMRAP is chosen in the Reps column; intensity stays RPE (the goal RPE), the
  // load is fixed (Value column), and the athlete only logs the reps they hit.
  const amrap = isAmrapReps(row.reps);
  // Perceived RPE: coach-controlled per exercise (see resolveRpe). "last" mode asks
  // once, on the final set of the exercise, instead of every set.
  const rpe = resolveRpe(row);
  const nSets = Math.max(1, row.sets);
  const rpeForSet = (si: number) => !amrap && rpe.ask && (!rpe.once || si === nSets - 1);
  // "load" (legacy) and "fixed" are the same now — a prescribed working weight.
  const fixed = row.intensity === "fixed" || row.intensity === "load";
  const failure = row.intensity === "failure";
  const timed = row.intensity === "seconds";
  const backoff = row.intensity === "backoff";
  const backoffPct = backoff ? parseFloat(String(row.value).replace(",", ".")) : NaN;
  const percent = row.intensity === "percent";
  const link = row.intensity === "linkpct";
  const linkPct = link ? parseFloat(String(row.value).replace(",", ".")) : NaN;
  const sets = Array.from({ length: nSets }, (_, si) => ({
    targetReps: row.reps,
    // AMRAP carries the goal RPE (advisory — the athlete only logs their reps).
    targetRpe: amrap ? row.goalRpe?.trim() ?? "" : row.intensity === "rpe" ? row.value : "",
    requiresRpe: rpeForSet(si),
    amrap: amrap || undefined,
    // Carry the coach's prescription through to the athlete's set. AMRAP prescribes
    // the fixed working load (entered in the Value column).
    targetLoad: fixed || amrap ? row.value : undefined,
    targetPercent: percent ? row.value : undefined,
    // %1RM auto-shows the concrete kg (rounded to 2.5) from the athlete's 1RM.
    percentOfMax: percent || undefined,
    // Advisory suggested load — only meaningful when there isn't already a fixed
    // load (RPE / %1RM / to-failure rows). Shown to the athlete as a hint, not a cap.
    targetSuggest: !fixed && !backoff && !link && !amrap && row.suggest?.trim() ? row.suggest.trim() : undefined,
    // Auto-backdown: sets after set 1 are this % below the top set's logged load.
    backoffPct: backoff && isFinite(backoffPct) ? backoffPct : undefined,
    // Linked %: this exercise's load = source exercise's top logged set minus this %.
    linkPct: link && isFinite(linkPct) ? linkPct : undefined,
    linkEi: link && row.linkEi != null ? row.linkEi : undefined,
    fixedLoad: fixed || undefined,
    toFailure: failure || undefined,
    timed: timed || undefined,
    holdSeconds: timed ? row.value : undefined,
  }));
  return {
    name: row.name,
    mainLift,
    kind: mainLift ? "compound" : "accessory",
    scheme: row.scheme,
    cue: row.cue?.trim() || undefined,
    clip: !!row.video && row.video !== "https://",
    video: row.video && row.video !== "https://" ? row.video : undefined,
    sets,
  };
}

/** Athlete WeekTemplate (7 weekday slots) built from a coach Week's days. */
export function toTemplate(week: Week): WeekTemplate {
  return Array.from({ length: 7 }, (_, wd) => {
    const day = week.days.find((d) => d.weekday === wd);
    const cardio = day?.cardio?.filter((c) => c.value.trim() || c.note?.trim() || c.discipline);
    // A day is training if it has exercises OR cardio — cardio-only days count too.
    if (!day || day.rest || (day.exercises.length === 0 && !(cardio && cardio.length))) return { rest: true, exercises: [] };
    const alt = day.alt && day.alt.length ? day.alt.map(rowToEx) : undefined;
    return { rest: false, exercises: day.exercises.map(rowToEx), alt, note: day.note?.trim() || undefined, cardio: cardio && cardio.length ? cardio : undefined };
  });
}

/** The week's pain alternative as the athlete receives it (undefined when none). */
export function toPainTemplate(week: Week): { exercises: ExerciseTemplate[]; note?: string } | undefined {
  const rows = (week.pain ?? []).filter((r) => r.name.trim());
  return rows.length ? { exercises: rows.map(rowToEx), note: week.painNote?.trim() || undefined } : undefined;
}

function daysFromDefault(): Day[] {
  return WEEK_ORDER.map((wd) => {
    const d = DEFAULT_WEEK[wd];
    return {
      id: uid("day"),
      weekday: wd,
      rest: d.rest || d.exercises.length === 0,
      exercises: d.exercises.map(exToRow),
    };
  });
}

function seedWeek(name: string, status: Week["status"]): Week {
  return { id: uid("wk"), name, status, days: daysFromDefault() };
}

/** A fresh block (one week from the default layout) optionally dated. */
export function newMesocycle(name: string, startDate?: string): Mesocycle {
  return { id: uid("meso"), name, color: "#5980a6", weeks: [{ id: uid("wk"), name: "WEEK 1", status: "draft", days: daysFromDefault(), startDate }] };
}

function seedProgram(athleteId: string): Program {
  // A few athletes' first blocks are coded seeds.
  if (athleteId === "RS1203") return structuredClone(reneeProgram) as Program;
  if (athleteId === "LV222") return structuredClone(liezeProgram) as Program;
  if (athleteId === "SB428") return structuredClone(stefProgram) as Program;
  if (athleteId === "ZITA") return structuredClone(zitaProgram) as Program;
  // Merel's Block 1 (Week 1, 5 sessions) — a coach draft ready to publish. Matched
  // case-insensitively and stamped with her real code so it loads whatever the
  // profile stores ("Merel" / "MEREL").
  if (athleteId.toUpperCase() === "MEREL") return { ...(structuredClone(merelProgram) as Program), athleteId };
  if (athleteId.toUpperCase() === "NIELSV") return { ...(structuredClone(nielsProgram) as Program), athleteId };
  if (athleteId.toUpperCase() === "PHEBE") return { ...(structuredClone(phebeProgram) as Program), athleteId };
  if (athleteId.toUpperCase() === "WOUTVA") return { ...(structuredClone(woutProgram) as Program), athleteId };
  // Everyone else: a blank Week 1 dated to THIS week, so the moment the coach
  // adds sessions they land on the calendar / grid for that athlete. It only
  // counts as "planned" once it has real training days (no dummy content).
  const n = new Date();
  const todayIso = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  const w1: Week = { ...seedWeek("WEEK 1", "draft"), startDate: mondayOf(todayIso) };
  return {
    athleteId,
    currentWeekId: w1.id,
    mesocycles: [{ id: uid("meso"), name: "BLOCK 1", color: "#5980a6", weeks: [w1] }],
  };
}

// --- exercise database -------------------------------------------------------
const DB_SEED: DbExercise[] = [
  { id: "db_compsq", name: "Competition Squat", group: "squat" },
  { id: "db_highbar", name: "High-Bar Squat", group: "squat" },
  { id: "db_front", name: "Front Squat", group: "squat" },
  { id: "db_pause", name: "Pause Squat", group: "squat" },
  { id: "db_tempo", name: "Tempo Squat", group: "squat" },
  { id: "db_hack", name: "Hack Squat", group: "squat" },
  { id: "db_compbn", name: "Competition Bench", group: "bench" },
  { id: "db_larsen", name: "Larsen Bench Press", group: "bench" },
  { id: "db_cgbn", name: "Close-Grip Bench", group: "bench" },
  { id: "db_incdb", name: "Incline DB Press", group: "bench" },
  { id: "db_compdl", name: "Competition Deadlift", group: "deadlift" },
  { id: "db_rdl", name: "Romanian Deadlift", group: "deadlift" },
  { id: "db_deficit", name: "Deficit Deadlift", group: "deadlift" },
  { id: "db_row", name: "Chest-Supported Row", group: "pull" },
  { id: "db_pulldown", name: "Supinated Grip Pulldown", group: "pull" },
  { id: "db_facepull", name: "Face Pull", group: "pull" },
  { id: "db_legpress", name: "Leg Press", group: "accessory" },
  { id: "db_legcurl", name: "Lying Leg Curl", group: "accessory" },
  { id: "db_legext", name: "Leg Extension", group: "accessory" },
  { id: "db_lateral", name: "Lateral Raises", group: "accessory" },
  { id: "db_tricep", name: "Tricep Extension", group: "accessory" },
  { id: "db_calf", name: "Standing Calf Raise", group: "accessory" },
];

const groupToLift: Record<ExGroup, MainLift | null> = { squat: "squat", bench: "bench", deadlift: "deadlift", pull: null, accessory: null };

export function dbToRow(ex: DbExercise): ExRow {
  const isMain = ex.group === "squat" || ex.group === "bench" || ex.group === "deadlift";
  return {
    id: uid("ex"),
    name: ex.name.toUpperCase(),
    cue: "",
    video: ex.video ?? "",
    sets: 3,
    reps: isMain ? "3" : "10",
    intensity: "rpe",
    value: "8",
    scheme: "Top set",
    mainLift: groupToLift[ex.group],
  };
}

export function blankRow(): ExRow {
  return { id: uid("ex"), name: "NEW EXERCISE", cue: "", video: "", sets: 3, reps: "8", intensity: "rpe", value: "8", scheme: "Top set", mainLift: null };
}

// --- persistence -------------------------------------------------------------
// Programs live in MEMORY on this device. The cloud (the coach's own
// app_state.coachPrograms) is the truth and is pulled before the console renders;
// localStorage only buffers edits the cloud hasn't confirmed yet (coachProgramSync).
// Keeping ~30 full programs in localStorage is what filled the ~5 MB quota.
// `ssc.coach.program.v2.*` is the OLD per-device copy — coachProgramSync backs it up
// to the cloud and then clears it (never read here any more).
export const LEGACY_PROG_PREFIX = "ssc.coach.program.v2.";
const progMem = new Map<string, string>();
/** The program currently held for this athlete, exactly as stored (no seeding). */
export function peekStoredProgram(athleteId: string): Program | null {
  try {
    const raw = progMem.get(athleteId);
    return raw ? (JSON.parse(raw) as Program) : null;
  } catch {
    return null;
  }
}
/** Forget every held program (sign-out — the next coach starts clean). */
export function clearProgramMemory() {
  progMem.clear();
}

const hasTraining = (w: Week) => w.days.some((d) => !d.rest && (d.exercises.length > 0 || (d.cardio?.length ?? 0) > 0));
/**
 * Give any undated week that already has training content a date, so weeks built
 * before dating existed (or on an older app) still land on the calendar / grid.
 * Dates run sequentially from this Monday.
 */
function ensureDated(p: Program): Program {
  const n = new Date();
  let cursor = mondayOf(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`);
  let changed = false;
  const mesocycles = p.mesocycles.map((m) => ({
    ...m,
    weeks: m.weeks.map((w) => {
      if (w.startDate) { cursor = addDays(w.startDate, 7); return w; }
      if (!hasTraining(w)) return w;
      changed = true;
      const dated = { ...w, startDate: cursor };
      cursor = addDays(cursor, 7);
      return dated;
    }),
  }));
  return changed ? { ...p, mesocycles } : p;
}

/** Any block with at least one real training day. */
function programHasTraining(p: Program): boolean {
  return p.mesocycles.some((m) => m.weeks.some(hasTraining));
}

/** Rebuild a coach week (weekday-ordered days) from an athlete's published WeekTemplate. */
function daysFromTemplate(week: WeekTemplate): Day[] {
  return WEEK_ORDER.map((wd) => {
    const d = week[wd];
    if (!d || d.rest || (!d.exercises.length && !d.cardio?.length)) return { id: uid("day"), weekday: wd, rest: true, exercises: [] };
    return { id: uid("day"), weekday: wd, rest: false, exercises: d.exercises.map(exToRow), alt: d.alt?.map(exToRow), note: d.note, ...(d.cardio?.length ? { cardio: d.cardio } : {}) };
  });
}

/**
 * Recover a coach program from what the athlete actually has published. Coach drafts
 * live only in `coachPrograms`; if that's ever lost (a stale device wiping it, cache
 * clear…) the athlete's `publishedWeeks` still hold the whole block, so we rebuild the
 * builder view from those. Returns null when the athlete has nothing published.
 */
function programFromPublished(athleteId: string, after = ""): Program | null {
  let published: NonNullable<ReturnType<typeof viewDashboard>["publishedWeeks"]>;
  try { published = viewDashboard(athleteId).publishedWeeks ?? {}; } catch { return null; }
  const keys = Object.keys(published).filter((k) => k > after).sort();
  if (!keys.length) return null;
  const weeks: Week[] = keys.map((startDate, i) => ({
    id: uid("wk"),
    name: published[startDate].weekName || `WEEK ${i + 1}`,
    status: "published" as const,
    startDate,
    days: daysFromTemplate(published[startDate].week),
    ...(published[startDate].pain?.exercises.length ? { pain: published[startDate].pain!.exercises.map(exToRow), painNote: published[startDate].pain!.note } : {}),
  }));
  if (!weeks.some(hasTraining)) return null;
  const blockName = published[keys[0]].blockName || "BLOCK 1";
  return { athleteId, currentWeekId: weeks[0].id, mesocycles: [{ id: uid("meso"), name: blockName, color: "#5980a6", weeks }] };
}

/** The athlete's published weeks starting after `after`, rebuilt as builder weeks
 *  (one block) — used to put published weeks back into a builder program that lost them. */
export function publishedWeeksAsProgram(athleteId: string, after = ""): Program | null {
  return programFromPublished(athleteId, after);
}

/** If a program has no training, try to recover it from the athlete's published weeks. */
function recoverIfEmpty(athleteId: string, program: Program): Program {
  if (programHasTraining(program)) return program;
  const rec = programFromPublished(athleteId);
  if (rec) { saveProgramLocalOnly(rec); return rec; }
  return program;
}

export function loadProgram(athleteId: string): Program {
  try {
    const raw = progMem.get(athleteId);
    if (raw) {
      const parsed = JSON.parse(raw) as Program;
      // Merel's program was revised — force the newer seed to replace a cached older
      // one (v1) exactly once, so opening her builder before the update doesn't shadow it.
      if (athleteId.toUpperCase() === "MEREL" && (parsed.seedVersion ?? 0) < 2) {
        const fresh = seedProgram(athleteId);
        saveProgramLocalOnly(fresh);
        return fresh;
      }
      // Wout's stencil replaces his not-yet-started off-season block once (coach OK'd
      // the overwrite). Stays local until he edits it, which then syncs it up.
      if (athleteId.toUpperCase() === "WOUTVA" && (parsed.seedVersion ?? 0) < 2) {
        const fresh = seedProgram(athleteId);
        saveProgramLocalOnly(fresh);
        return fresh;
      }
      // A blank cached program (e.g. from opening a seeded athlete on an older
      // build) must not shadow their real backfilled block — fall back to the seed.
      if (!programHasTraining(parsed) && (athleteId === "RS1203" || athleteId === "LV222" || athleteId === "SB428" || athleteId === "ZITA" || athleteId.toUpperCase() === "MEREL" || athleteId.toUpperCase() === "NIELSV" || athleteId.toUpperCase() === "PHEBE" || athleteId.toUpperCase() === "WOUTVA")) {
        const seed = seedProgram(athleteId);
        saveProgramLocalOnly(seed);
        return seed;
      }
      const migrated = ensureDated(parsed);
      // Local-only: dating is recomputed per device and a seed must never push
      // up and clobber a cloud program the coach built on another device.
      if (migrated !== parsed) saveProgramLocalOnly(migrated);
      return recoverIfEmpty(athleteId, migrated);
    }
  } catch {
    /* ignore */
  }
  const p = recoverIfEmpty(athleteId, seedProgram(athleteId));
  saveProgramLocalOnly(p);
  return p;
}
const seen = new Map<string, { raw: string | undefined; day: string; program: Program | null }>();
/** The same program to LOOK at, never to change: only unpacked again when it changed (see viewDashboard). */
export function viewProgram(athleteId: string): Program | null {
  const raw = progMem.get(athleteId), day = new Date().toDateString(), h = seen.get(athleteId);
  if (h && h.raw === raw && h.day === day) return h.program;
  const program = sealed(peekProgram(athleteId));
  seen.set(athleteId, { raw, day, program });
  return program;
}
/** Read a saved program without creating a seed — for read-only planning views. */
export function peekProgram(athleteId: string): Program | null {
  try {
    const raw = progMem.get(athleteId);
    if (raw) return ensureDated(JSON.parse(raw) as Program);
  } catch {
    /* ignore */
  }
  // The coded first blocks show on the board / grid before the builder opens.
  if (athleteId === "RS1203") return structuredClone(reneeProgram) as Program;
  if (athleteId === "LV222") return structuredClone(liezeProgram) as Program;
  if (athleteId === "SB428") return structuredClone(stefProgram) as Program;
  if (athleteId === "ZITA") return structuredClone(zitaProgram) as Program;
  if (athleteId.toUpperCase() === "MEREL") return { ...(structuredClone(merelProgram) as Program), athleteId };
  if (athleteId.toUpperCase() === "NIELSV") return { ...(structuredClone(nielsProgram) as Program), athleteId };
  if (athleteId.toUpperCase() === "PHEBE") return { ...(structuredClone(phebeProgram) as Program), athleteId };
  if (athleteId.toUpperCase() === "WOUTVA") return { ...(structuredClone(woutProgram) as Program), athleteId };
  return null;
}
// A save hook lets the cloud-sync layer mirror every real edit to Supabase
// without coachProgram needing to know about the network. Seeds/migrations use
// saveProgramLocalOnly so they never trigger it.
let saveHook: ((p: Program) => void) | null = null;
export function setProgramSaveHook(fn: ((p: Program) => void) | null) {
  saveHook = fn;
}
/** Hold on this device only — no cloud push (seeds, migrations, cloud pulls). */
export function saveProgramLocalOnly(p: Program) {
  progMem.set(p.athleteId, JSON.stringify(p));
  // Tell any open viewer/builder for this athlete to re-read (so a just-published
  // week shows up without a manual reload).
  try {
    window.dispatchEvent(new CustomEvent("ssc-program", { detail: p.athleteId }));
  } catch {
    /* no window (SSR/tests) */
  }
}
export function saveProgram(p: Program) {
  saveProgramLocalOnly(p);
  saveHook?.(p);
}

// The exercise database is a shared catalogue (synced across coaches + the
// Exercises page + the builder), so anything added anywhere shows everywhere.
const SEED_IDS = new Set(DB_SEED.map((e) => e.id));
export function loadExercises(): DbExercise[] {
  // One entry per exercise, in the house spelling: "COMP BENCH" and "COMP BENCH PRESS"
  // that were both filed over time show as one, with the clip and RPE rule of either.
  // Of several, the original (else the oldest) entry stays.
  const out = new Map<string, DbExercise>();
  for (const e of getSharedData<DbExercise[]>("exercises", DB_SEED)) {
    const key = nameKey(e.name), had = out.get(key), first = had && SEED_IDS.has(had.id) ? had : e, other = first === e ? had : e;
    out.set(key, { ...first, name: standardName(first.name), ...(first.video || other?.video ? { video: first.video || other?.video } : {}), ...(first.rpe || other?.rpe ? { rpe: first.rpe ?? other?.rpe } : {}) });
  }
  return [...out.values()];
}
export function saveExercises(list: DbExercise[]) {
  setSharedData("exercises", list);
}
export function removeExercise(id: string) {
  saveExercises(loadExercises().filter((e) => e.id !== id));
}
export function addExercise(ex: DbExercise) {
  const list = loadExercises(), name = resolveName(ex.name, list.map((e) => e.name));
  if (name && !list.some((e) => sameExercise(e.name, name))) saveExercises([{ ...ex, name }, ...list]);
}

// --- shared program library (share blocks between coaches) -------------------
export type SharedProgram = { id: string; name: string; author: string; weeks: number; mesocycle: Mesocycle };

export function getSharedPrograms(): SharedProgram[] {
  return getSharedData<SharedProgram[]>("shared_programs", []);
}
/** Publish a block to the shared library for other coaches to import. */
export function shareProgram(meso: Mesocycle, author: string) {
  const entry: SharedProgram = { id: uid("shared"), name: meso.name, author, weeks: meso.weeks.length, mesocycle: meso };
  setSharedData("shared_programs", [...getSharedPrograms(), entry]);
}
export function removeSharedProgram(id: string) {
  setSharedData("shared_programs", getSharedPrograms().filter((p) => p.id !== id));
}
/** Fresh copy of a shared mesocycle with new ids (safe to add to a program). */
export function cloneShared(src: Mesocycle): Mesocycle {
  return {
    id: uid("meso"),
    name: src.name,
    color: src.color,
    weeks: src.weeks.map((w) => ({
      ...w,
      id: uid("wk"),
      status: "draft" as const,
      days: w.days.map((d) => ({ ...d, id: uid("day"), exercises: d.exercises.map((e) => ({ ...e, id: uid("ex") })) })),
    })),
  };
}

// --- copy-week-forward progression ------------------------------------------
/**
 * Back-off deload: duplicate the week but drop volume by one set on the
 * back-downs — every exercise except each day's opening (top) movement, floored
 * at one set — and take a touch off RPE. Mirrors how a real deload is written.
 */
/** A new week keeps the week's pain alternative (as-is, fresh ids) — it's there every week. */
function copyPain(src: Week): Pick<Week, "pain" | "painNote"> {
  return src.pain ? { pain: src.pain.map((ex) => ({ ...ex, id: uid("ex") })), painNote: src.painNote } : {};
}

/** Option B goes along to a new week, with ids of its own. */
const copyAlt = (d: Day, each: (e: ExRow) => ExRow = (e) => e): Pick<Day, "alt"> => (d.alt ? { alt: d.alt.map((ex) => ({ ...each(ex), id: uid("ex") })) } : {});

export function deloadWeek(src: Week, name: string): Week {
  return {
    id: uid("wk"),
    name,
    status: "draft",
    startDate: nextWeekStart(src.startDate),
    ...copyPain(src),
    days: src.days.map((d) => ({
      ...d,
      id: uid("day"),
      exercises: d.exercises.map((ex, i) => ({
        ...stepRow(ex, { rpe: -1 }),
        id: uid("ex"),
        sets: i === 0 ? ex.sets : Math.max(1, ex.sets - 1), // keep the top lift, cut the back-downs
      })),
      ...copyAlt(d),
    })),
  };
}

export type ProgressOpts = {
  rpeDelta?: number; // +RPE on RPE-prescribed rows
  loadPct?: number; // +points on % of 1RM rows
  fixedDelta?: number; // +kg on fixed-load rows
  compoundsOnly?: boolean; // only progress the main lifts, hold accessories
};

/**
 * Duplicate a week and progress it (see progression.ts for the rules). RPE rows move by
 * rpeDelta, % of 1RM rows by loadPct points, fixed loads by fixedDelta kg. With
 * compoundsOnly, accessories (no main lift) are held at last week's numbers.
 */
export function progressWeek(src: Week, name: string, opts: ProgressOpts = {}): Week {
  const { rpeDelta = 0, loadPct = 0, fixedDelta = 0, compoundsOnly = false } = opts;
  const step = (ex: ExRow) => (compoundsOnly && (ex.mainLift ?? looseLift(ex.name)) == null ? ex : stepRow(ex, { rpe: rpeDelta, points: loadPct, kg: isAmrapReps(ex.reps) || ex.intensity === "fixed" || ex.intensity === "load" ? fixedDelta : 0 }));
  return {
    id: uid("wk"),
    name,
    status: "draft",
    startDate: nextWeekStart(src.startDate),
    ...copyPain(src),
    days: src.days.map((d) => ({
      ...d,
      id: uid("day"),
      exercises: d.exercises.map((ex) => ({ ...step(ex), id: uid("ex") })),
      ...copyAlt(d, step),
    })),
  };
}

// --- week-over-week diff -----------------------------------------------------
// Compares a week's rows to the same day in the previous week (same block) so
// the builder / viewer can flag exactly what a coach changed: prescription,
// suggested load, reps, sets, plus added (NEW) and removed exercises.

export type DiffChange = { from: string; to: string; dir: "up" | "down" | "flat" };
export type RowDiff = { isNew: boolean; changed: boolean; presc?: DiffChange; suggest?: DiffChange; reps?: DiffChange; sets?: DiffChange };
export type DayDiff = { diffs: RowDiff[]; removed: ExRow[]; count: number };

/** Human label of a row's intensity prescription (RPE7 / 120 kg / 80% / to failure / 40 s). */
export function rowPresc(ex: ExRow): string {
  if (isAmrapReps(ex.reps)) return `AMRAP · ${ex.value || "?"} kg${ex.goalRpe ? ` @ RPE ${ex.goalRpe}` : ""}`;
  switch (ex.intensity) {
    case "fixed":
    case "load": return `${ex.value || "?"} kg`;
    case "percent": return `${ex.value || "?"}%`;
    case "failure": return "to failure";
    case "seconds": return `${ex.value || "?"} s`;
    case "backoff": return `−${ex.value || "?"}% off top`;
    case "linkpct": return `−${ex.value || "?"}% linked`;
    default: return ex.value ? `RPE ${ex.value}` : "—";
  }
}
const diffNum = (s: string): number | null => {
  const n = parseFloat(String(s).replace(",", "."));
  return isFinite(n) ? n : null;
};
function mkChange(from: string, to: string, fromN: number | null, toN: number | null): DiffChange {
  const dir = fromN != null && toN != null ? (toN > fromN ? "up" : toN < fromN ? "down" : "flat") : "flat";
  return { from, to, dir };
}
/** Diff one row against its previous-week match. prev === undefined ⇒ a new row. */
export function diffRow(cur: ExRow, prev: ExRow | undefined): RowDiff {
  if (!prev) return { isNew: true, changed: true };
  const presc = rowPresc(cur) !== rowPresc(prev) ? mkChange(rowPresc(prev), rowPresc(cur), diffNum(prev.value), diffNum(cur.value)) : undefined;
  const cs = (cur.suggest ?? "").trim(), ps = (prev.suggest ?? "").trim();
  const suggest = cs !== ps && (cs || ps) ? mkChange(ps ? `${ps} kg` : "—", cs ? `${cs} kg` : "—", diffNum(ps), diffNum(cs)) : undefined;
  const reps = cur.reps !== prev.reps ? { from: prev.reps || "—", to: cur.reps || "—", dir: "flat" as const } : undefined;
  const sets = cur.sets !== prev.sets ? mkChange(String(prev.sets), String(cur.sets), prev.sets, cur.sets) : undefined;
  return { isNew: false, changed: !!(presc || suggest || reps || sets), presc, suggest, reps, sets };
}
/**
 * Diff a day's current rows against the same day last week. Matched by exercise
 * name, honoring duplicates by order of appearance.
 *  - prevRows === null ⇒ no previous week (block's week 1): nothing is flagged.
 *  - prevRows === []   ⇒ the day existed last week but was empty/rest: rows are NEW.
 */
export function diffDay(cur: ExRow[], prevRows: ExRow[] | null): DayDiff {
  if (prevRows === null) return { diffs: cur.map(() => ({ isNew: false, changed: false })), removed: [], count: 0 };
  const used = new Set<number>();
  const take = (name: string): ExRow | undefined => {
    for (let i = 0; i < prevRows.length; i++) {
      if (!used.has(i) && sameExercise(prevRows[i].name, name)) { used.add(i); return prevRows[i]; }
    }
    return undefined;
  };
  const diffs = cur.map((c) => diffRow(c, take(c.name)));
  const removed = prevRows.filter((_, i) => !used.has(i));
  return { diffs, removed, count: diffs.filter((d) => d.changed).length + removed.length };
}

// --- smart scheme defaults ---------------------------------------------------
// When a coach types an exercise name, pick the scheme + intensity they'd almost
// always want, so they stop setting it by hand: a comp lift or its variation is a
// working set on RPE (a Top set if it's the first of that lift in the day); anything
// else is an accessory taken to failure. `priorSameLift` = an earlier row that day
// already trains this lift.
export function smartDefaults(name: string, priorSameLift: boolean): { scheme: Scheme; intensity: IntensityType } {
  const lift = looseLift(name);
  if (!lift) return { scheme: "Accessory", intensity: "failure" };
  return { scheme: priorSameLift ? "Working set" : "Top set", intensity: "rpe" };
}
