import { useLayoutEffect, useMemo, useState } from "react";
import {
  loadProgram,
  saveProgram,
  loadExercises,
  saveExercises,
  toTemplate,
  toPainTemplate,
  progressWeek,
  deloadWeek,
  blankRow,
  dbToRow,
  uid,
  dayDate,
  weekOrder,
  startWeekday,
  weekForToday,
  landingWeek,
  blockIsOver,
  peekProgram,
  mondayOf,
  shareProgram,
  getSharedPrograms,
  cloneShared,
  WEEK_ORDER,
  WEEKDAY_NAME,
  SCHEMES,
  diffDay,
  rowPresc,
  smartDefaults,
  looseLift,
  type DayDiff,
  type Program,
  CARDIO_DISCIPLINES,
  type Week,
  type Day,
  type ExRow,
  type CardioItem,
  type DbExercise,
  type ExGroup,
  type IntensityType,
  type RpeMode,
  AMRAP_REPS,
  isAmrapReps,
  RPE_MODES,
  RPE_MODE_LABEL,
  rpeSummary,
  setExerciseRpe,
} from "./coachProgram";
import { getClients } from "./coachData";
import { publishProgramWeek, setProgramLabels, getSessionFor, getDashboardModel, exerciseBests, bestLabel, clearAthleteProgram, loggedDatesForWeek, getDashboard } from "../../lib/data/athleteData";
import { notifyAthletePublished } from "../../lib/auth/coachAuth";
import { DiffLine } from "./DiffLine";
import { ExDetail } from "./ExDetail";
import { fmtKg } from "../../lib/calc/records";
import { weekState, WEEK_STATE_LABEL, weekLiftStats } from "./coachStats";
import { Avatar } from "./Avatar";
import { BlockNotesEditor } from "./BlockNotesEditor";
import { rpeLoadRange } from "../../lib/calc/rpeChart";
import { inferLift, nameInLiftFamily } from "../../lib/program/deriveRecords";
import { noteHasContent } from "../../lib/program/blockNotes";
import { soft } from "../athlete/softText";
import { openOnToday } from "./openOnToday";

const LIFT_LABEL: Record<"squat" | "bench" | "deadlift", string> = { squat: "Squat", bench: "Bench", deadlift: "Deadlift" };
const tons = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${Math.round(kg)} kg`);
const REP_RANGES = ["2-4", "4-6", "6-8", "8-10", "8-12", "10-12", "12-15", "15-20"];
const RPE_OPTS = ["5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10"];

/**
 * Program builder (Program & Planner → 3 · Program). Three columns: mesocycles /
 * copy-week (left), the editable week (centre), the exercise database (right).
 * Edits persist per athlete. "Publish week to athlete" converts the built week to
 * the athlete WeekTemplate and, for the live athlete, writes it to their app —
 * only that athlete's data is written, so a published program is theirs alone.
 */

const DRAG = "application/x-ssc";
type DropTarget = { dayId: string; beforeExId: string | null };

// The exercise database is one shared store (all coaches see + add to it). New
// names typed straight into the program file themselves into the right column.
function groupFromName(name: string, mainLift: ExRow["mainLift"]): ExGroup {
  if (mainLift) return mainLift;
  const n = name.toLowerCase();
  if (/(squat|lunge|leg press|leg extension|hack)/.test(n)) return "squat";
  if (/(bench|press|dip|fly|tricep)/.test(n)) return "bench";
  if (/(deadlift|rdl|romanian|hinge|good ?morning|pull-through)/.test(n)) return "deadlift";
  if (/(row|pull|chin|lat|face pull)/.test(n)) return "pull";
  return "accessory";
}

export function ProgramBuilder({ athleteId, athleteName, avatar, live, coachName = "Coach", onBack }: { athleteId: string; athleteName: string; avatar?: string; live: boolean; coachName?: string; onBack?: () => void }) {
  const [program, setProgram] = useState<Program>(() => loadProgram(athleteId));
  const [exercises, setExercises] = useState<DbExercise[]>(() => loadExercises());
  const [mesoId, setMesoId] = useState<string>(() => landingWeek(program, localIso(new Date())).meso.id);
  const [weekId, setWeekId] = useState<string>(() => landingWeek(program, localIso(new Date())).week.id);
  // Always open on today's session.
  useLayoutEffect(() => openOnToday("", ".cc-day-today"), []);
  const [rpeDelta, setRpeDelta] = useState(1);
  const [loadPct, setLoadPct] = useState(2);
  const [fixedDelta, setFixedDelta] = useState(0);
  const [compoundsOnly, setCompoundsOnly] = useState(false);
  const [copyN, setCopyN] = useState(4);
  const [dbFilter, setDbFilter] = useState<ExGroup | "all">("all");
  const [dbSearch, setDbSearch] = useState("");
  const [dragEx, setDragEx] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const [newExName, setNewExName] = useState("");
  const [newExVideo, setNewExVideo] = useState("");
  const [renaming, setRenaming] = useState<{ kind: "meso" | "week"; id: string } | null>(null);
  const [notesFor, setNotesFor] = useState<string | null>(null); // block id whose notes editor is open
  const [repRange, setRepRange] = useState(false);
  const [showDiff, setShowDiff] = useState(true);
  const [progress, setProgress] = useState<{ dayId: string; exId: string } | null>(null);
  const [pubPrompt, setPubPrompt] = useState<string[] | null>(null); // logged dates when a re-publish needs the coach's choice
  const [rpePrompt, setRpePrompt] = useState<{ dayId: string; exId: string; name: string; mode: RpeMode } | null>(null); // RPE change awaiting a scope choice
  const [copyFrom, setCopyFrom] = useState(false);
  const [showMaxes, setShowMaxes] = useState(false);
  const [openEx, setOpenEx] = useState<Set<string>>(new Set()); // rows with their RM/last-done panel expanded
  const toggleEx = (id: string) => setOpenEx((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [linearFill, setLinearFill] = useState(false);
  // The athlete's all-time bests per exercise (live athletes only) — for the RM toggle.
  const bests = useMemo(() => (live ? exerciseBests(athleteId) : null), [live, athleteId, program]);
  // Per-day markers: is this the calendar day today, and (live) has the athlete
  // confirmed that session — so done days and "today" pop out at a glance.
  const dayMeta = (weekday: number) => {
    const date = dayDate(week, weekday);
    return { date, isToday: !!date && date === localIso(new Date()), done: !!(live && date && getSessionFor(athleteId, date).finished) };
  };

  const meso = program.mesocycles.find((m) => m.id === mesoId) ?? program.mesocycles[0];
  const week = meso.weeks.find((w) => w.id === weekId) ?? meso.weeks[meso.weeks.length - 1];

  // Where the athlete is right now — the week that contains today, by date.
  const currentId = useMemo(() => weekForToday(program, localIso(new Date())), [program]);
  const current = useMemo(() => {
    for (const m of program.mesocycles) {
      const w = m.weeks.find((x) => x.id === currentId);
      if (w) return { meso: m, week: w };
    }
    return null;
  }, [program, currentId]);

  // Finished blocks sit in a dropdown; the one that is open shows as a normal card.
  const pastBlocks = program.mesocycles.filter((m) => blockIsOver(program, m, localIso(new Date())));
  const openBlock = (m: typeof meso) => { setMesoId(m.id); setWeekId(m.weeks[m.weeks.length - 1].id); };
  const openLanding = (p: Program) => { const l = landingWeek(p, localIso(new Date())); setMesoId(l.meso.id); setWeekId(l.week.id); };

  // ---- persistence-aware mutations ----
  const commit = (p: Program) => {
    setProgram(p);
    saveProgram(p);
  };
  const mutProgram = (fn: (p: Program) => Program) => commit(fn(program));
  const mutMeso = (fn: (m: typeof meso) => typeof meso) =>
    commit({ ...program, mesocycles: program.mesocycles.map((m) => (m.id === meso.id ? fn(m) : m)) });
  const mutWeek = (fn: (w: Week) => Week) =>
    mutMeso((m) => ({ ...m, weeks: m.weeks.map((w) => (w.id === week.id ? fn(w) : w)) }));
  const mutDay = (dayId: string, fn: (d: Day) => Day) =>
    mutWeek((w) => ({ ...w, days: w.days.map((d) => (d.id === dayId ? fn(d) : d)) }));
  const mutRow = (dayId: string, exId: string, patch: Partial<ExRow>) =>
    mutDay(dayId, (d) => ({ ...d, exercises: d.exercises.map((e) => (e.id === exId ? { ...e, ...patch } : e)) }));

  // Apply an RPE-mode change at the chosen scope. "session" = just this row; "block"
  // = every instance of this exercise across the block; "always" = save it as the
  // exercise's default (used whenever it's on auto) and set this row back to auto.
  const applyRpe = (scope: "session" | "block" | "always") => {
    if (!rpePrompt) return;
    const { dayId, exId, name, mode } = rpePrompt;
    const key = name.trim().toLowerCase();
    if (scope === "session") mutRow(dayId, exId, { rpeMode: mode });
    else if (scope === "block")
      mutMeso((m) => ({
        ...m,
        weeks: m.weeks.map((w) => ({
          ...w,
          days: w.days.map((dd) => ({
            ...dd,
            exercises: dd.exercises.map((e) => (e.name.trim().toLowerCase() === key ? { ...e, rpeMode: mode } : e)),
            alt: dd.alt?.map((e) => (e.name.trim().toLowerCase() === key ? { ...e, rpeMode: mode } : e)),
          })),
        })),
      }));
    else { setExerciseRpe(name, mode); setExercises(loadExercises()); mutRow(dayId, exId, { rpeMode: "auto" }); }
    setRpePrompt(null);
  };

  // --- linear block build ----------------------------------------------------
  // Spread a value evenly across the block's weeks for ONE exercise slot (matched
  // by weekday + name + position-among-same-name), so a block reads as a smooth
  // ramp. Rounding suits the row's unit: RPE 0.5, load 2.5 kg, everything else 1.
  const intensityStep = (t: IntensityType) => (t === "rpe" ? 0.5 : t === "fixed" || t === "load" ? 2.5 : 1);
  const rampable = (t: IntensityType) => t === "rpe" || t === "percent" || t === "fixed" || t === "load" || t === "seconds" || t === "backoff";
  const nthMatch = (list: ExRow[], nameKey: string, pos: number): ExRow | undefined => {
    let seen = -1;
    for (const e of list) if (e.name.trim().toLowerCase() === nameKey && ++seen === pos) return e;
    return undefined;
  };
  const slotOf = (dayId: string, exId: string) => {
    const day = week.days.find((d) => d.id === dayId);
    const ex = day?.exercises.find((e) => e.id === exId);
    if (!day || !ex) return null;
    const nameKey = ex.name.trim().toLowerCase();
    const pos = day.exercises.filter((e) => e.name.trim().toLowerCase() === nameKey).indexOf(ex);
    return { day, ex, nameKey, pos };
  };
  // Write `valueFor(i)` into the matching slot in weeks 0..maxIdx (null ⇒ leave it).
  const spreadField = (weekday: number, nameKey: string, pos: number, field: "value" | "suggest", valueFor: (i: number) => string | null, maxIdx: number) =>
    mutMeso((m) => ({
      ...m,
      weeks: m.weeks.map((w, i) => {
        if (i > maxIdx) return w;
        return {
          ...w,
          days: w.days.map((d) => {
            if (d.weekday !== weekday) return d;
            let seen = -1;
            return {
              ...d,
              exercises: d.exercises.map((e) => {
                if (e.name.trim().toLowerCase() !== nameKey) return e;
                if (++seen !== pos) return e;
                const v = valueFor(i);
                return v == null ? e : { ...e, [field]: v };
              }),
            };
          }),
        };
      }),
    }));

  // ⋯ modal "ramp": evenly spread from→to across EVERY week of the block for one slot.
  const applyRamp = (dayId: string, exId: string, from: number, to: number) => {
    const s = slotOf(dayId, exId);
    if (!s) return;
    const n = meso.weeks.length;
    const step = intensityStep(s.ex.intensity);
    spreadField(s.day.weekday, s.nameKey, s.pos, "value", (i) => String(Math.round((n <= 1 ? from : from + ((to - from) * i) / (n - 1)) / step) * step), n - 1);
    setProgress(null);
  };

  // Auto-fill on edit: with linear mode on, editing a later week's number fills the
  // weeks between it and W1 with an even ramp (W1 held as the start). Fires on blur
  // so typing stays smooth. `field` = the prescription value or the suggested kg.
  const linearAutoFill = (dayId: string, exId: string, field: "value" | "suggest") => {
    if (!linearFill) return;
    const curIdx = meso.weeks.findIndex((w) => w.id === week.id);
    if (curIdx <= 0) return;
    const s = slotOf(dayId, exId);
    if (!s || (field === "value" && !rampable(s.ex.intensity))) return;
    const w0 = meso.weeks[0].days.find((d) => d.weekday === s.day.weekday);
    const fromEx = w0 ? nthMatch(w0.exercises, s.nameKey, s.pos) : undefined;
    const from = parseFloat(String((fromEx?.[field] ?? "")).replace(",", "."));
    const to = parseFloat(String((s.ex[field] ?? "")).replace(",", "."));
    if (!isFinite(from) || !isFinite(to)) return;
    const step = intensityStep(s.ex.intensity);
    spreadField(s.day.weekday, s.nameKey, s.pos, field, (i) => (i === 0 ? null : String(Math.round((from + ((to - from) * i) / curIdx) / step) * step)), curIdx);
  };

  // Push this exercise (as edited) into every LATER week of the block — matched by
  // weekday + position, so changing one exercise updates all the weeks to come.
  const applyRowToLaterWeeks = (dayId: string, exId: string) => {
    const day = week.days.find((d) => d.id === dayId);
    const ex = day?.exercises.find((e) => e.id === exId);
    if (!day || !ex) return;
    const exIndex = day.exercises.findIndex((e) => e.id === exId);
    const curIdx = meso.weeks.findIndex((w) => w.id === week.id);
    mutMeso((m) => ({
      ...m,
      weeks: m.weeks.map((w, i) => {
        if (i <= curIdx) return w;
        return {
          ...w,
          days: w.days.map((d) => {
            if (d.weekday !== day.weekday) return d;
            const list = [...d.exercises];
            const copy = { ...ex, id: uid("ex") };
            if (exIndex < list.length) list[exIndex] = copy;
            else list.push(copy);
            return { ...d, rest: false, exercises: list };
          }),
        };
      }),
    }));
    setProgress(null);
  };

  // Build N identical copies of the open week — a linear block's starting point.
  // Ramp any exercise afterwards by editing its last-week value (auto-ramp on) or via ⋯.
  const buildIdenticalMany = (n: number) =>
    mutMeso((m) => {
      const weeks = [...m.weeks];
      let src = week;
      let firstNew: string | null = null;
      for (let i = 0; i < n; i++) {
        const w = progressWeek(src, `WEEK ${weeks.length + 1}`);
        weeks.push(w);
        src = w;
        if (i === 0) firstNew = w.id;
      }
      if (firstNew) setWeekId(firstNew);
      return { ...m, weeks };
    });

  // One click to start a linear block: copy this week out to N identical weeks,
  // turn on auto-ramp, and land on the LAST week — so the coach just types the end
  // RPE/loads and the weeks between fill in as an even ramp.
  const startLinearBlock = () => {
    if (meso.weeks.length > 1 && !confirm(`Build a linear block from ${week.name}?\n\nIt adds ${copyN} identical week(s) after it and turns on auto-ramp. Then edit the LAST week's RPE/loads and the weeks between fill in evenly.`)) return;
    setLinearFill(true);
    mutMeso((m) => {
      const weeks = [...m.weeks];
      let src = week;
      let lastId = week.id;
      for (let i = 0; i < copyN; i++) {
        const w = progressWeek(src, `WEEK ${weeks.length + 1}`);
        weeks.push(w);
        src = w;
        lastId = w.id;
      }
      setWeekId(lastId); // land on the final week — where the coach types the end values
      return { ...m, weeks };
    });
  };

  // Copy another athlete's week structure into the one that's open — a fast start
  // when a proven layout beats building from zero. Days/rows are deep-cloned with
  // fresh ids; this week keeps its own name / date / published status.
  const copyWeekInto = (srcDays: Day[]) => {
    const days = srcDays.map((d) => ({
      ...d,
      id: uid("day"),
      exercises: d.exercises.map((e) => ({ ...e, id: uid("ex") })),
      alt: d.alt?.map((e) => ({ ...e, id: uid("ex") })),
    }));
    mutWeek((w) => ({ ...w, days }));
    setCopyFrom(false);
  };

  // On finishing an exercise name, auto-pick the scheme the coach almost always
  // wants (comp lift / variation → Top/Working set on RPE; else Accessory to
  // failure). Intensity is only nudged when the row is still on the untouched RPE
  // default, so a fixed load / % / seconds the coach set on purpose is never lost.
  const applySmartScheme = (dayId: string, exId: string, name: string) => {
    if (!name.trim()) return;
    const day = week.days.find((d) => d.id === dayId);
    if (!day) return;
    const idx = day.exercises.findIndex((e) => e.id === exId);
    const cur = day.exercises[idx];
    if (!cur) return;
    const lift = looseLift(name);
    const prior = !!lift && day.exercises.slice(0, idx).some((e) => looseLift(e.name) === lift);
    const def = smartDefaults(name, prior);
    const patch: Partial<ExRow> = { scheme: def.scheme };
    if (cur.intensity === "rpe" && def.intensity !== "rpe") {
      patch.intensity = def.intensity;
      if (def.intensity === "failure") patch.value = "";
    }
    mutRow(dayId, exId, patch);
  };

  // Days display starting on the week's chosen start day (Wed-start → Wed…Tue).
  const orderedDays = useMemo(
    () => weekOrder(week).map((wd) => week.days.find((d) => d.weekday === wd)).filter(Boolean) as Day[],
    [week],
  );
  const trainingDays = orderedDays.filter((d) => !d.rest && d.exercises.length);
  const totalSets = trainingDays.reduce((s, d) => s + d.exercises.reduce((a, e) => a + e.sets, 0), 0);

  // Live volume / e1RM for the week being edited, from the athlete's logged loads.
  const stats = useMemo(() => weekLiftStats(athleteId, week, live), [athleteId, week, live]);

  // The athlete's 1RM per lift, for turning a %1RM prescription into kg.
  const oneRm = useMemo(() => {
    const prs = getDashboardModel(athleteId).prs;
    const get = (k: string) => { const p = prs.find((x) => x.key === k); return p ? parseFloat(p.value.replace(",", ".")) : 0; };
    return { squat: get("squat"), bench: get("bench"), deadlift: get("deadlift") } as Record<string, number>;
  }, [athleteId]);
  const pctToKg = (ex: ExRow): string => {
    const rm = ex.mainLift ? oneRm[ex.mainLift] : 0;
    const pct = parseFloat(String(ex.value).replace(",", "."));
    if (!rm || !isFinite(pct)) return "";
    return `${Math.round((pct / 100) * rm / 2.5) * 2.5} kg`;
  };

  // ⚡ RPE above "Suggest kg" on an RPE row: one tap fills a range from the RPE chart —
  // the athlete's 1RM × the chart's %, −4% / +4%, each end rounded to 2.5 kg.
  const rpeSuggestBtn = (ex: ExRow, apply: (v: string) => void) => {
    if (ex.intensity !== "rpe" || isAmrapReps(ex.reps)) return null;
    // SBD by NAME, variations included ("COMP SQUAT", "Paused bench", "Deficit
    // deadlift"…) — they all run off that lift's 1RM; the coach adjusts for variations.
    const lift = inferLift(ex.name) ?? (["squat", "bench", "deadlift"] as const).find((l) => nameInLiftFamily(ex.name, l)) ?? null;
    const rm = lift ? oneRm[lift] ?? 0 : 0;
    const r = rm ? rpeLoadRange(rm, ex.reps, ex.value) : null;
    const pct = r ? String(Math.round(r.pct * 10) / 10).replace(".", ",") : "";
    const why = !lift
      ? "Only for squat / bench / deadlift (needs their 1RM)"
      : !rm
        ? `No ${lift} 1RM on ${athleteName}'s profile — set it under Current PRs`
        : !r
          ? "Off the RPE chart (1–12 reps, RPE 6–10)"
          : `1RM ${String(rm).replace(".", ",")} kg × ${pct}% → ${r.text} kg (−4% / +4%, rounded to 2.5)`;
    return (
      <button type="button" className="cc-rpe-sug" disabled={!r} title={why} onClick={() => r && apply(r.text)}>
        ⚡ RPE
      </button>
    );
  };

  // Loads the athlete actually logged on a given date, keyed by the exercise's
  // POSITION in the day (not its name) — so a top set and its working sets of the
  // same lift each show their own logged weights instead of both picking up the
  // last line's numbers. The session's exercises line up with the day's by index.
  const loggedByIndex = (date: string | null): Record<number, string> => {
    if (!live || !date) return {};
    const s = getSessionFor(athleteId, date);
    const map: Record<number, string> = {};
    if (s.option !== "A") return map; // they did Option B / the pain alternative — other exercises
    s.exercises.forEach((ex, i) => {
      // Only the athlete's real logs — not coach fixed-load prefills.
      const w = ex.sets.filter((st) => st.weightKg != null && !st.prefill).map((st) => st.weightKg as number);
      if (w.length) map[i] = w.map(fmtKg).join(" · ");
    });
    return map;
  };
  const loggedByWeekday = useMemo(() => {
    const out: Record<number, Record<number, string>> = {};
    if (live) for (const d of week.days) out[d.weekday] = loggedByIndex(dayDate(week, d.weekday));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, live, athleteId]);

  // The week before this one (same block), for a last-week reference per exercise.
  const prevWeek = useMemo(() => {
    const idx = meso.weeks.findIndex((w) => w.id === week.id);
    return idx > 0 ? meso.weeks[idx - 1] : null;
  }, [meso, week]);
  const prescOf = (ex: ExRow): string =>
    isAmrapReps(ex.reps) ? `AMRAP · ${ex.value || "?"} kg${ex.goalRpe ? ` @RPE${ex.goalRpe}` : ""}`
    : ex.intensity === "fixed" ? `${ex.value || "?"} kg fixed`
    : ex.intensity === "load" ? `${ex.value || "?"} kg`
    : ex.intensity === "percent" ? `${ex.value || "?"}%`
    : ex.intensity === "failure" ? "to failure"
    : ex.intensity === "seconds" ? `${ex.value || "?"} s`
    : ex.intensity === "backoff" ? `−${ex.value || "?"}% off top`
    : ex.value ? `RPE${ex.value}` : "—";
  // Last-week reference per exercise, as a list PER NAME in order of appearance —
  // so the Nth top/working line of a lift maps to last week's Nth line of the same
  // lift (same duplicate-safe matching as the logged numbers above).
  const prevByWeekday = useMemo(() => {
    const out: Record<number, Record<string, string[]>> = {};
    if (!prevWeek) return out;
    for (const d of prevWeek.days) {
      if (d.rest) continue;
      const logged = loggedByIndex(dayDate(prevWeek, d.weekday));
      const byName: Record<string, string[]> = {};
      d.exercises.forEach((ex, i) => {
        const lg = logged[i];
        (byName[ex.name.toLowerCase()] ??= []).push(`${prescOf(ex)}${lg ? ` · ${lg} kg` : ""}`);
      });
      out[d.weekday] = byName;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevWeek, live, athleteId]);

  // Week-over-week diff, keyed by day id. null prevRows on a day ⇒ no comparison
  // (this is the block's first week). Total change count feeds the week header.
  const diffByDay = useMemo(() => {
    const out: Record<string, DayDiff> = {};
    for (const d of week.days) {
      const prevRows = prevWeek ? (() => { const pd = prevWeek.days.find((p) => p.weekday === d.weekday); return pd && !pd.rest ? pd.exercises : []; })() : null;
      out[d.id] = diffDay(d.exercises, prevRows);
    }
    return out;
  }, [week, prevWeek]);
  const totalChanges = useMemo(() => Object.values(diffByDay).reduce((s, dd) => s + dd.count, 0), [diffByDay]);

  // ---- shared exercise DB (single store, every coach reads & writes it) ----
  // Add any of these {name, mainLift} to the DB that aren't already there, in a
  // single write (so publishing a whole week can file many at once).
  const ensureManyInDb = (items: { name: string; mainLift: ExRow["mainLift"] }[]) => {
    const have = new Set(exercises.map((x) => x.name.toLowerCase()));
    const additions: DbExercise[] = [];
    for (const it of items) {
      const clean = it.name.trim();
      const lc = clean.toLowerCase();
      if (!clean || lc === "new exercise" || have.has(lc)) continue;
      have.add(lc);
      additions.push({ id: uid("db"), name: clean, group: groupFromName(clean, it.mainLift) });
    }
    if (!additions.length) return;
    const list = [...additions, ...exercises];
    setExercises(list);
    saveExercises(list);
  };
  const ensureInDb = (name: string, mainLift: ExRow["mainLift"]) => ensureManyInDb([{ name, mainLift }]);

  // ---- row ops ----
  const insertInto = (list: ExRow[], row: ExRow, beforeExId?: string | null): ExRow[] => {
    const out = list.filter((e) => e.id !== row.id);
    const idx = beforeExId ? out.findIndex((e) => e.id === beforeExId) : -1;
    if (idx >= 0) out.splice(idx, 0, row);
    else out.push(row);
    return out;
  };
  const addRow = (dayId: string, row: ExRow, beforeExId?: string | null) =>
    mutDay(dayId, (d) => ({ ...d, rest: false, exercises: insertInto(d.exercises, row, beforeExId) }));
  // --- cardio prescriptions on a day ---
  const addCardio = (dayId: string) =>
    mutDay(dayId, (d) => ({ ...d, rest: false, cardio: [...(d.cardio ?? []), { id: uid("cd"), kind: "time", value: "" } as CardioItem] }));
  const setCardio = (dayId: string, cid: string, patch: Partial<CardioItem>) =>
    mutDay(dayId, (d) => ({ ...d, cardio: (d.cardio ?? []).map((c) => (c.id === cid ? { ...c, ...patch } : c)) }));
  const removeCardio = (dayId: string, cid: string) =>
    mutDay(dayId, (d) => ({ ...d, cardio: (d.cardio ?? []).filter((c) => c.id !== cid) }));
  const removeRow = (dayId: string, exId: string) =>
    mutDay(dayId, (d) => ({ ...d, exercises: d.exercises.filter((e) => e.id !== exId) }));
  const dupRow = (dayId: string, exId: string) =>
    mutDay(dayId, (d) => {
      const i = d.exercises.findIndex((e) => e.id === exId);
      if (i < 0) return d;
      const list = [...d.exercises];
      list.splice(i + 1, 0, { ...d.exercises[i], id: uid("ex") });
      return { ...d, exercises: list };
    });
  const nudge = (dayId: string, exId: string, dir: -1 | 1) =>
    mutDay(dayId, (d) => {
      const i = d.exercises.findIndex((e) => e.id === exId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.exercises.length) return d;
      const list = [...d.exercises];
      [list[i], list[j]] = [list[j], list[i]];
      return { ...d, exercises: list };
    });

  // ---- option B (alternate session) ops ----
  const setDayNote = (dayId: string, note: string) => mutDay(dayId, (d) => ({ ...d, note }));
  const addAlt = (dayId: string) => mutDay(dayId, (d) => ({ ...d, alt: [blankRow()] }));
  const removeAlt = (dayId: string) => mutDay(dayId, (d) => ({ ...d, alt: undefined }));
  const altMutRow = (dayId: string, exId: string, patch: Partial<ExRow>) =>
    mutDay(dayId, (d) => ({ ...d, alt: (d.alt ?? []).map((e) => (e.id === exId ? { ...e, ...patch } : e)) }));
  const altAddRow = (dayId: string) => mutDay(dayId, (d) => ({ ...d, alt: [...(d.alt ?? []), blankRow()] }));
  const altRemoveRow = (dayId: string, exId: string) =>
    mutDay(dayId, (d) => ({ ...d, alt: (d.alt ?? []).filter((e) => e.id !== exId) }));
  const altNudge = (dayId: string, exId: string, dir: -1 | 1) =>
    mutDay(dayId, (d) => {
      const list = [...(d.alt ?? [])];
      const i = list.findIndex((e) => e.id === exId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return d;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...d, alt: list };
    });

  // Exercise rows for an alternate session — a day's Option B or the week's pain
  // alternative. Same columns as a day, minus the block-level tools.
  type AltOps = { mut: (exId: string, patch: Partial<ExRow>) => void; nudge: (exId: string, dir: -1 | 1) => void; remove: (exId: string) => void; add: () => void; addLabel: string };
  const renderAltRows = (rows: ExRow[], ops: AltOps) => (
      <div className="cc-ex-scroll">
      <div className="cc-ex-cols cc-ex-colhead">
        <span>Exercise · cue</span><span>Video</span><span>Sets</span><span>Reps</span><span>Intensity</span><span>Value</span><span>Suggest kg</span><span>Scheme</span><span style={{ textAlign: "right" }}>Move · ×</span>
      </div>
      {rows.map((ex) => {
        const isAmrap = isAmrapReps(ex.reps);
        return (
        <div key={ex.id} className="cc-ex-row">
          <div className="cc-ex-cols">
            <div className="cc-ex-grip">
              <input className="cc-ex-name" list="ex-db" value={ex.name} onChange={(e) => ops.mut(ex.id, { name: e.target.value.toUpperCase() })} onBlur={(e) => ensureInDb(e.target.value, ex.mainLift)} />
              <input className="cc-ex-cue" placeholder="coach cue" value={ex.cue} onChange={(e) => ops.mut(ex.id, { cue: e.target.value })} />
            </div>
            <input className="cc-in" placeholder="url" value={ex.video} onChange={(e) => ops.mut(ex.id, { video: e.target.value })} />
            <input className="cc-in" type="number" min={1} value={ex.sets} onChange={(e) => ops.mut(ex.id, { sets: Math.max(1, Number(e.target.value)) })} />
            {repRange || ex.scheme === "Accessory" || isAmrap ? (
              <select className="cc-in" value={ex.reps} onChange={(e) => ops.mut(ex.id, { reps: e.target.value, ...(e.target.value === AMRAP_REPS ? { intensity: "rpe" as IntensityType } : {}) })}>
                {!REP_RANGES.includes(ex.reps) && ex.reps !== AMRAP_REPS && <option value={ex.reps}>{ex.reps || "—"}</option>}
                {REP_RANGES.map((r) => <option key={r} value={r}>{r}</option>)}
                <option value={AMRAP_REPS}>AMRAP</option>
              </select>
            ) : (
              <input className="cc-in" list="reps-opts" value={ex.reps} onChange={(e) => ops.mut(ex.id, { reps: e.target.value })} />
            )}
            {isAmrap ? (
              <div className="cc-in" style={{ display: "grid", placeItems: "center", color: "var(--muted)", font: "500 13px/1 var(--font-body)" }} title="AMRAP is RPE-based — enter the goal RPE in the Suggest column.">RPE</div>
            ) : (
              <select
                className="cc-in"
                value={ex.intensity === "load" ? "fixed" : ex.intensity}
                onChange={(e) => ops.mut(ex.id, { intensity: e.target.value as IntensityType, ...(e.target.value === "failure" ? { value: "" } : {}) })}
              >
                <option value="rpe">RPE</option>
                <option value="percent">%1RM</option>
                <option value="fixed">Load</option>
                <option value="failure">Failure</option>
                <option value="seconds">Seconds</option>
              </select>
            )}
            {isAmrap ? (
              <input className="cc-in" value={ex.value} placeholder="load kg" title="Fixed working load (kg) for the AMRAP set — the athlete logs the reps they hit." onChange={(e) => ops.mut(ex.id, { value: e.target.value })} />
            ) : ex.intensity === "failure" ? (
              <div className="cc-in" style={{ display: "grid", placeItems: "center", color: "var(--muted)", font: "500 13px/1 var(--font-body)" }}>To failure</div>
            ) : ex.intensity === "seconds" ? (
              <input className="cc-in" value={ex.value} placeholder="secs" onChange={(e) => ops.mut(ex.id, { value: e.target.value })} />
            ) : ex.intensity === "rpe" ? (
              <input className="cc-in" list="rpe-opts" value={ex.value} placeholder="RPE" onChange={(e) => ops.mut(ex.id, { value: e.target.value })} />
            ) : ex.intensity === "percent" ? (
              <input className="cc-in" value={ex.value} placeholder="%" onChange={(e) => ops.mut(ex.id, { value: e.target.value })} />
            ) : (
              <input className="cc-in" value={ex.value} placeholder="kg" onChange={(e) => ops.mut(ex.id, { value: e.target.value })} />
            )}
            {isAmrap ? (
              <input className="cc-in" list="rpe-opts" value={ex.goalRpe ?? ""} placeholder="goal RPE" title="Goal RPE at the fixed load — advisory. The athlete only logs the reps they hit." onChange={(e) => ops.mut(ex.id, { goalRpe: e.target.value })} />
            ) : ex.intensity === "fixed" || ex.intensity === "load" || ex.intensity === "seconds" ? (
              <div className="cc-in" style={{ display: "grid", placeItems: "center", color: "var(--muted)" }}>—</div>
            ) : (
              <div className="cc-sug-cell">
                {rpeSuggestBtn(ex, (v) => ops.mut(ex.id, { suggest: v }))}
                <input className="cc-in" value={ex.suggest ?? ""} placeholder="kg" title="Suggested working weight (kg) shown to the athlete as a hint (not a cap)." onChange={(e) => ops.mut(ex.id, { suggest: e.target.value })} />
              </div>
            )}
            <select className="cc-in cc-in-scheme" value={ex.scheme} onChange={(e) => ops.mut(ex.id, { scheme: e.target.value, ...(e.target.value === "Timed" ? { intensity: "seconds" as IntensityType, value: ex.intensity === "seconds" ? ex.value : "" } : {}) })}>
              {!SCHEMES.includes(ex.scheme as (typeof SCHEMES)[number]) && <option value={ex.scheme}>{ex.scheme || "—"}</option>}
              {SCHEMES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <div className="cc-row-ctl">
              <button title="Up" onClick={() => ops.nudge(ex.id, -1)}>↑</button>
              <button title="Down" onClick={() => ops.nudge(ex.id, 1)}>↓</button>
              <button title="Remove" onClick={() => ops.remove(ex.id)}>×</button>
            </div>
          </div>
        </div>
        );
      })}
      <button className="cc-add-ex" onClick={ops.add}>{ops.addLabel}</button>
      </div>
  );

  // ---- the week's pain alternative (one per week, not tied to a day) ----
  const mutPain = (fn: (rows: ExRow[]) => ExRow[]) => mutWeek((w) => ({ ...w, pain: fn(w.pain ?? []) }));
  const painOps: AltOps = {
    mut: (exId, patch) => mutPain((rows) => rows.map((e) => (e.id === exId ? { ...e, ...patch } : e))),
    nudge: (exId, dir) =>
      mutPain((rows) => {
        const list = [...rows];
        const i = list.findIndex((e) => e.id === exId);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= list.length) return rows;
        [list[i], list[j]] = [list[j], list[i]];
        return list;
      }),
    remove: (exId) => mutPain((rows) => rows.filter((e) => e.id !== exId)),
    add: () => mutPain((rows) => [...rows, blankRow()]),
    addLabel: "+ Add exercise to the pain alternative",
  };

  // ---- day ops ----
  const clearDay = (dayId: string) => mutDay(dayId, (d) => ({ ...d, rest: true, exercises: [] }));
  // Turning a day into a training day also DATES the week (to this week) if it
  // wasn't dated — otherwise it can't land on the calendar / weeks grid.
  const makeTraining = (dayId: string) =>
    mutWeek((w) => ({
      ...w,
      startDate: w.startDate ?? mondayOf(localIso(new Date())),
      days: w.days.map((d) => (d.id === dayId ? { ...d, rest: false, exercises: [blankRow()] } : d)),
    }));
  const moveDay = (dayId: string, newWeekday: number) =>
    mutWeek((w) => {
      const occupant = w.days.find((d) => d.weekday === newWeekday && d.id !== dayId);
      const mover = w.days.find((d) => d.id === dayId);
      if (!mover) return w;
      const from = mover.weekday;
      return {
        ...w,
        days: w.days.map((d) => {
          if (d.id === dayId) return { ...d, weekday: newWeekday };
          if (occupant && d.id === occupant.id) return { ...d, weekday: from };
          return d;
        }),
      };
    });
  const duplicateDay = (dayId: string) =>
    mutWeek((w) => {
      const src = w.days.find((d) => d.id === dayId);
      if (!src) return w;
      // fill the next rest day after this weekday (in the week's own order)
      const order = weekOrder(w);
      const start = order.indexOf(src.weekday);
      let target: Day | undefined;
      for (let k = 1; k <= order.length; k++) {
        const wd = order[(start + k) % order.length];
        const cand = w.days.find((d) => d.weekday === wd);
        if (cand && (cand.rest || cand.exercises.length === 0)) { target = cand; break; }
      }
      if (!target) { alert("No empty day to copy into — clear a day first."); return w; }
      const copyEx = src.exercises.map((e) => ({ ...e, id: uid("ex") }));
      return { ...w, days: w.days.map((d) => (d.id === target!.id ? { ...d, rest: false, exercises: copyEx } : d)) };
    });

  // ---- drag & drop with snap indicator ----
  const rowDragOver = (e: React.DragEvent, dayId: string, exId: string) => {
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY - r.top > r.height / 2;
    const dayEx = week.days.find((d) => d.id === dayId)?.exercises ?? [];
    const idx = dayEx.findIndex((x) => x.id === exId);
    const beforeExId = after ? (dayEx[idx + 1]?.id ?? null) : exId;
    setDrop({ dayId, beforeExId });
  };
  const isDropBefore = (dayId: string, exId: string) => drop?.dayId === dayId && drop?.beforeExId === exId;
  const isDropEnd = (dayId: string) => drop?.dayId === dayId && drop?.beforeExId === null;

  const handleDrop = (e: React.DragEvent, dstDayId: string) => {
    e.preventDefault();
    const target = drop && drop.dayId === dstDayId ? drop.beforeExId : null;
    setDrop(null);
    setDragEx(null);
    const raw = e.dataTransfer.getData(DRAG);
    if (!raw) return;
    const p = JSON.parse(raw) as { kind: string; dayId?: string; exId?: string; dbId?: string };
    if (p.kind === "db") {
      const ex = exercises.find((x) => x.id === p.dbId);
      if (ex) addRow(dstDayId, dbToRow(ex), target);
      return;
    }
    if (p.kind !== "row" || !p.dayId || !p.exId) return;
    const src = week.days.find((d) => d.id === p.dayId)?.exercises.find((x) => x.id === p.exId);
    if (!src || (p.dayId === dstDayId && p.exId === target)) return;
    mutWeek((w) => ({
      ...w,
      days: w.days.map((d) => {
        if (d.id === p.dayId && d.id === dstDayId) return { ...d, exercises: insertInto(d.exercises, src, target) };
        if (d.id === p.dayId) return { ...d, exercises: d.exercises.filter((x) => x.id !== src.id) };
        if (d.id === dstDayId) return { ...d, rest: false, exercises: insertInto(d.exercises, src, target) };
        return d;
      }),
    }));
  };

  // ---- week ops ----
  const addWeek = () =>
    mutMeso((m) => {
      const w = progressWeek(m.weeks[m.weeks.length - 1], `WEEK ${m.weeks.length + 1}`);
      setWeekId(w.id);
      return { ...m, weeks: [...m.weeks, w] };
    });
  // Copy this week forward N times, each progressed from the one before it.
  const copyForwardMany = (n: number) =>
    mutMeso((m) => {
      const weeks = [...m.weeks];
      let src = week;
      let firstNew: string | null = null;
      for (let i = 0; i < n; i++) {
        const w = progressWeek(src, `WEEK ${weeks.length + 1}`, { rpeDelta, loadPct, fixedDelta, compoundsOnly });
        weeks.push(w);
        src = w;
        if (i === 0) firstNew = w.id;
      }
      if (firstNew) setWeekId(firstNew);
      return { ...m, weeks };
    });
  const addDeload = () =>
    mutMeso((m) => {
      const w = deloadWeek(week, "DELOAD");
      setWeekId(w.id);
      return { ...m, weeks: [...m.weeks, w] };
    });
  const addMeso = () =>
    commit({
      ...program,
      mesocycles: [
        ...program.mesocycles,
        { id: uid("meso"), name: `Block ${program.mesocycles.length + 1}`, color: "#2c455d", weeks: [{ ...progressWeek(week, "WEEK 1"), status: "draft" }] },
      ],
    });

  // Set the week's start date — the exact day chosen becomes the week's start
  // day (pick a Wednesday and the week runs Wed…Tue).
  const setWeekDate = (m: typeof meso, w: Week, dateStr: string) => {
    if (!dateStr) return;
    commit({
      ...program,
      mesocycles: program.mesocycles.map((mm) =>
        mm.id === m.id ? { ...mm, weeks: mm.weeks.map((x) => (x.id === w.id ? { ...x, startDate: dateStr } : x)) } : mm,
      ),
    });
  };

  // Removing a week or a block is double-verified so it can't happen by accident.
  const removeWeek = (m: typeof meso, w: Week) => {
    const lastWeek = m.weeks.length === 1;
    const lastMeso = program.mesocycles.length === 1;
    if (lastWeek && lastMeso) {
      alert("This is the only week of the only block — a program needs at least one week. Add another first.");
      return;
    }
    const q1 = lastWeek
      ? `Remove ${w.name}? It’s the only week in ${m.name}, so the whole block is removed.`
      : `Remove ${w.name} from ${m.name}?`;
    if (!confirm(q1)) return;
    if (!confirm(`Second check — this permanently deletes ${lastWeek ? m.name : w.name} and its sessions. This can’t be undone. Delete it?`)) return;

    if (lastWeek) {
      const rest = program.mesocycles.filter((x) => x.id !== m.id);
      commit({ ...program, currentWeekId: w.id === program.currentWeekId ? undefined : program.currentWeekId, mesocycles: rest });
      openLanding({ ...program, mesocycles: rest });
      return;
    }
    const remaining = m.weeks.filter((x) => x.id !== w.id);
    commit({
      ...program,
      currentWeekId: w.id === program.currentWeekId ? undefined : program.currentWeekId,
      mesocycles: program.mesocycles.map((mm) => (mm.id === m.id ? { ...mm, weeks: remaining } : mm)),
    });
    if (weekId === w.id) setWeekId(remaining[remaining.length - 1].id);
  };

  // Rename a block / week. If it's the block or week the athlete is currently on,
  // push the new label straight to their dashboard too.
  const renameMeso = (m: typeof meso, name: string) => {
    const clean = name.trim();
    setRenaming(null);
    if (!clean || clean === m.name) return;
    commit({ ...program, mesocycles: program.mesocycles.map((mm) => (mm.id === m.id ? { ...mm, name: clean } : mm)) });
    if (live && m.weeks.some((w) => w.id === currentId)) setProgramLabels(athleteId, { blockName: clean });
  };
  const renameWeek = (w: Week, name: string) => {
    const clean = name.trim();
    setRenaming(null);
    if (!clean || clean === w.name) return;
    commit({ ...program, mesocycles: program.mesocycles.map((mm) => ({ ...mm, weeks: mm.weeks.map((x) => (x.id === w.id ? { ...x, name: clean } : x)) })) });
    if (live && w.id === currentId) setProgramLabels(athleteId, { weekName: clean });
  };

  const removeMeso = (m: typeof meso) => {
    if (program.mesocycles.length === 1) {
      alert("A program needs at least one block.");
      return;
    }
    if (!confirm(`Remove the whole ${m.name} block and its ${m.weeks.length} week(s)?`)) return;
    if (!confirm(`Second check — this permanently deletes ${m.name}. This can’t be undone. Delete it?`)) return;
    const rest = program.mesocycles.filter((x) => x.id !== m.id);
    commit({ ...program, currentWeekId: m.weeks.some((w) => w.id === program.currentWeekId) ? undefined : program.currentWeekId, mesocycles: rest });
    openLanding({ ...program, mesocycles: rest });
  };

  // The actual write. `onlyUpcoming` keeps the athlete's already-logged days exactly
  // as they are and applies the new plan only to the still-open days.
  const doPublish = (onlyUpcoming: boolean) => {
    setPubPrompt(null);
    // A week with no start date would publish to nowhere (the athlete sees nothing).
    // Default it to THIS week so a freshly-built session goes live today, and persist
    // the date onto the week so it stays dated.
    const effStart = week.startDate ?? mondayOf(localIso(new Date()));
    if (live) publishProgramWeek(athleteId, toTemplate(week), { blockStart: effStart, weekStartsOn: startWeekday({ ...week, startDate: effStart }) ?? undefined, blockName: meso.name, weekName: week.name, onlyUpcoming, pain: toPainTemplate(week) });
    // any exercises typed here should exist in the shared database (batched)
    ensureManyInDb(week.days.flatMap((d) => d.exercises.map((ex) => ({ name: ex.name, mainLift: ex.mainLift }))));
    mutProgram((p) => {
      const marked: Program = {
        ...p,
        mesocycles: p.mesocycles.map((m) =>
          m.id === meso.id ? { ...m, weeks: m.weeks.map((w) => (w.id === week.id ? { ...w, status: "published" as const, startDate: w.startDate ?? effStart } : w)) } : m,
        ),
      };
      // "ON NOW" tracks the week containing today — not whichever we just published.
      return { ...marked, currentWeekId: weekForToday(marked, localIso(new Date())) };
    });
    if (live) void notifyAthletePublished(athleteId, meso.name);
    alert(live ? `Published to ${athleteName} — it’s live in their app now, and only they can see it.` : `Marked published. ${athleteName} is a demo athlete, so nothing is sent.`);
  };

  const publish = () => {
    // If the athlete has already logged sessions this week, don't blow them away —
    // let the coach choose how the changes land.
    const logged = live && week.startDate ? loggedDatesForWeek(athleteId, week.startDate) : [];
    if (logged.length) { setPubPrompt(logged); return; }
    if (!confirm(`Publish ${meso.name} · ${week.name} to ${athleteName}?\n\nIt becomes their current block — visible only to them, replacing the week in their app.`)) return;
    doPublish(false);
  };

  // Publish every dated, training-bearing week of the block at once — each week
  // lands on its own start date so the whole block rolls out in one action.
  const publishBlock = () => {
    const weeks = meso.weeks.filter((w) => !w.hidden && w.startDate && w.days.some((d) => d.exercises.length));
    if (!weeks.length) {
      alert("No dated weeks with training in this block yet. Give each week a start date first.");
      return;
    }
    if (!confirm(`Publish all ${weeks.length} week(s) of ${meso.name} to ${athleteName}?\n\nEach week goes live on its own start date.`)) return;
    if (live) {
      // Bulk publish always preserves already-logged days (the recommended, safe path).
      for (const w of weeks) {
        publishProgramWeek(athleteId, toTemplate(w), { blockStart: w.startDate, weekStartsOn: startWeekday(w) ?? undefined, blockName: meso.name, weekName: w.name, onlyUpcoming: true, pain: toPainTemplate(w) });
      }
    }
    ensureManyInDb(weeks.flatMap((w) => w.days.flatMap((d) => d.exercises.map((ex) => ({ name: ex.name, mainLift: ex.mainLift })))));
    mutProgram((p) => {
      const marked: Program = {
        ...p,
        mesocycles: p.mesocycles.map((m) =>
          m.id === meso.id
            ? { ...m, weeks: m.weeks.map((w) => (weeks.some((x) => x.id === w.id) ? { ...w, status: "published" as const } : w)) }
            : m,
        ),
      };
      return { ...marked, currentWeekId: weekForToday(marked, localIso(new Date())) };
    });
    if (live) void notifyAthletePublished(athleteId, meso.name);
    alert(live ? `Published ${weeks.length} week(s) of ${meso.name} to ${athleteName}.` : `Marked published. ${athleteName} is a demo athlete, so nothing is sent.`);
  };

  // Hide a week/block from the builder without deleting it — reversible, and
  // never touches what the athlete already has. Can't hide the last visible one.
  const toggleWeekHidden = (m: typeof meso, w: Week) => {
    const visible = m.weeks.filter((x) => !x.hidden);
    if (!w.hidden && visible.length === 1) {
      alert("This is the only visible week in the block — hide the block instead, or add another week first.");
      return;
    }
    commit({
      ...program,
      mesocycles: program.mesocycles.map((mm) =>
        mm.id === m.id ? { ...mm, weeks: mm.weeks.map((x) => (x.id === w.id ? { ...x, hidden: !x.hidden } : x)) } : mm,
      ),
    });
    if (!w.hidden && weekId === w.id) {
      const next = visible.find((x) => x.id !== w.id);
      if (next) setWeekId(next.id);
    }
  };
  const toggleMesoHidden = (m: typeof meso) => {
    const visible = program.mesocycles.filter((x) => !x.hidden);
    if (!m.hidden && visible.length === 1) {
      alert("This is the only visible block — you can't hide all of them.");
      return;
    }
    commit({ ...program, mesocycles: program.mesocycles.map((mm) => (mm.id === m.id ? { ...mm, hidden: !mm.hidden } : mm)) });
    if (!m.hidden && mesoId === m.id) {
      const next = visible.find((x) => x.id !== m.id);
      if (next) {
        setMesoId(next.id);
        setWeekId(next.weeks[next.weeks.length - 1].id);
      }
    }
  };

  const jumpToCurrent = () => {
    if (!current) return;
    setMesoId(current.meso.id);
    setWeekId(current.week.id);
    requestAnimationFrame(() => openOnToday("", ".cc-day-today"));
  };

  // ---- exercise DB panel ----
  const shownDb = exercises.filter(
    (x) => (dbFilter === "all" || x.group === dbFilter) && x.name.toLowerCase().includes(dbSearch.toLowerCase()),
  );
  const addDbExercise = () => {
    const name = newExName.trim();
    if (!name) return;
    const ex: DbExercise = { id: uid("db"), name, group: dbFilter === "all" ? "accessory" : dbFilter, video: newExVideo.trim() || undefined };
    const list = [ex, ...exercises];
    setExercises(list);
    saveExercises(list);
    setNewExName("");
    setNewExVideo("");
  };

  return (
    <div className="cc-page">
      <div className="cc-builder">
        {/* ---------------- left: mesocycles + copy ---------------- */}
        <aside className="cc-side-panel">
          <div>
            <div className="cc-side-k">Mesocycles</div>
            {current && (
              <div className="cc-current-chip">
                <span>On now: <strong>{soft(current.meso.name)}</strong>, {soft(current.week.name).toLowerCase()}</span>
                <button onClick={jumpToCurrent}>Jump</button>
              </div>
            )}
            {program.mesocycles.filter((m) => m.id === meso.id || !pastBlocks.includes(m)).map((m) => {
              const hasCurrent = m.weeks.some((w) => w.id === currentId);
              return (
                <div key={m.id} className="cc-meso" style={{ marginBottom: 10, marginTop: 10, opacity: m.hidden ? 0.5 : undefined, borderColor: hasCurrent ? "color-mix(in srgb, var(--good) 40%, transparent)" : undefined }}>
                  <div className="cc-meso-name">
                    <span className="cc-meso-swatch" style={{ background: m.color }} />
                    {renaming?.kind === "meso" && renaming.id === m.id ? (
                      <input
                        autoFocus
                        className="cc-rename-input"
                        defaultValue={m.name}
                        onBlur={(e) => renameMeso(m, e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }}
                      />
                    ) : (
                      <button
                        title="Click to open · double-click to rename"
                        style={{ border: "none", background: "transparent", padding: 0, flex: 1, textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer" }}
                        onClick={() => openBlock(m)}
                        onDoubleClick={(e) => { e.stopPropagation(); setRenaming({ kind: "meso", id: m.id }); }}
                      >
                        {soft(m.name)}
                      </button>
                    )}
                    <span style={{ font: "400 13px/1 var(--font-body)", color: "var(--muted)" }}>{m.weeks.filter((w) => !w.hidden).length} wk</span>
                    <button className="cc-wk-del" title={m.hidden ? "Un-hide this block" : "Hide this block (keeps it, just declutters)"} style={{ fontSize: 13.5 }} onClick={() => toggleMesoHidden(m)}>{m.hidden ? "◉" : "⊘"}</button>
                    <button className="cc-wk-del" title="Remove this block" onClick={() => removeMeso(m)}>×</button>
                  </div>
                  {m.id === meso.id &&
                    m.weeks.map((w) => (
                      <div key={w.id} className={`cc-week-item${w.id === currentId ? " cc-current" : ""}`} aria-current={w.id === week.id} style={w.hidden ? { opacity: 0.42 } : undefined} onClick={() => setWeekId(w.id)}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          {renaming?.kind === "week" && renaming.id === w.id ? (
                            <input
                              autoFocus
                              className="cc-rename-input"
                              defaultValue={w.name}
                              onClick={(e) => e.stopPropagation()}
                              onBlur={(e) => renameWeek(w, e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }}
                            />
                          ) : (
                            <span className="cc-wk-name" title="Double-click to rename" style={{ cursor: "text" }} onDoubleClick={(e) => { e.stopPropagation(); setRenaming({ kind: "week", id: w.id }); }}>{soft(w.name)}</span>
                          )}
                          {w.startDate && <span style={{ font: "400 12.5px/1 var(--font-body)", color: "var(--muted)" }}>{fmtShort(w.startDate)}</span>}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          {w.id === currentId && (
                            <span className="cc-now-badge"><span className="cc-now-dot" style={{ boxShadow: "none" }} />On now</span>
                          )}
                          {(() => { const s = weekState(athleteId, w, live); return <span className={`cc-wk-status cc-st-${s}`}>{WEEK_STATE_LABEL[s]}</span>; })()}
                          <button className="cc-wk-del" title={w.hidden ? "Un-hide this week" : "Hide this week"} style={{ fontSize: 13 }} onClick={(e) => { e.stopPropagation(); toggleWeekHidden(m, w); }}>{w.hidden ? "◉" : "⊘"}</button>
                          <button className="cc-wk-del" title="Remove this week" onClick={(e) => { e.stopPropagation(); removeWeek(m, w); }}>×</button>
                        </div>
                      </div>
                    ))}
                  {m.id === meso.id && <button className="cc-dash-add" onClick={addWeek}>+ Week</button>}
                  {m.id === meso.id && (() => {
                    const has = noteHasContent(getDashboard(athleteId).blockNotes?.[m.id]);
                    return (
                      <button className="cc-dash-add" style={{ marginTop: 6 }} title="Notes for this block (e.g. your Loom summary) — the athlete reads them in their app" onClick={() => setNotesFor(m.id)}>
                        📝 Block notes{has ? " ✓" : ""}
                      </button>
                    );
                  })()}
                </div>
              );
            })}
            {pastBlocks.length > 0 && (
              <select
                className="cc-day-select cc-past"
                aria-label="Past blocks"
                value={pastBlocks.includes(meso) ? meso.id : ""}
                onChange={(e) => { const m = pastBlocks.find((x) => x.id === e.target.value); if (m) openBlock(m); else openLanding(program); }}
              >
                <option value="">{pastBlocks.includes(meso) ? "Back to the current block" : `Past blocks (${pastBlocks.length})`}</option>
                {[...pastBlocks].reverse().map((m) => <option key={m.id} value={m.id}>{soft(m.name)}, {m.weeks.length} wk{m.hidden ? " (hidden)" : ""}</option>)}
              </select>
            )}
            <button className="cc-dash-add" onClick={addMeso}>+ New mesocycle · same layout</button>

            {/* share this block with other coaches / import a shared one */}
            <div className="cc-meso" style={{ marginTop: 12 }}>
              <div className="cc-side-k">Share with coaches</div>
              <button
                className="cc-dash-add"
                onClick={() => { shareProgram(meso, coachName); alert(`Shared "${meso.name}" to the coach library.`); }}
              >
                ↗ Share “{soft(meso.name)}”
              </button>
              {getSharedPrograms().length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div className="cc-copy-lab">Shared library</div>
                  {getSharedPrograms().map((sp) => (
                    <div key={sp.id} className="cc-week-item" style={{ cursor: "default" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                        <span className="cc-wk-name" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{soft(sp.name)}</span>
                        <span style={{ font: "400 12.5px/1 var(--font-body)", color: "var(--muted)" }}>{sp.weeks} wk · {sp.author}</span>
                      </div>
                      <button
                        className="cc-mini"
                        title="Add a copy to this athlete"
                        onClick={() => {
                          const clone = cloneShared(sp.mesocycle);
                          commit({ ...program, mesocycles: [...program.mesocycles, clone] });
                          setMesoId(clone.id);
                          setWeekId(clone.weeks[clone.weeks.length - 1].id);
                        }}
                      >
                        Import
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="cc-meso">
            <div className="cc-side-k">Copy week forward</div>
            <p style={{ font: "400 13px/1.4 var(--font-body)", color: "var(--muted)", margin: "0 0 8px" }}>
              Write one week, then roll it out several — each week progressed from the one before.
            </p>

            <div className="cc-copy-lab">RPE rows · +per week</div>
            <div className="cc-copy-seg">
              {[0, 0.5, 1].map((d) => (
                <button key={d} aria-current={rpeDelta === d} onClick={() => setRpeDelta(d)}>{d === 0 ? "hold" : `+${d}`}</button>
              ))}
            </div>

            <div className="cc-copy-lab">Load / %1RM rows · +per week</div>
            <div className="cc-copy-seg">
              {[0, 2, 3].map((p) => (
                <button key={p} aria-current={loadPct === p} onClick={() => setLoadPct(p)}>{p === 0 ? "hold" : `+${p}%`}</button>
              ))}
            </div>

            <div className="cc-copy-lab">Fixed-load rows · +kg per week</div>
            <div className="cc-copy-seg">
              {[0, 2.5, 5].map((k) => (
                <button key={k} aria-current={fixedDelta === k} onClick={() => setFixedDelta(k)}>{k === 0 ? "hold" : `+${k}`}</button>
              ))}
            </div>

            <div className="cc-copy-lab">Apply to</div>
            <div className="cc-copy-seg">
              <button aria-current={!compoundsOnly} onClick={() => setCompoundsOnly(false)}>All exercises</button>
              <button aria-current={compoundsOnly} onClick={() => setCompoundsOnly(true)}>Compounds only</button>
            </div>

            <div className="cc-copy-lab">How many weeks</div>
            <div className="cc-copy-seg">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button key={n} aria-current={copyN === n} onClick={() => setCopyN(n)}>{n}</button>
              ))}
            </div>

            <button className="cc-fullbtn" style={{ marginTop: 14, background: "var(--navy)", color: "#fff", borderColor: "var(--navy)" }} onClick={() => copyForwardMany(copyN)}>
              Copy → {copyN} {copyN === 1 ? "week" : "weeks"}
            </button>
            <button className="cc-dash-add" style={{ marginTop: 8 }} onClick={addDeload}>+ Back-off deload week</button>
            <p style={{ font: "400 12.5px/1.4 var(--font-body)", color: "var(--muted)", margin: "8px 0 0" }}>
              Deload drops one set off every back-down (keeps the top lift) and takes 1 RPE off.
            </p>
          </div>

          <div className="cc-meso">
            <div className="cc-side-k">Linear block · ramp W1 → last</div>
            <p style={{ font: "400 13px/1.4 var(--font-body)", color: "var(--muted)", margin: "0 0 10px" }}>
              Build identical weeks, then edit an exercise’s RPE or load in the <strong>last</strong> week — the weeks between fill in as an even ramp.
            </p>
            <button className="cc-chip" aria-current={linearFill} style={{ width: "100%", justifyContent: "center" }} onClick={() => setLinearFill((v) => !v)}>
              Auto-ramp on edit · {linearFill ? "on" : "off"}
            </button>
            <button className="cc-dash-add" style={{ marginTop: 8 }} onClick={() => buildIdenticalMany(copyN)}>+ Build {copyN} identical week{copyN === 1 ? "" : "s"} from this one</button>
            <p style={{ font: "400 12.5px/1.4 var(--font-body)", color: "var(--muted)", margin: "8px 0 0" }}>
              With auto-ramp on: e.g. Week 1 at RPE 6, type RPE 9 in the last week → 6 · 7 · 8 · 9. Or hit ⋯ on any exercise for a start→end ramp. Uses the “how many weeks” count above.
            </p>
          </div>
        </aside>

        {/* ---------------- centre: the week ---------------- */}
        <section>
          {/* autocomplete sources — exercise names from the shared DB, RPE steps */}
          <datalist id="ex-db">{exercises.map((x) => <option key={x.id} value={x.name} />)}</datalist>
          <datalist id="rpe-opts">{RPE_OPTS.map((r) => <option key={r} value={r} />)}</datalist>
          <datalist id="reps-opts">{REP_RANGES.map((r) => <option key={r} value={r} />)}<option value={AMRAP_REPS} /></datalist>
          <div className="cc-build-head">
            <div>
              {onBack && (
                <button className="cc-mini" style={{ marginBottom: 10, padding: "9px 14px", fontSize: 13 }} onClick={onBack}>‹ Back to program viewer</button>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <Avatar src={avatar} name={athleteName} size={30} />
                <span style={{ font: "600 14px/1 var(--font-heading)", color: "var(--navy)" }}>{athleteName}</span>
              </div>
              <div className="cc-build-title">
                {soft(meso.name)}, {soft(week.name).toLowerCase()}
                {week.id === currentId && <span className="cc-now-badge" style={{ marginLeft: 10, verticalAlign: "middle" }}><span className="cc-now-dot" style={{ boxShadow: "none" }} />On now</span>}
              </div>
              <div className="cc-build-meta" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {(() => { const s = weekState(athleteId, week, live); return <span className={`cc-wk-status cc-st-${s}`}>{WEEK_STATE_LABEL[s]}</span>; })()}
                <span>{trainingDays.length} training days · {totalSets} sets programmed{live ? ` · ${stats.loggedSets} logged` : ""}</span>
                {week.startDate && <span>· {fmtRange(week.startDate)}</span>}
              </div>

              {/* Volume / variables for this week, from the athlete's logged loads. */}
              {live && (
                <div className="cc-wk-metrics" style={{ margin: "12px 0 4px" }}>
                  {(["squat", "bench", "deadlift"] as const).map((l) => (
                    <div key={l} className="cc-wk-metric">
                      <div className="cc-wk-metric-lift">{LIFT_LABEL[l]}</div>
                      <div className="cc-wk-metric-row">
                        <span>{stats.base[l].loggedSets}/{stats.base[l].planned} sets</span>
                        <span>{stats.base[l].vol ? tons(stats.base[l].vol) : "—"}</span>
                        <span>e1RM {stats.base[l].e1rm ? fmtKg(Math.round(stats.base[l].e1rm * 10) / 10) : "—"}</span>
                      </div>
                    </div>
                  ))}
                  <div className="cc-wk-metric cc-wk-metric-total">
                    <div className="cc-wk-metric-lift">Total</div>
                    <div className="cc-wk-metric-row"><span>{tons(stats.totalVol)}</span><span>tonnage</span></div>
                  </div>
                </div>
              )}
              <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button className="cc-chip" aria-current={repRange} onClick={() => setRepRange((v) => !v)}>Rep ranges</button>
                {live && <button className="cc-chip" aria-current={showMaxes} onClick={() => setShowMaxes((v) => !v)}>RMs and maxes</button>}
                {prevWeek && (
                  <button className="cc-chip" aria-current={showDiff} onClick={() => setShowDiff((v) => !v)}>Changes vs {soft(prevWeek.name).toLowerCase()}</button>
                )}
                {prevWeek && showDiff && (
                  <span className={`cc-diff-count${totalChanges ? "" : " cc-diff-count-zero"}`}>
                    {totalChanges ? `${totalChanges} change${totalChanges === 1 ? "" : "s"} vs ${soft(prevWeek.name).toLowerCase()}` : `no changes vs ${soft(prevWeek.name).toLowerCase()}`}
                  </span>
                )}
              </div>
              {linearFill && (
                <div
                  style={{
                    marginTop: 10, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                    padding: "9px 13px", borderRadius: 10,
                    background: "rgba(var(--a-accent-rgb, 89 128 166), 0.1)",
                    border: "1px solid rgb(var(--a-accent-rgb, 89 128 166))",
                    font: "500 13px/1.4 var(--font-body)", color: "var(--navy)",
                  }}
                >
                  <span style={{ fontWeight: 700 }}>⚡ Linear ramp is ON.</span>
                  <span>Edit an exercise’s RPE or load here and the earlier weeks fill in as an even ramp (W1 held as the start).</span>
                  <button className="cc-mini" style={{ padding: "6px 12px", fontSize: 13 }} onClick={() => setLinearFill(false)}>Turn off</button>
                </div>
              )}
              <label className="cc-week-date">
                Week of
                <input type="date" value={week.startDate ?? ""} onChange={(e) => setWeekDate(meso, week, e.target.value)} />
                <span className="muted" style={{ font: "400 13px/1 var(--font-body)" }}>
                  {week.startDate ? `starts ${WEEKDAY_NAME[startWeekday(week)!]} · the week runs from here` : "pick any day — the week starts there"}
                </span>
              </label>
            </div>
            <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
              <MiniCalendar startDate={week.startDate} trainingWeekdays={trainingDays.map((d) => d.weekday)} onPick={(iso) => setWeekDate(meso, week, iso)} />
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <button className="cc-mini cc-mini-solid" style={{ padding: "11px 16px", fontSize: 13 }} onClick={publish}>Publish week to athlete</button>
                <button className="cc-mini" style={{ padding: "9px 16px", fontSize: 13 }} onClick={publishBlock}>Publish full block →</button>
                <button
                  className="cc-mini"
                  style={{ padding: "10px 16px", fontSize: 13, background: "rgba(var(--a-accent-rgb, 89 128 166), 0.12)", borderColor: "rgb(var(--a-accent-rgb, 89 128 166))", color: "var(--navy)", fontWeight: 700 }}
                  title="Copies this week out to several identical weeks, then you just edit the last week's RPE/loads and the weeks in between ramp automatically."
                  onClick={startLinearBlock}
                >
                  ⚡ Build linear block (×{copyN})
                </button>
                <button className="cc-mini" style={{ padding: "9px 16px", fontSize: 13 }} onClick={() => copyForwardMany(copyN)}>Copy week forward (×{copyN})</button>
                <button className="cc-mini" style={{ padding: "9px 16px", fontSize: 13 }} onClick={() => setCopyFrom(true)}>Copy from another athlete →</button>
                {live && (
                  <button
                    className="cc-mini"
                    style={{ padding: "9px 16px", fontSize: 13, color: "var(--bad, #b5534f)", borderColor: "color-mix(in srgb, var(--bad, #b5534f) 45%, transparent)" }}
                    onClick={() => {
                      if (!confirm(`Unassign ${athleteName}'s program entirely?\n\nEvery published week is wiped — their app shows rest days (no sessions) until you publish a new block. Logged history, PRs and bodyweight are kept. This can't be undone.`)) return;
                      clearAthleteProgram(athleteId);
                      alert(`${athleteName}'s program has been cleared. Their app will refresh to no program.`);
                    }}
                  >
                    Unassign program
                  </button>
                )}
              </div>
            </div>
          </div>

          {orderedDays.map((d) =>
            d.rest || (!d.exercises.length && !(d.cardio?.length)) ? (
              <div key={d.id} className={`cc-day${week.status === "published" ? " cc-day-published" : ""}${dayMeta(d.weekday).isToday ? " cc-day-today" : ""}`}>
                <div className="cc-rest-day">
                  <span className="cc-day-name">{WEEKDAY_NAME[d.weekday]}{dayMeta(d.weekday).isToday ? <span className="cc-today-tag">Today</span> : null}</span>
                  <span className="cc-day-sub">rest day{dayDate(week, d.weekday) ? ` · ${fmtDay(dayDate(week, d.weekday)!)}` : ""}</span>
                  <div className="cc-day-actions">
                    <button className="cc-xbtn" onClick={() => makeTraining(d.id)}>+ Make training day</button>
                    <button className="cc-xbtn" onClick={() => addCardio(d.id)}>+ Add cardio only</button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                key={d.id}
                className={`cc-day${drop?.dayId === d.id ? " cc-drop-on" : ""}${week.status === "published" ? " cc-day-published" : ""}${dayMeta(d.weekday).isToday ? " cc-day-today" : ""}${dayMeta(d.weekday).done ? " cc-day-done" : ""}`}
                onDragOver={(e) => { e.preventDefault(); if (!drop || drop.dayId !== d.id) setDrop({ dayId: d.id, beforeExId: null }); }}
                onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDrop((c) => (c?.dayId === d.id ? null : c)); }}
                onDrop={(e) => handleDrop(e, d.id)}
              >
                <div className="cc-day-head">
                  <span className="cc-day-name">{WEEKDAY_NAME[d.weekday]}{dayDate(week, d.weekday) ? ` · ${fmtDay(dayDate(week, d.weekday)!)}` : ""}{dayMeta(d.weekday).isToday ? <span className="cc-today-tag">Today</span> : null}{dayMeta(d.weekday).done ? <span className="cc-done-tag">Logged</span> : null}</span>
                  <span className="cc-day-sub">training day · {d.exercises.length} exercises · {d.exercises.reduce((a, e) => a + e.sets, 0)} sets</span>
                  <div className="cc-day-actions">
                    <select className="cc-day-select" value={d.weekday} onChange={(e) => moveDay(d.id, Number(e.target.value))} title="Move to weekday">
                      {WEEK_ORDER.map((wd) => (
                        <option key={wd} value={wd}>{WEEKDAY_NAME[wd]}</option>
                      ))}
                    </select>
                    <button className="cc-xbtn" onClick={() => duplicateDay(d.id)}>Duplicate</button>
                    <button className="cc-xbtn" onClick={() => clearDay(d.id)}>Clear day</button>
                  </div>
                </div>

                <div className="cc-ex-scroll">
                <div className="cc-ex-cols cc-ex-colhead">
                  <span>Exercise · cue</span><span>Video</span><span>Sets</span><span>Reps</span><span>Intensity</span><span>Value</span><span>Suggest kg</span><span>Scheme</span><span style={{ textAlign: "right" }}>Move · copy · ×</span>
                </div>

                {d.exercises.map((ex, exIdx) => {
                  const rdiff = showDiff && prevWeek ? diffByDay[d.id]?.diffs[exIdx] : undefined;
                  const isAmrap = isAmrapReps(ex.reps);
                  // Occurrence of this name earlier in the day → so a top set and its
                  // working sets each line up with last week's matching line.
                  const occ = d.exercises.slice(0, exIdx).filter((x) => x.name.toLowerCase() === ex.name.toLowerCase()).length;
                  const logged = loggedByWeekday[d.weekday]?.[exIdx];
                  const lastWk = prevByWeekday[d.weekday]?.[ex.name.toLowerCase()]?.[occ];
                  const exOpen = openEx.has(ex.id);
                  return (
                  <div
                    key={ex.id}
                    className={`cc-ex-row${dragEx === ex.id ? " cc-dragging" : ""}${isDropBefore(d.id, ex.id) ? " cc-drop-before cc-drop-before-dot" : ""}${rdiff?.isNew ? " cc-diff-new" : rdiff?.changed ? " cc-diff-changed" : ""}`}
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData(DRAG, JSON.stringify({ kind: "row", dayId: d.id, exId: ex.id })); setDragEx(ex.id); }}
                    onDragEnd={() => { setDragEx(null); setDrop(null); }}
                    onDragOver={(e) => rowDragOver(e, d.id, ex.id)}
                    onDrop={(e) => { e.stopPropagation(); handleDrop(e, d.id); }}
                  >
                    <div className="cc-ex-cols">
                      <div className="cc-ex-grip">
                        <input className="cc-ex-name" list="ex-db" value={ex.name} onChange={(e) => mutRow(d.id, ex.id, { name: e.target.value.toUpperCase() })} onBlur={(e) => { ensureInDb(e.target.value, ex.mainLift); applySmartScheme(d.id, ex.id, e.target.value); }} />
                        <input className="cc-ex-cue" placeholder="coach cue" value={ex.cue} onChange={(e) => mutRow(d.id, ex.id, { cue: e.target.value })} />
                        <select
                          className="cc-rpe-chip"
                          data-rpe={ex.rpeMode ?? "auto"}
                          title="Perceived RPE the athlete logs on their app. Auto = on for SBD lifts + variations."
                          value={ex.rpeMode ?? "auto"}
                          onChange={(e) => setRpePrompt({ dayId: d.id, exId: ex.id, name: ex.name, mode: e.target.value as RpeMode })}
                        >
                          {RPE_MODES.map((m) => (
                            <option key={m} value={m}>RPE · {m === "auto" ? `auto (${rpeSummary(ex)})` : RPE_MODE_LABEL[m].toLowerCase()}</option>
                          ))}
                        </select>
                        {(logged || lastWk) && (
                          <div className="cc-ex-refs">
                            {logged && <span className="cc-ref cc-ref-logged"><span className="cc-ref-k">this wk</span>{logged} kg</span>}
                            {lastWk && <span className="cc-ref cc-ref-prev"><span className="cc-ref-k">last wk</span>{lastWk}</span>}
                          </div>
                        )}
                        {showMaxes && bests && bestLabel(ex.name, ex.mainLift, bests) && (
                          <div className="cc-ex-best">{ex.mainLift ? "RMs" : "best"} · {bestLabel(ex.name, ex.mainLift, bests)}</div>
                        )}
                        {live && bests && (
                          <button type="button" className={`cc-ex-hist${exOpen ? " cc-ex-hist-on" : ""}`} onClick={() => toggleEx(ex.id)} title="Show this exercise's rep-maxes (1RM–8RM) and the last session the athlete logged it">
                            {exOpen ? "▾" : "▸"} RMs &amp; last done
                          </button>
                        )}
                        {exOpen && bests && <ExDetail name={ex.name} bests={bests} />}
                        {rdiff && <DiffLine d={rdiff} prevName={prevWeek?.name} />}
                      </div>
                      <input className="cc-in" placeholder="url" value={ex.video} onChange={(e) => mutRow(d.id, ex.id, { video: e.target.value })} />
                      <input className="cc-in" type="number" min={1} value={ex.sets} onChange={(e) => mutRow(d.id, ex.id, { sets: Math.max(1, Number(e.target.value)) })} />
                      {repRange || ex.scheme === "Accessory" || isAmrap ? (
                        <select className="cc-in" value={ex.reps} onChange={(e) => mutRow(d.id, ex.id, { reps: e.target.value, ...(e.target.value === AMRAP_REPS ? { intensity: "rpe" as IntensityType } : {}) })}>
                          {!REP_RANGES.includes(ex.reps) && ex.reps !== AMRAP_REPS && <option value={ex.reps}>{ex.reps || "—"}</option>}
                          {REP_RANGES.map((r) => <option key={r} value={r}>{r}</option>)}
                          <option value={AMRAP_REPS}>AMRAP</option>
                        </select>
                      ) : (
                        <input className="cc-in" list="reps-opts" value={ex.reps} onChange={(e) => mutRow(d.id, ex.id, { reps: e.target.value })} />
                      )}
                      {isAmrap ? (
                        <div className="cc-in" style={{ display: "grid", placeItems: "center", color: "var(--muted)", font: "500 13px/1 var(--font-body)" }} title="AMRAP is RPE-based — enter the goal RPE in the Suggest column.">RPE</div>
                      ) : (
                        <select
                          className="cc-in"
                          value={ex.intensity === "load" ? "fixed" : ex.intensity}
                          onChange={(e) => mutRow(d.id, ex.id, { intensity: e.target.value as IntensityType, ...(e.target.value === "failure" ? { value: "" } : {}) })}
                        >
                          <option value="rpe">RPE</option>
                          <option value="percent">%1RM</option>
                          <option value="fixed">Load</option>
                          <option value="failure">Failure</option>
                          <option value="seconds">Seconds</option>
                          <option value="backoff">Backoff %</option>
                          <option value="linkpct">Link %</option>
                        </select>
                      )}
                      {isAmrap ? (
                        <input className="cc-in" value={ex.value} placeholder="load kg" title="Fixed working load (kg) for the AMRAP set — the athlete logs the reps they hit at this weight." onChange={(e) => mutRow(d.id, ex.id, { value: e.target.value })} onBlur={() => linearAutoFill(d.id, ex.id, "value")} />
                      ) : ex.intensity === "failure" ? (
                        <div className="cc-in" style={{ display: "grid", placeItems: "center", color: "var(--muted)", font: "500 13px/1 var(--font-body)" }} title="No target — the athlete pushes to failure.">To failure</div>
                      ) : ex.intensity === "seconds" ? (
                        <input className="cc-in" value={ex.value} placeholder="secs" title="Hold time in seconds (e.g. 40-60) — the athlete just marks it done" onChange={(e) => mutRow(d.id, ex.id, { value: e.target.value })} onBlur={() => linearAutoFill(d.id, ex.id, "value")} />
                      ) : ex.intensity === "backoff" ? (
                        <input className="cc-in" value={ex.value} placeholder="% off top" title="Auto-backdown: every set after set 1 is this % below the TOP set's logged weight (e.g. 10 → a 100 kg top set gives 90 kg backoffs)." onChange={(e) => mutRow(d.id, ex.id, { value: e.target.value })} onBlur={() => linearAutoFill(d.id, ex.id, "value")} />
                      ) : ex.intensity === "linkpct" ? (
                        <input className="cc-in" value={ex.value} placeholder="% off" title="Linked %: this exercise's load = the source exercise's top LOGGED set minus this %. Pick the source in the next column." onChange={(e) => mutRow(d.id, ex.id, { value: e.target.value })} />
                      ) : ex.intensity === "rpe" ? (
                        <input className="cc-in" list="rpe-opts" value={ex.value} placeholder="RPE" title="Target RPE (5–10, or a range)" onChange={(e) => mutRow(d.id, ex.id, { value: e.target.value })} onBlur={() => linearAutoFill(d.id, ex.id, "value")} />
                      ) : ex.intensity === "percent" ? (
                        <input className="cc-in" value={ex.value} placeholder="%" title={pctToKg(ex) ? `${ex.value}% ≈ ${pctToKg(ex)} of their 1RM` : "% of 1RM (set their PR to compute kg)"} onChange={(e) => mutRow(d.id, ex.id, { value: e.target.value })} onBlur={() => linearAutoFill(d.id, ex.id, "value")} />
                      ) : (
                        <input className="cc-in" value={ex.value} placeholder="kg" title="Working load (kg) — the athlete can only go lighter" onChange={(e) => mutRow(d.id, ex.id, { value: e.target.value })} onBlur={() => linearAutoFill(d.id, ex.id, "value")} />
                      )}
                      {ex.intensity === "linkpct" ? (
                        (() => {
                          const myIdx = d.exercises.findIndex((x) => x.id === ex.id);
                          const opts = d.exercises.map((o, oi) => ({ o, oi })).filter(({ oi }) => oi < myIdx);
                          return (
                            <select className="cc-in cc-in-scheme" value={ex.linkEi ?? ""} title="Source exercise — its top logged set is the reference this % comes off" onChange={(e) => mutRow(d.id, ex.id, { linkEi: e.target.value === "" ? undefined : Number(e.target.value) })}>
                              <option value="">source…</option>
                              {opts.map(({ o, oi }) => <option key={o.id} value={oi}>{o.name || `Exercise ${oi + 1}`}</option>)}
                            </select>
                          );
                        })()
                      ) : isAmrap ? (
                        <input className="cc-in" list="rpe-opts" value={ex.goalRpe ?? ""} placeholder="goal RPE" title="Goal RPE at the fixed load — advisory. The athlete only logs the reps they hit." onChange={(e) => mutRow(d.id, ex.id, { goalRpe: e.target.value })} />
                      ) : ex.intensity === "fixed" || ex.intensity === "load" || ex.intensity === "seconds" || ex.intensity === "backoff" ? (
                        <div className="cc-in" style={{ display: "grid", placeItems: "center", color: "var(--muted)" }} title="This row already shows a concrete number — no separate suggestion needed.">—</div>
                      ) : (
                        <div className="cc-sug-cell">
                          {rpeSuggestBtn(ex, (v) => mutRow(d.id, ex.id, { suggest: v }))}
                          <input className="cc-in" value={ex.suggest ?? ""} placeholder={ex.intensity === "percent" && pctToKg(ex) ? pctToKg(ex) : "kg"} title="Suggested working weight (kg) — shown to the athlete as a hint. It does NOT cap what they enter." onChange={(e) => mutRow(d.id, ex.id, { suggest: e.target.value })} onBlur={() => linearAutoFill(d.id, ex.id, "suggest")} />
                        </div>
                      )}
                      <select className="cc-in cc-in-scheme" value={ex.scheme} onChange={(e) => mutRow(d.id, ex.id, { scheme: e.target.value, ...(e.target.value === "Timed" ? { intensity: "seconds" as IntensityType, value: ex.intensity === "seconds" ? ex.value : "" } : e.target.value === "Auto backdown" ? { intensity: "backoff" as IntensityType, value: ex.intensity === "backoff" ? ex.value : "10" } : {}) })}>
                        {!SCHEMES.includes(ex.scheme as (typeof SCHEMES)[number]) && <option value={ex.scheme}>{ex.scheme || "—"}</option>}
                        {SCHEMES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <div className="cc-row-ctl">
                        <button title="Across the block — ramp this number W1→last, or push this exercise to every later week" onClick={() => setProgress({ dayId: d.id, exId: ex.id })}>⋯</button>
                        <button title="Up" onClick={() => nudge(d.id, ex.id, -1)}>↑</button>
                        <button title="Down" onClick={() => nudge(d.id, ex.id, 1)}>↓</button>
                        <button title="Duplicate" onClick={() => dupRow(d.id, ex.id)}>⧉</button>
                        <button title="Remove" onClick={() => removeRow(d.id, ex.id)}>×</button>
                      </div>
                    </div>
                  </div>
                  );
                })}

                {showDiff && prevWeek && diffByDay[d.id]?.removed.map((r) => (
                  <div key={`rm_${r.id}`} className="cc-ex-removed">
                    <span className="cc-removed-chip">removed</span>
                    <span className="cc-removed-name">{soft(r.name)}</span>
                    <span className="cc-removed-meta">was {r.sets}×{r.reps} · {rowPresc(r)}</span>
                  </div>
                ))}

                <button className={`cc-add-ex${isDropEnd(d.id) ? " cc-drop-before" : ""}`} onClick={() => addRow(d.id, blankRow())}>
                  + Add exercise · or drag one from the database
                </button>

                {/* ---- cardio (time / distance / interval) ---- */}
                {(d.cardio ?? []).map((c) => (
                  <div key={c.id} className="cc-cardio-row">
                    <span className="cc-cardio-ico">🏃</span>
                    <select className="cc-day-select cc-cardio-kind" value={c.discipline ?? ""} onChange={(e) => setCardio(d.id, c.id, { discipline: e.target.value || undefined })} title="Discipline">
                      <option value="">Discipline…</option>
                      {CARDIO_DISCIPLINES.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                    <select className="cc-day-select cc-cardio-kind" value={c.kind} onChange={(e) => setCardio(d.id, c.id, { kind: e.target.value as CardioItem["kind"] })}>
                      <option value="time">Time</option>
                      <option value="distance">Distance</option>
                      <option value="interval">Interval</option>
                    </select>
                    <input
                      className="cc-db-search cc-cardio-val"
                      value={c.value}
                      placeholder={c.kind === "time" ? "e.g. 30 min Z2" : c.kind === "distance" ? "e.g. 5 km easy" : "e.g. 6 × 400 m / 90 s rest"}
                      onChange={(e) => setCardio(d.id, c.id, { value: e.target.value })}
                    />
                    <input
                      className="cc-db-search cc-cardio-note"
                      value={c.note ?? ""}
                      placeholder="note (optional)"
                      onChange={(e) => setCardio(d.id, c.id, { note: e.target.value })}
                    />
                    <button className="cc-xbtn" title="Remove cardio" onClick={() => removeCardio(d.id, c.id)}>✕</button>
                  </div>
                ))}
                <button className="cc-add-ex cc-add-cardio" onClick={() => addCardio(d.id)}>+ Add cardio</button>
                </div>

                {/* ---- per-day note + Option B (alternate session) ---- */}
                <div className="cc-altwrap">
                  <textarea
                    className="cc-day-note"
                    placeholder="Note for the athlete (shown above the A / B choice) — e.g. “Pick B if your shoulder is still cranky.”"
                    value={d.note ?? ""}
                    onChange={(e) => setDayNote(d.id, e.target.value)}
                  />
                  {d.alt === undefined ? (
                    <button className="cc-xbtn cc-add-alt" onClick={() => addAlt(d.id)}>+ Add Option B session</button>
                  ) : (
                    <div className="cc-alt">
                      <div className="cc-alt-head">
                        <span className="cc-alt-badge">Option B</span>
                        <span className="cc-day-sub">the athlete can pick this instead of A · {d.alt.length} exercises</span>
                        <button className="cc-xbtn" onClick={() => removeAlt(d.id)}>Remove Option B</button>
                      </div>
                      {renderAltRows(d.alt, { mut: (exId, patch) => altMutRow(d.id, exId, patch), nudge: (exId, dir) => altNudge(d.id, exId, dir), remove: (exId) => altRemoveRow(d.id, exId), add: () => altAddRow(d.id), addLabel: "+ Add exercise to Option B" })}
                    </div>
                  )}
                </div>
              </div>
            ),
          )}
          {/* ---- the week's pain alternative ---- */}
          <div className="cc-day" style={{ borderStyle: week.pain ? "solid" : "dashed" }}>
            <div className="cc-day-head">
              <span className="cc-day-name">🩹 Pain alternative</span>
              <span className="cc-day-sub">
                {week.pain ? `${week.pain.length} exercises · the athlete can swap ONE training day this week for this session` : "optional · one extra session per week, not tied to a day — for when pain is too high"}
              </span>
            </div>
            {week.pain === undefined ? (
              <button className="cc-xbtn cc-add-alt" onClick={() => mutWeek((w) => ({ ...w, pain: [blankRow()] }))}>+ Add pain alternative for this week</button>
            ) : (
              <div className="cc-alt">
                <div className="cc-alt-head">
                  <span className="cc-alt-badge">🩹 Pain alternative</span>
                  <span className="cc-day-sub">shown on every training day of this week · usable once</span>
                  <button className="cc-xbtn" onClick={() => mutWeek((w) => ({ ...w, pain: undefined, painNote: undefined }))}>Remove</button>
                </div>
                <textarea
                  className="cc-day-note"
                  placeholder="Note for the athlete — e.g. “Pick this if your back is flaring up: no axial loading today.”"
                  value={week.painNote ?? ""}
                  onChange={(e) => mutWeek((w) => ({ ...w, painNote: e.target.value }))}
                />
                {renderAltRows(week.pain, painOps)}
              </div>
            )}
          </div>
        </section>

        {/* ---------------- right: exercise database ---------------- */}
        <aside className="cc-side-panel">
          <div className="cc-meso">
            <div className="cc-side-k">Exercise database</div>
            <p style={{ font: "400 13px/1.4 var(--font-body)", color: "var(--muted)", margin: "0 0 10px" }}>
              Shared by every coach. Drag a name into a day, or click to add it to the last training day.
            </p>
            <input className="cc-db-search" placeholder="Search the database" value={dbSearch} onChange={(e) => setDbSearch(e.target.value)} />
            <div className="cc-db-filters">
              {(["all", "squat", "bench", "deadlift", "pull", "accessory"] as const).map((g) => (
                <button key={g} aria-current={dbFilter === g} onClick={() => setDbFilter(g)}>{g}</button>
              ))}
            </div>
            <div style={{ maxHeight: 360, overflowY: "auto" }}>
              {shownDb.map((ex) => (
                <div
                  key={ex.id}
                  className="cc-db-item"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(DRAG, JSON.stringify({ kind: "db", dbId: ex.id }))}
                  onClick={() => { const last = trainingDays[trainingDays.length - 1]; if (last) addRow(last.id, dbToRow(ex)); }}
                >
                  <div className="cc-db-name">{soft(ex.name)}</div>
                  <div className="cc-db-grp">{ex.group}</div>
                </div>
              ))}
              {!shownDb.length && <div className="cc-cell-s">No matches.</div>}
            </div>
            <div className="cc-side-k" style={{ marginTop: 14 }}>Add to the database</div>
            <input className="cc-db-search" style={{ marginBottom: 6 }} placeholder="Exercise name" value={newExName} onChange={(e) => setNewExName(e.target.value.toUpperCase())} />
            <input className="cc-db-search" style={{ marginBottom: 8 }} placeholder="Video url (optional)" value={newExVideo} onChange={(e) => setNewExVideo(e.target.value)} />
            <button className="cc-fullbtn" style={{ background: "var(--navy)", color: "#fff", borderColor: "var(--navy)" }} onClick={addDbExercise}>Save exercise</button>
          </div>
        </aside>
      </div>

      {progress && (() => {
        const day = week.days.find((d) => d.id === progress.dayId);
        const ex = day?.exercises.find((e) => e.id === progress.exId);
        if (!ex) return null;
        return (
          <BlockModal
            ex={ex}
            weekNames={meso.weeks.map((w) => soft(w.name))}
            curWeekIndex={meso.weeks.findIndex((w) => w.id === week.id)}
            onRamp={(from, to) => applyRamp(progress.dayId, progress.exId, from, to)}
            onPushLater={() => applyRowToLaterWeeks(progress.dayId, progress.exId)}
            onClose={() => setProgress(null)}
          />
        );
      })()}

      {copyFrom && (
        <CopyWeekModal currentAthleteId={athleteId} onCopy={copyWeekInto} onClose={() => setCopyFrom(false)} />
      )}

      {notesFor && (() => {
        const m = program.mesocycles.find((x) => x.id === notesFor);
        return m ? <BlockNotesEditor athleteId={athleteId} athleteName={athleteName} meso={m} onClose={() => setNotesFor(null)} /> : null;
      })()}
      {rpePrompt && (
        <div className="cc-modal-scrim" onClick={() => setRpePrompt(null)}>
          <div className="cc-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="cc-modal-title">RPE · {RPE_MODE_LABEL[rpePrompt.mode].toLowerCase()} — apply where?</div>
            <div className="cc-modal-sub">Set “{rpePrompt.name || "this exercise"}” to log perceived RPE {rpePrompt.mode === "auto" ? "automatically" : RPE_MODE_LABEL[rpePrompt.mode].toLowerCase()}. Choose how far it reaches.</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}>
              {([
                ["session", "Only this session", "Just this day's exercise."],
                ["block", "This whole block", "Every time this exercise appears in this block."],
                ["always", "Always for this exercise", "Saved as the default so it applies whenever you use this exercise, in any block."],
              ] as const).map(([scope, title, desc], i) => (
                <button
                  key={scope}
                  onClick={() => applyRpe(scope)}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "13px 15px", borderRadius: 12, cursor: "pointer", whiteSpace: "normal", textTransform: "none", border: i === 0 ? "1px solid var(--navy, #1d2b3a)" : "1px solid var(--divider, rgba(29,31,32,.16))", background: i === 0 ? "var(--navy, #1d2b3a)" : "transparent", color: i === 0 ? "#fff" : "var(--navy, #1d2b3a)" }}
                >
                  <div style={{ font: "600 14px/1.3 var(--font-body, inherit)" }}>{title}{i === 0 ? <span style={{ fontWeight: 600, opacity: .8 }}> · Recommended</span> : ""}</div>
                  <div style={{ font: "400 13.5px/1.5 var(--font-body, inherit)", opacity: i === 0 ? .85 : 1, color: i === 0 ? undefined : "var(--muted)", marginTop: 4 }}>{desc}</div>
                </button>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
              <button onClick={() => setRpePrompt(null)} style={{ border: "none", background: "transparent", color: "var(--muted)", cursor: "pointer", font: "600 13.5px/1 var(--font-body, inherit)", padding: "6px 8px" }}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {pubPrompt && (
        <div className="cc-modal-scrim" onClick={() => setPubPrompt(null)}>
          <div className="cc-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 470 }}>
            <div className="cc-modal-title">This week already has logged sessions</div>
            <div className="cc-modal-sub">
              {athleteName} has already trained {pubPrompt.length} day{pubPrompt.length === 1 ? "" : "s"} this week
              ({pubPrompt.map((d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })).join(", ")}).
              How should the changes be applied? Their logged data is never deleted.
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}>
              <button
                onClick={() => doPublish(true)}
                style={{ display: "block", width: "100%", textAlign: "left", padding: "13px 15px", borderRadius: 12, cursor: "pointer", border: "1px solid var(--navy, #1d2b3a)", background: "var(--navy, #1d2b3a)", color: "#fff", whiteSpace: "normal", textTransform: "none" }}
              >
                <div style={{ font: "600 14px/1.3 var(--font-body, inherit)" }}>Update upcoming days only <span style={{ fontWeight: 600, opacity: .8 }}>· Recommended</span></div>
                <div style={{ font: "400 13.5px/1.5 var(--font-body, inherit)", opacity: .85, marginTop: 4 }}>Days they've already logged stay exactly as they did them; only the days still to come get the new plan.</div>
              </button>
              <button
                onClick={() => doPublish(false)}
                style={{ display: "block", width: "100%", textAlign: "left", padding: "13px 15px", borderRadius: 12, cursor: "pointer", border: "1px solid var(--divider, rgba(29,31,32,.16))", background: "transparent", color: "var(--navy, #1d2b3a)", whiteSpace: "normal", textTransform: "none" }}
              >
                <div style={{ font: "600 14px/1.3 var(--font-body, inherit)" }}>Overwrite the whole week</div>
                <div style={{ font: "400 13.5px/1.5 var(--font-body, inherit)", color: "var(--muted)", marginTop: 4 }}>Applies the new plan to every day. Their logged numbers are kept, but sessions they've already done get re-arranged to fit the new plan.</div>
              </button>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
              <button onClick={() => setPubPrompt(null)} style={{ border: "none", background: "transparent", color: "var(--muted)", cursor: "pointer", font: "600 13.5px/1 var(--font-body, inherit)", padding: "6px 8px" }}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------- copy a week from another athlete --- */
function CopyWeekModal({ currentAthleteId, onCopy, onClose }: { currentAthleteId: string; onCopy: (days: Day[]) => void; onClose: () => void }) {
  // Athletes (other than this one) who actually have a written block to copy from.
  const sources = useMemo(() => {
    return getClients()
      .filter((c) => c.athleteId !== currentAthleteId && !c.disabled)
      .map((c) => ({ id: c.athleteId, name: c.name, program: peekProgram(c.athleteId) }))
      .filter((s) => s.program && s.program.mesocycles.some((m) => m.weeks.some((w) => w.days.some((d) => !d.rest && d.exercises.length))));
  }, [currentAthleteId]);

  const [athlete, setAthlete] = useState(() => sources[0]?.id ?? "");
  const src = sources.find((s) => s.id === athlete);
  // Flatten the chosen athlete's weeks into pickable options.
  const weeks = useMemo(() => {
    if (!src?.program) return [] as { key: string; label: string; days: Day[]; ex: number }[];
    return src.program.mesocycles.flatMap((m) =>
      m.weeks
        .filter((w) => w.days.some((d) => !d.rest && d.exercises.length))
        .map((w) => ({
          key: w.id,
          label: `${m.name} · ${w.name}`,
          days: w.days,
          ex: w.days.reduce((a, d) => a + (d.rest ? 0 : d.exercises.length), 0),
        })),
    );
  }, [src]);
  const [weekKey, setWeekKey] = useState(() => weeks[0]?.key ?? "");
  const chosen = weeks.find((w) => w.key === weekKey) ?? weeks[0];

  return (
    <div className="cc-modal-scrim" onClick={onClose}>
      <div className="cc-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cc-modal-title">Copy a week from another athlete</div>
        <div className="cc-modal-sub">Fills the week you have open with the chosen structure. Names, dates and RPEs come along — the open week keeps its own date and published status.</div>
        {sources.length === 0 ? (
          <p style={{ font: "400 13.5px/1.5 var(--font-body)", color: "var(--muted)", margin: "16px 0" }}>No other athletes have a written block to copy from yet.</p>
        ) : (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, margin: "16px 0 6px" }}>
              <label className="cc-prog-field" style={{ textTransform: "none" }}>Athlete
                <select className="cc-day-select" value={athlete} onChange={(e) => { setAthlete(e.target.value); setWeekKey(""); }}>
                  {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="cc-prog-field" style={{ textTransform: "none" }}>Week
                <select className="cc-day-select" value={chosen?.key ?? ""} onChange={(e) => setWeekKey(e.target.value)}>
                  {weeks.map((w) => <option key={w.key} value={w.key}>{w.label} · {w.ex} exercises</option>)}
                </select>
              </label>
            </div>
            <p style={{ font: "400 13px/1.4 var(--font-body)", color: "var(--warn)", margin: "8px 0 0" }}>
              This replaces every day currently in the open week.
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
              <button className="cc-mini" onClick={onClose}>Cancel</button>
              <button className="cc-mini cc-mini-solid" disabled={!chosen} onClick={() => chosen && onCopy(chosen.days)}>Copy into this week</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------ across-the-block modal (⋯) --- */
// One home for block-wide edits of a single exercise: a linear ramp of its number
// across every week (RPE / %1RM / load / seconds / backoff), and a "push this
// exercise to every later week" so a tweak carries forward.
function BlockModal({ ex, weekNames, curWeekIndex, onRamp, onPushLater, onClose }: {
  ex: ExRow;
  weekNames: string[];
  curWeekIndex: number;
  onRamp: (from: number, to: number) => void;
  onPushLater: () => void;
  onClose: () => void;
}) {
  const t = ex.intensity;
  const canRamp = t === "rpe" || t === "percent" || t === "fixed" || t === "load" || t === "seconds" || t === "backoff";
  const step = t === "rpe" ? 0.5 : t === "fixed" || t === "load" ? 2.5 : 1;
  const unit = t === "rpe" ? "RPE" : t === "percent" || t === "backoff" ? "%" : t === "fixed" || t === "load" ? "kg" : t === "seconds" ? "s" : "";
  const label = (v: number) => (t === "rpe" ? `RPE${v}` : t === "percent" || t === "backoff" ? `${v}%` : t === "fixed" || t === "load" ? `${v} kg` : t === "seconds" ? `${v} s` : String(v));
  const cur = parseFloat(String(ex.value).replace(",", "."));
  const base = isFinite(cur) ? cur : t === "rpe" ? 7 : t === "percent" ? 70 : 0;
  const [from, setFrom] = useState(base);
  const [to, setTo] = useState(t === "rpe" ? Math.min(10, base + 2) : t === "percent" ? Math.min(100, base + 10) : base + (t === "fixed" || t === "load" ? 10 : 0));
  const n = weekNames.length;
  const round = (x: number) => Math.round(x / step) * step;
  const valAt = (i: number) => (n <= 1 ? from : round(from + ((to - from) * i) / (n - 1)));
  const isLast = curWeekIndex >= n - 1;
  return (
    <div className="cc-modal-scrim" onClick={onClose}>
      <div className="cc-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cc-modal-title">Across the block</div>
        <div className="cc-modal-sub">{ex.name || "this exercise"} · {n} week{n === 1 ? "" : "s"}</div>

        {canRamp ? (
          <>
            <div className="cc-side-k" style={{ marginTop: 16 }}>Linear ramp · {weekNames[0]} → {weekNames[n - 1] ?? weekNames[0]}</div>
            <div style={{ display: "flex", gap: 14, margin: "8px 0 6px" }}>
              <label className="cc-prog-field">Start ({unit})
                <input type="number" step={step} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
              </label>
              <span style={{ alignSelf: "flex-end", paddingBottom: 8, color: "var(--muted)" }}>→</span>
              <label className="cc-prog-field">End ({unit})
                <input type="number" step={step} value={to} onChange={(e) => setTo(Number(e.target.value))} />
              </label>
            </div>
            <div className="cc-prog-preview">
              {weekNames.map((wn, i) => (
                <div key={i} className="cc-prog-chip"><span>{wn}</span><strong>{label(valAt(i))}</strong></div>
              ))}
            </div>
            <p style={{ font: "400 13px/1.4 var(--font-body)", color: "var(--muted)", margin: "10px 0 0" }}>
              Even jumps across the block, rounded to {step}{unit ? ` ${unit}` : ""}.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
              <button className="cc-mini cc-mini-solid" onClick={() => onRamp(from, to)}>Ramp {n} week{n === 1 ? "" : "s"}</button>
            </div>
          </>
        ) : (
          <p style={{ font: "400 13px/1.5 var(--font-body)", color: "var(--muted)", margin: "14px 0 0" }}>
            “{t}” has no single number to ramp — but you can still push this exercise to every later week below.
          </p>
        )}

        <div style={{ height: 1, background: "var(--line, rgba(0,0,0,.09))", margin: "18px 0" }} />
        <div className="cc-side-k">Change every week to come</div>
        <p style={{ font: "400 13px/1.4 var(--font-body)", color: "var(--muted)", margin: "6px 0 10px" }}>
          Copy this exercise — name, sets, reps, intensity, scheme — into the same slot of every week after {weekNames[curWeekIndex] ?? "this one"}. Use it when you tweak an exercise and want the change to carry forward.
        </p>
        <button className="cc-mini" style={{ width: "100%" }} disabled={isLast} onClick={onPushLater}>
          {isLast ? "This is the last week of the block" : `Apply to all weeks after ${weekNames[curWeekIndex] ?? ""} →`}
        </button>

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
          <button className="cc-mini" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ dates --- */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function fmtDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return `${d.getDate()} ${MON[d.getMonth()]}`;
}
function fmtShort(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return `wk of ${d.getDate()} ${MON[d.getMonth()]}`;
}
function fmtRange(startIso: string): string {
  const s = new Date(`${startIso}T00:00:00`);
  const e = new Date(s);
  e.setDate(e.getDate() + 6);
  return `${s.getDate()} ${MON[s.getMonth()]} – ${e.getDate()} ${MON[e.getMonth()]}`;
}

/**
 * Interactive month view: click any day to start the week there (the 7-day week
 * runs from the day you pick). Training days in the current week are filled;
 * arrows page through months so you can place a block weeks ahead.
 */
function MiniCalendar({ startDate, trainingWeekdays, onPick }: { startDate?: string; trainingWeekdays: number[]; onPick: (iso: string) => void }) {
  const today = localIso(new Date());
  const anchor = startDate ?? today;
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    const d = new Date(`${anchor}T00:00:00`);
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  // Follow the week when the coach changes its date elsewhere.
  const anchorKey = `${new Date(`${anchor}T00:00:00`).getFullYear()}-${new Date(`${anchor}T00:00:00`).getMonth()}`;
  const [lastAnchor, setLastAnchor] = useState(anchorKey);
  if (anchorKey !== lastAnchor) {
    const d = new Date(`${anchor}T00:00:00`);
    setView({ y: d.getFullYear(), m: d.getMonth() });
    setLastAnchor(anchorKey);
  }

  const inWeek = new Set<string>();
  if (startDate) {
    const start = new Date(`${startDate}T00:00:00`);
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      inWeek.add(localIso(d));
    }
  }
  const trainSet = new Set(trainingWeekdays);

  const { y: year, m: month } = view;
  const step = (delta: number) => setView(({ y, m }) => { const d = new Date(y, m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(localIso(new Date(year, month, day)));

  return (
    <div className="cc-minical">
      <div className="cc-minical-head">
        <button type="button" className="cc-minical-nav" onClick={() => step(-1)} aria-label="Previous month">‹</button>
        <div className="cc-minical-title">{["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][month]} {year}</div>
        <button type="button" className="cc-minical-nav" onClick={() => step(1)} aria-label="Next month">›</button>
      </div>
      <div className="cc-minical-grid">
        {["M", "T", "W", "T", "F", "S", "S"].map((w, i) => (
          <span key={i} className="cc-minical-wd">{w}</span>
        ))}
        {cells.map((iso, i) => {
          if (!iso) return <span key={i} />;
          const wd = new Date(`${iso}T00:00:00`).getDay();
          const on = inWeek.has(iso);
          const train = on && trainSet.has(wd); // made = has a session
          const rest = on && !train; // in the week but no session
          const isToday = iso === today;
          const isStart = iso === startDate;
          return (
            <button
              type="button"
              key={i}
              title={`Start this week on ${fmtDay(iso)}`}
              onClick={() => onPick(iso)}
              className={`cc-minical-day cc-minical-day-btn${on ? " cc-mc-on" : ""}${train ? " cc-mc-train" : ""}${rest ? " cc-mc-rest" : ""}${isToday ? " cc-mc-today" : ""}${isStart ? " cc-mc-start" : ""}`}
            >
              {Number(iso.slice(-2))}
            </button>
          );
        })}
      </div>
      <div className="cc-minical-legend">
        <span><i className="cc-mc-swatch cc-mc-train" /> made</span>
        <span><i className="cc-mc-swatch cc-mc-rest" /> rest</span>
        <span><i className="cc-mc-swatch cc-mc-on" /> this week</span>
      </div>
      <p style={{ font: "400 12.5px/1.4 var(--font-body)", color: "var(--muted)", margin: "8px 0 0" }}>Click a day to start the week there.</p>
    </div>
  );
}
