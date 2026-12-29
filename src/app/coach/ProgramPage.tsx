import { exName, nameKey, nameMatches, resolveName } from "../../lib/program/exerciseNames";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  loadProgram, saveProgram, loadExercises, saveExercises, toTemplate, toPainTemplate, blankRow, dbToRow, uid,
  startWeekday, weekForToday, landingWeek, blockIsOver, mondayOf, shareProgram, cloneShared, setExerciseRpe, dayDate,
  type DbExercise, type ExGroup, type ExRow, type Mesocycle, type Program, type RpeMode, type Week,
  addExercise,
} from "./coachProgram";
import * as ops from "./programOps";
import { changesBetween, followChart, progress, stepApplies, stepRow, type Locked, type Step } from "./progression";
import type { Loc, RowRef } from "./programOps";
import { fmtRange, localIso, weekSyncStatus } from "./programView";
import { DRAG, ProgramContext, WeekBlock, type Api, type Drop, type Layout, type ProgramCtx } from "./ProgramWeek";
import { AddWeeksModal, BlockModal, CopyWeekModal, LibraryModal, ProgressModal, PublishModal, RpeScopeModal, WeekDatesModal, type AddWeeksChoice } from "./ProgramModals";
import { BlockNotesEditor } from "./BlockNotesEditor";
import { Menu, MenuItem, MenuLine } from "./Menu";
import { Icon } from "./Icon";
import { Avatar } from "./Avatar";
import { Sheet } from "./PhoneNav";
import { isPhone, usePhone } from "./phone";
import { openOnToday, slideToToday } from "./openOnToday";
import { subscribeCoach } from "./coachData";
import { ExternalsStrip } from "./ExternalsView";
import { showToast } from "../athlete/toast";
import { soft } from "../athlete/softText";
import { noteHasContent } from "../../lib/program/blockNotes";
import { notifyAthletePublished } from "../../lib/auth/coachAuth";
import { clearAthleteProgram, clearWeekLogs, exerciseBests, viewDashboard, getDashboardModel, loggedDatesForWeek, publishProgramWeek, setProgramLabels } from "../../lib/data/athleteData";

/**
 * The program page: opens on the running week, with every other week one click away in
 * the week bar. The athlete's real numbers are on top and every edit is in the same
 * place: sets, reps and load are typed straight into the exercise, the rest is behind a
 * click on its name; a day, a week and the block each have their own menu. Edits are saved as you type and only reach
 * the athlete when you publish. `readOnly` (the nutritionist) shows it, changes nothing.
 */

const LAYOUT_KEY = "ssc.coach.programLayout";
const COLORCODE_KEY = "ssc.coach.colorCode";
const PANEL_KEY = "ssc.coach.exercisePanel";
const MG_LEGEND = [["squat", "Squat"], ["bench", "Bench"], ["deadlift", "Deadlift"], ["pull", "Back and pull"]] as const;
const UNDO_STEPS = 60;

const keep = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const today = () => localIso(new Date());
const lower = (s: string) => soft(s).toLowerCase();
const andList = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);

function groupFromName(name: string, mainLift: ExRow["mainLift"]): ExGroup {
  if (mainLift) return mainLift;
  const n = name.toLowerCase();
  if (/(squat|lunge|leg press|leg extension|hack)/.test(n)) return "squat";
  if (/(bench|press|dip|fly|tricep)/.test(n)) return "bench";
  if (/(deadlift|rdl|romanian|hinge|good ?morning|pull-through)/.test(n)) return "deadlift";
  if (/(row|pull|chin|lat|face pull)/.test(n)) return "pull";
  return "accessory";
}

type Dialog =
  | { is: "dates" | "addWeeks" | "copyFrom"; weekId: string }
  | { is: "progress"; weekId: string; tab: "step" | "weeks" }
  | { is: "publish"; weekId: string; dates: string[] }
  | { is: "across"; at: RowRef }
  | { is: "rpe"; at: RowRef; name: string; mode: RpeMode }
  | { is: "library" } | { is: "notes" };

export function ProgramPage({ athleteId, athleteName, avatar, live, coachName = "Coach", readOnly = false, pages }: { /** the athlete's other pages, on a phone behind the options */ pages?: { label: string; open: () => void }[];  athleteId: string; athleteName: string; avatar?: string; live: boolean; coachName?: string; readOnly?: boolean }) {
  const [program, setProgram] = useState<Program>(() => loadProgram(athleteId));
  const [exercises, setExercises] = useState<DbExercise[]>(() => loadExercises());
  const now = useRef(program); // the newest program, for handlers that outlive a render
  const history = useRef<{ program: Program; key: string }[]>([]);
  const [undoable, setUndoable] = useState(false);
  const saving = useRef(false);

  // ---- saving: every edit goes through commit ----
  /** `key`: edits with the same key right after each other (typing) are one undo step. */
  const commit = (p: Program, key = "") => {
    const h = history.current;
    if (p === now.current) return;
    if (!key || h[h.length - 1]?.key !== key) h.push({ program: now.current, key });
    if (h.length > UNDO_STEPS) h.shift();
    setUndoable(true);
    write(p);
  };
  const write = (p: Program) => {
    now.current = p;
    setProgram(p);
    saving.current = true;
    try { saveProgram(p); } finally { saving.current = false; }
  };
  const forgetHistory = () => { history.current = []; setUndoable(false); };
  const undo = () => {
    const last = history.current.pop();
    if (!last) return;
    setUndoable(history.current.length > 0);
    setEditing(null);
    // Untouched weeks keep their identity, so the one that differs is the one it was about.
    const old = new Map(now.current.mesocycles.flatMap((m) => m.weeks).map((w) => [w.id, w]));
    const hit = last.program.mesocycles.flatMap((m) => m.weeks.map((w) => ({ m, w }))).filter(({ w }) => old.get(w.id) !== w);
    write(last.program);
    if (hit.length && !hit.some(({ w }) => w.id === shownId.current)) lookAt(hit[0].w.id);
  };

  // Saved somewhere else (a cloud pull, another page): show that. An undo step from
  // before it could bring back an old copy, so those are dropped.
  useEffect(() => {
    const reload = () => {
      if (saving.current) return;
      const p = loadProgram(athleteId);
      if (JSON.stringify(p) === JSON.stringify(now.current)) return;
      now.current = p;
      setProgram(p);
      forgetHistory();
    };
    const onProg = (e: Event) => { const id = (e as CustomEvent).detail; if (!id || id === athleteId) reload(); };
    reload();
    window.addEventListener("ssc-program", onProg);
    window.addEventListener("focus", reload);
    return () => { window.removeEventListener("ssc-program", onProg); window.removeEventListener("focus", reload); };
  }, [athleteId]);
  // New logs or a publish: the plan is the same, the numbers on top aren't.
  const [rev, setRev] = useState(0);
  useEffect(() => subscribeCoach(() => { if (!saving.current) setRev((n) => n + 1); }), []);

  // ---- which block, which weeks ----
  const currentId = useMemo(() => weekForToday(program, today()), [program]);
  const [pickedId, setPickedId] = useState<string | null>(null); // follows the running block until another is picked
  const meso = program.mesocycles.find((m) => m.id === pickedId) ?? landingWeek(program, today()).meso;
  const mesoRef = useRef(meso);
  mesoRef.current = meso;
  const past = program.mesocycles.filter((m) => !m.hidden && blockIsOver(program, m, today()));
  const hiddenBlocks = program.mesocycles.filter((m) => m.hidden);
  const [openWeeks, setOpenWeeks] = useState<Set<string>>(() => new Set(currentId ? [currentId] : []));
  const showWeek = (id: string) => setOpenWeeks((s) => (s.has(id) ? s : new Set(s).add(id)));
  useEffect(() => { if (currentId) showWeek(currentId); }, [currentId]);

  // One week at a time: the running one, until another is picked in the week bar.
  const phone = usePhone();
  const [picked, setLayout] = useState<Layout>(() => { const v = readOnly ? null : localStorage.getItem(LAYOUT_KEY); return v === "rows" || v === "cols" ? v : "one"; });
  const layout: Layout = phone && picked === "cols" ? "one" : picked; // weeks side by side don't fit a phone
  const [weekId, setWeekId] = useState<string | null>(null);
  const weeks = readOnly ? meso.weeks : meso.weeks.filter((w) => !w.hidden);
  const shown = weeks.find((w) => w.id === weekId) ?? weeks.find((w) => w.id === currentId) ?? (blockIsOver(program, meso, today()) ? weeks[weeks.length - 1] : weeks[0]) ?? meso.weeks[0];
  const shownId = useRef(shown.id);
  shownId.current = shown.id;
  // Every week you can step to, across the blocks.
  const line = useMemo(() => program.mesocycles.filter((m) => !m.hidden || m.id === meso.id).flatMap((m) => m.weeks.filter((w) => readOnly || !w.hidden).map((w) => ({ m, w }))), [program, meso.id, readOnly]);
  const at = line.findIndex((x) => x.w.id === shown.id);
  const lookAt = (id: string) => {
    const m = now.current.mesocycles.find((x) => x.weeks.some((w) => w.id === id));
    if (!m) return;
    setPickedId(m.id);
    setWeekId(id);
    showWeek(id);
    if (layout !== "one") requestAnimationFrame(() => document.querySelector(`[data-week="${id}"]`)?.scrollIntoView({ block: "start", inline: "center", behavior: "smooth" }));
  };
  const goTo = (id: string) => { setEditing(null); lookAt(id); };
  const land = () => (layout === "one" ? slideToToday(".cc-view-today") : openOnToday(".cc-wk-current", ".cc-view-today"));
  const goToday = () => { setPickedId(null); setWeekId(null); setEditing(null); if (currentId) showWeek(currentId); requestAnimationFrame(land); };
  const hop = useRef<(by: -1 | 1) => void>(() => {});
  hop.current = (by) => { const to = line[at + by]; if (to) goTo(to.w.id); };
  useLayoutEffect(land, [currentId]); // eslint-disable-line react-hooks/exhaustive-deps
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { // the picked week stays in sight when a long block scrolls
    const box = bar.current, on = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (box && on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [shown.id, layout]);

  // ---- how it looks ----
  const [colorCode, setColorCode] = useState(() => localStorage.getItem(COLORCODE_KEY) === "1");
  const [panel, setPanel] = useState(() => !readOnly && localStorage.getItem(PANEL_KEY) === "1");
  const [adding, setAdding] = useState(false); // the same database, as a window on a phone
  const [diffs, setDiffs] = useState(() => !isPhone());
  const [tools, setTools] = useState(false); // on a phone everything but the weeks and the training is behind one button
  const tight = phone && layout === "one" && !tools;
  const [maxes, setMaxes] = useState(false);
  const [suggest, setSuggest] = useState(false);
  const [ramp, setRamp] = useState(false);
  const rampRef = useRef(ramp);
  rampRef.current = ramp;

  const [editing, setEditing] = useState<RowRef | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const dropRef = useRef<Drop | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [target, setTarget] = useState<{ weekId: string; loc: Loc } | null>(null); // where a click in the database adds

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bests = useMemo(() => (live ? exerciseBests(athleteId) : null), [live, athleteId, rev]);
  const oneRm = useMemo(() => {
    const prs = getDashboardModel(athleteId).prs;
    const kg = (k: string) => parseFloat(prs.find((x) => x.key === k)?.value.replace(",", ".") ?? "") || 0;
    return { squat: kg("squat"), bench: kg("bench"), deadlift: kg("deadlift") };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [athleteId, rev]);

  // ---- the shared exercise database ----
  /** New names typed into a program file themselves, in one write. */
  const fileExercises = (items: { name: string; mainLift: ExRow["mainLift"] }[]) => {
    const list = loadExercises(), names = list.map((x) => x.name), have = new Set(names.map(nameKey));
    const added: DbExercise[] = [];
    for (const it of items) {
      const name = resolveName(it.name, names), k = nameKey(name);
      if (!name || name === "NEW EXERCISE" || have.has(k)) continue;
      have.add(k);
      added.push({ id: uid("db"), name, group: groupFromName(name, it.mainLift) });
    }
    if (!added.length) return;
    saveExercises([...added, ...list]);
    setExercises([...added, ...list]);
  };

  // ---- publishing ----
  const weekOf = (id: string) => ops.findWeek(now.current, id);
  /** `onlyUpcoming` leaves days the athlete already logged exactly as they are. */
  const toApp = (m: Mesocycle, w: Week, startDate: string, onlyUpcoming: boolean) =>
    publishProgramWeek(athleteId, toTemplate(w), { blockStart: startDate, weekStartsOn: startWeekday({ ...w, startDate }) ?? undefined, blockName: m.name, weekName: w.name, onlyUpcoming, pain: toPainTemplate(w) });
  const send = (ids: string[], onlyUpcoming: boolean) => {
    const hits = ids.map(weekOf).filter((x) => x !== null);
    if (!hits.length) return;
    // Without a date a week would land nowhere, so an undated one starts this week.
    const startOf = (w: Week) => w.startDate ?? mondayOf(today());
    if (live) for (const { meso: m, week: w } of hits) toApp(m, w, startOf(w), onlyUpcoming);
    fileExercises(hits.flatMap(({ week: w }) => w.days.flatMap((d) => d.exercises)));
    let p = now.current;
    for (const id of ids) p = ops.mapWeek(p, id, (w) => ({ ...w, status: "published", startDate: startOf(w) }));
    write({ ...p, currentWeekId: weekForToday(p, today()) });
    forgetHistory();
    if (live) void notifyAthletePublished(athleteId, hits[0].meso.name);
    const what = hits.length === 1 ? soft(hits[0].week.name) : `${hits.length} weeks`;
    showToast(`${what} published. It's in ${athleteName}'s app now.`);
  };
  const publishBlock = () => {
    const m = mesoRef.current;
    const weeks = m.weeks.filter((w) => !w.hidden && w.startDate && w.days.some((d) => d.exercises.length));
    if (!weeks.length) { alert("No dated weeks with training in this block yet. Give each week a start date first."); return; }
    if (!confirm(`Publish all ${weeks.length} week(s) of ${m.name} to ${athleteName}?\n\nEach week goes live on its own start date. Days already logged stay as they are.`)) return;
    send(weeks.map((w) => w.id), true);
  };

  // ---- progression ----
  /** What the athlete already trained stays as it was planned. */
  const locked: Locked = (w, d) => { const date = live ? dayDate(w, d.weekday) : null; return !!date && !!w.startDate && loggedDatesForWeek(athleteId, w.startDate).includes(date); };
  const stepWeek = (id: string, step: Step) => {
    const w = weekOf(id)?.week;
    if (!w) return;
    const next = progress(now.current, id, { step, scope: "week" }, oneRm, locked);
    const n = changesBetween(now.current, next).length;
    const open = w.days.filter((d) => !locked(w, d)).flatMap((d) => [...d.exercises, ...(d.alt ?? [])]);
    const could = open.filter((r) => stepApplies(r, step)), stuck = could.filter((r) => stepRow(r, step) === r).length;
    const what = step.rpe ? `${step.rpe} RPE` : step.pct ? `${step.pct}% load` : `${String(step.kg)} kg`;
    const why = step.rpe ? "already at RPE 10" : "too light for a 2.5 kg step";
    const parts = n
      ? [`${soft(w.name)}: ${n} exercise${n === 1 ? "" : "s"} +${what}`, stuck ? `${stuck} stayed the same (${why})` : ""]
      : [could.length ? `Nothing changed: ${why}` : `Nothing in ${lower(w.name)} ${step.rpe ? "runs on an RPE" : "has a load"}${w.days.some((d) => locked(w, d)) ? " that isn't logged yet" : ""}`];
    if (n) commit(next);
    showToast(`${parts.filter(Boolean).join(". ")}.`, 4500);
  };

  // ---- every edit, once (see Api) ----
  const make = (): Api => {
    const p = () => now.current;
    const rowAt = (r: RowRef) => { const w = weekOf(r.weekId)?.week; return w && ops.listOf(w, r.loc).find((e) => e.id === r.exId); };
    const edit = (next: Program, key?: string) => commit(next, key);
    const start = (weekId: string, loc: Loc, row: ExRow, before?: string | null) => {
      edit(ops.addRow(p(), weekId, loc, row, before));
      setTarget({ weekId, loc });
      setEditing({ weekId, loc, exId: row.id });
    };
    /** Another order: a load that hangs on an exercise that now comes later has nothing to hang on. */
    const ordered = (r: RowRef, next: Program) => {
      const loose = ops.lostLink(p(), next, r);
      edit(next);
      if (loose) showToast(`${exName(loose.name)} was a % lighter than an exercise that now comes after it. Choose a new one, or undo.`, 5000);
    };
    const isCurrent = (weekId: string) => weekForToday(p(), today()) === weekId;
    return {
      open: (r) => { setEditing(r); if (r) setTarget({ weekId: r.weekId, loc: r.loc }); },
      patch: (r, patch) => edit(ops.patchRow(p(), r, patch), `${r.exId}:${Object.keys(patch).join()}`),
      named: (r) => {
        const typed = rowAt(r);
        if (!typed) return;
        // One name per exercise, however it was typed (part of the same undo step).
        const name = resolveName(typed.name, loadExercises().map((x) => x.name));
        if (name !== typed.name) edit(ops.patchRow(p(), r, { name }), `${r.exId}:name`);
        const row = rowAt(r), w = weekOf(r.weekId)?.week;
        if (!row || !w) return;
        fileExercises([row]);
        const smart = "pain" in r.loc || r.loc.alt ? null : ops.smartScheme(ops.listOf(w, r.loc), r.exId);
        if (smart) edit(ops.patchRow(p(), r, smart), `${r.exId}:name`);
      },
      settled: (r, before, field) => {
        const row = rowAt(r);
        if (!row) return;
        const after = field === "suggest" ? row : followChart(before, row, oneRm);
        if (after !== row) edit(ops.patchRow(p(), r, { suggest: after.suggest }), `${r.exId}:${field}`);
        if (rampRef.current && field !== "reps" && !("pain" in r.loc) && !r.loc.alt) edit(ops.autoRamp(p(), r.weekId, r.loc.dayId, r.exId, field), `${r.exId}:${field}`);
      },
      // A suggested load goes straight to the athlete, as long as the rest of the week is
      // what they already have. With other unsent edits it waits for the publish.
      suggest: (r, value) => {
        const before = weekOf(r.weekId);
        const direct = live && !!before && weekSyncStatus(athleteId, before.week) === "synced";
        edit(ops.patchRow(p(), r, { suggest: value || undefined }));
        const after = weekOf(r.weekId);
        if (direct && after?.week.startDate) toApp(after.meso, after.week, after.week.startDate, true);
      },
      rpeMode: (at, name, mode) => setDialog({ is: "rpe", at, name, mode }),
      across: (at) => setDialog({ is: "across", at }),
      // On a phone a known exercise is a tap; typing one yourself is still there, in the same window.
      add: (weekId, loc) => { if (!phone) return start(weekId, loc, blankRow()); setEditing(null); setTarget({ weekId, loc }); setAdding(true); },
      remove: (r) => { edit(ops.removeRow(p(), r)); setEditing(null); },
      dup: (r) => { const id = uid("ex"); edit(ops.dupRow(p(), r, id)); setEditing({ ...r, exId: id }); },
      nudge: (r, dir) => ordered(r, ops.nudgeRow(p(), r, dir)),
      hover: (d) => {
        const c = dropRef.current;
        if (c === d || (c && d && c.weekId === d.weekId && c.before === d.before && ops.sameLoc(c.loc, d.loc))) return;
        dropRef.current = d;
        setDrop(d);
      },
      drop: (to, data) => {
        // The line that was showing is where it lands.
        const d = dropRef.current, at = d && d.weekId === to.weekId && ops.sameLoc(d.loc, to.loc) ? d : to;
        dropRef.current = null;
        setDrop(null);
        if (!data) return;
        const x = JSON.parse(data) as { row?: RowRef; db?: string };
        const ex = x.db && loadExercises().find((e) => e.id === x.db);
        if (x.row) ordered(x.row, ops.dropRow(p(), x.row, at));
        else if (ex) edit(ops.addRow(p(), at.weekId, at.loc, dbToRow(ex), at.before));
      },
      copyOn: (r) => {
        const all = p().mesocycles.flatMap((m) => m.weeks), i = all.findIndex((w) => w.id === r.weekId), next = all[i + 1];
        const wd = "pain" in r.loc ? undefined : all[i]?.days.find((d) => d.id === (r.loc as { dayId: string }).dayId)?.weekday;
        const day = next?.days.find((d) => d.weekday === wd);
        if (!day) { alert("There is no week after this one yet."); return; }
        edit(ops.dropRow(p(), r, { weekId: next.id, loc: { dayId: day.id }, before: null }));
        showToast(`Copied to ${lower(next.name)}.`);
      },
      training: (weekId, dayId) => { const row = blankRow(); edit(ops.makeTraining(p(), weekId, dayId, today(), row)); setTarget({ weekId, loc: { dayId } }); setEditing({ weekId, loc: { dayId }, exId: row.id }); },
      clearDay: (weekId, dayId) => { edit(ops.clearDay(p(), weekId, dayId)); setEditing(null); showToast("Day cleared. Undo brings it back."); },
      moveDay: (weekId, dayId, wd) => edit(ops.moveDay(p(), weekId, dayId, wd)),
      copyDay: (weekId, dayId) => { const next = ops.duplicateDay(p(), weekId, dayId); if (next) edit(next); else alert("No empty day to copy into. Clear a day first."); },
      dayNote: (weekId, dayId, note) => edit(ops.mapDay(p(), weekId, dayId, (d) => ({ ...d, note })), `${dayId}:note`),
      optionB: (weekId, dayId, on) => {
        if (!on) { edit(ops.mapDay(p(), weekId, dayId, (d) => ({ ...d, alt: undefined }))); setEditing(null); return; }
        start(weekId, { dayId, alt: true }, blankRow());
      },
      addCardio: (weekId, dayId) => edit(ops.addCardio(p(), weekId, dayId)),
      patchCardio: (weekId, dayId, id, patch) => edit(ops.patchCardio(p(), weekId, dayId, id, patch), `${id}:${Object.keys(patch).join()}`),
      removeCardio: (weekId, dayId, id) => edit(ops.removeCardio(p(), weekId, dayId, id)),
      pain: (weekId, on) => {
        if (!on) { edit(ops.mapWeek(p(), weekId, (w) => ({ ...w, pain: undefined, painNote: undefined }))); setEditing(null); return; }
        showWeek(weekId);
        start(weekId, { pain: true }, blankRow());
      },
      painNote: (weekId, painNote) => edit(ops.mapWeek(p(), weekId, (w) => ({ ...w, painNote })), `${weekId}:pain`),
      toggleWeek: (id) => setOpenWeeks((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }),
      renameWeek: (id, name) => {
        const clean = name.trim();
        if (!clean || clean === weekOf(id)?.week.name) return;
        edit(ops.mapWeek(p(), id, (w) => ({ ...w, name: clean })));
        if (live && isCurrent(id)) setProgramLabels(athleteId, { weekName: clean });
      },
      weekDates: (weekId) => setDialog({ is: "dates", weekId }),
      addWeeks: (weekId) => setDialog({ is: "addWeeks", weekId }),
      copyFrom: (weekId) => setDialog({ is: "copyFrom", weekId }),
      hideWeek: (id) => {
        const m = weekOf(id)?.meso;
        if (m && m.weeks.filter((w) => !w.hidden).length < 2) { alert("This is the only visible week in the block. Hide the block instead, or add another week first."); return; }
        edit(ops.mapWeek(p(), id, (w) => ({ ...w, hidden: true })));
      },
      clearLogs: (id) => {
        const w = weekOf(id)?.week;
        if (!w?.startDate) return;
        if (!confirm(`Clear all logged data for ${w.name} (${fmtRange(w.startDate)})?\n\nThis permanently wipes ${athleteName}'s logged numbers for this week on both apps, so it can be logged again from scratch. The program itself stays. This can't be undone.`)) return;
        clearWeekLogs(athleteId, w.startDate);
      },
      removeWeek: (id) => {
        const at = weekOf(id);
        if (!at) return;
        const last = at.meso.weeks.length === 1;
        if (last && p().mesocycles.length === 1) { alert("This is the only week of the only block. A program needs at least one week, so add another first."); return; }
        if (!confirm(last ? `Delete ${at.week.name}? It's the only week in ${at.meso.name}, so the whole block goes.` : `Delete ${at.week.name} from ${at.meso.name}?`)) return;
        if (!confirm(`Second check: this deletes ${last ? at.meso.name : at.week.name} and its sessions. Delete it?`)) return;
        edit(ops.removeWeek(p(), id));
        setEditing(null);
        if (last) setPickedId(null);
      },
      step: (id, step) => stepWeek(id, step),
      progress: (weekId, tab) => setDialog({ is: "progress", weekId, tab }),
      autoRamp: () => setRamp((v) => !v),
      publish: (id) => {
        const at = weekOf(id);
        if (!at) return;
        const dates = live && at.week.startDate ? loggedDatesForWeek(athleteId, at.week.startDate) : [];
        if (dates.length) { setDialog({ is: "publish", weekId: id, dates }); return; }
        if (confirm(`Publish ${at.meso.name}, ${at.week.name} to ${athleteName}?\n\nOnly they can see it. It replaces this week in their app.`)) send([id], false);
      },
    };
  };
  const latest = useRef<Api>(null!);
  latest.current = make();
  // One object for the page's life that always calls the newest handlers.
  const api = useMemo(() => new Proxy({} as Api, { get: (_, k) => (...a: unknown[]) => (latest.current[k as keyof Api] as (...x: unknown[]) => void)(...a) }), []);

  // ← → step through the weeks, and ⌘Z / Ctrl+Z undoes; while typing both belong to the field.
  useEffect(() => {
    const arrows = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".cc-modal-scrim, .cc-menu") || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      e.preventDefault();
      hop.current(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", arrows);
    return () => window.removeEventListener("keydown", arrows);
  }, []);
  useEffect(() => {
    if (readOnly) return;
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      e.preventDefault();
      undoRef.current();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [readOnly]);
  const undoRef = useRef(undo);
  undoRef.current = undo;

  // ---- the block ----
  const pickBlock = (id: string) => {
    const m = now.current.mesocycles.find((x) => x.id === id);
    if (!m) return;
    setPickedId(id);
    setWeekId(null);
    setEditing(null);
    if (!m.weeks.some((w) => w.id === currentId)) setOpenWeeks((s) => new Set(s).add(m.weeks[m.weeks.length - 1].id));
  };
  const renameBlock = (name: string) => {
    setRenaming(false);
    const clean = name.trim();
    if (!clean || clean === meso.name) return;
    commit(ops.mapMeso(now.current, meso.id, (m) => ({ ...m, name: clean })));
    if (live && meso.weeks.some((w) => w.id === currentId)) setProgramLabels(athleteId, { blockName: clean });
  };
  const hideBlock = () => {
    if (!meso.hidden && program.mesocycles.filter((m) => !m.hidden).length < 2) { alert("This is the only visible block, so it can't be hidden."); return; }
    commit(ops.mapMeso(now.current, meso.id, (m) => ({ ...m, hidden: !m.hidden })));
    if (!meso.hidden) {
      const rest = now.current.mesocycles.filter((m) => !m.hidden);
      const land = landingWeek(now.current, today()).meso;
      setPickedId((land.hidden ? rest[rest.length - 1] : land).id);
    }
  };
  const removeBlock = () => {
    if (program.mesocycles.length === 1) { alert("A program needs at least one block."); return; }
    if (!confirm(`Delete the whole ${meso.name} block and its ${meso.weeks.length} week(s)?`)) return;
    if (!confirm(`Second check: this deletes ${meso.name}. Delete it?`)) return;
    commit(ops.removeBlock(now.current, meso.id));
    setPickedId(null);
    setEditing(null);
  };
  const newBlock = () => {
    const { program: next, id } = ops.addBlock(now.current, meso.weeks[meso.weeks.length - 1]);
    commit(next);
    pickBlock(id);
    showToast("New block added, with the last week's layout as week 1.");
  };
  const unassign = () => {
    if (!confirm(`Take ${athleteName}'s program out of their app?\n\nEvery published week is wiped: their app shows rest days until you publish again. Logged history, PRs and bodyweight are kept, and the program stays here. This can't be undone.`)) return;
    clearAthleteProgram(athleteId);
    showToast(`${athleteName} has no program in the app now.`);
  };
  const addWeeks = (weekId: string, c: AddWeeksChoice) => {
    const m = weekOf(weekId)?.meso;
    if (!m) return;
    const { program: next, ids } = c.kind === "deload" ? ops.addDeload(now.current, m.id, weekId) : ops.copyForward(now.current, m.id, weekId, c.n, c.opts);
    commit(next);
    setDialog(null);
    if (c.kind === "linear") setRamp(true);
    lookAt(c.kind === "linear" ? ids[ids.length - 1] : ids[0]);
  };

  const hiddenWeeks = readOnly ? [] : meso.weeks.filter((w) => w.hidden);
  // Published weeks with edits the athlete doesn't have yet.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unsent = useMemo(() => (readOnly || !live ? [] : meso.weeks.filter((w) => !w.hidden && weekSyncStatus(athleteId, w) === "stale")), [readOnly, live, meso, athleteId, rev]);

  // Where a click in the database lands: the day last worked on, else this week's last session.
  const addTo = (() => {
    const at = target && ops.findWeek(program, target.weekId);
    if (at && at.meso.id === meso.id && (layout !== "one" || at.week.id === shown.id) && ("pain" in target.loc || at.week.days.some((d) => d.id === (target.loc as { dayId: string }).dayId))) return target;
    const w = layout === "one" ? shown : meso.weeks.find((x) => x.id === currentId) ?? weeks[weeks.length - 1];
    const d = w?.days.filter((x) => !x.rest && x.exercises.length).pop();
    return w && d ? { weekId: w.id, loc: { dayId: d.id } as Loc } : null;
  })();

  const ctx = useMemo<ProgramCtx>(() => ({ api: readOnly ? null : api, athleteId, athleteName, live, bests, oneRm, diffs, maxes, suggest, ramp, phone }), [readOnly, api, athleteId, athleteName, live, bests, oneRm, diffs, maxes, suggest, ramp, phone]);
  const flip = (set: (f: (v: boolean) => boolean) => void) => () => set((v) => !v);
  const hasNotes = noteHasContent(viewDashboard(athleteId).blockNotes?.[meso.id]);
  const opt = (m: Mesocycle) => <option key={m.id} value={m.id}>{soft(m.name)}, {m.weeks.length} wk</option>;
  const dlgWeek = dialog && "weekId" in dialog ? ops.findWeek(program, dialog.weekId)?.week : undefined;

  return (
    <ProgramContext.Provider value={ctx}>
      <div className={`cc-page cc-prog${tight ? " cc-tight" : ""}`}>
        <div className="cc-head-row">
          <h1 className="cc-prog-h1"><Avatar src={avatar} name={athleteName} size={40} />{athleteName}</h1>
          {!readOnly && (
            <div className="cc-prog-act">
              <button className="cc-mini cc-mini-solid" onClick={publishBlock}>Publish block</button>
            </div>
          )}
        </div>

        {phone && tools && (pages || !readOnly) && (
          <div className="cc-tools-row">
            {pages?.map((x) => <button key={x.label} className="cc-xbtn" onClick={x.open}>{x.label}</button>)}
            {!readOnly && <button className="cc-xbtn" onClick={() => setAdding(true)}>Exercises</button>}
          </div>
        )}
        <div className="cc-prog-bar">
          {renaming ? (
            <input autoFocus className="cc-rename-input" aria-label="Block name" defaultValue={meso.name} onFocus={(e) => e.target.select()} onBlur={(e) => renameBlock(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = meso.name; e.currentTarget.blur(); } }} />
          ) : (
            <select className="cc-day-select cc-prog-block" aria-label="Block" value={meso.id} onChange={(e) => pickBlock(e.target.value)}>
              {program.mesocycles.filter((m) => !m.hidden && !past.includes(m)).map(opt)}
              {past.length > 0 && <optgroup label="Past blocks">{[...past].reverse().map(opt)}</optgroup>}
              {hiddenBlocks.length > 0 && <optgroup label="Hidden blocks">{hiddenBlocks.map(opt)}</optgroup>}
            </select>
          )}
          {!readOnly && (
            <Menu className="cc-chip" title="Block options" button={<>Block<Icon name="down" className="sm" /></>}>
              {(close) => {
                const go = (fn: () => void) => () => { close(); fn(); };
                return <>
                  {phone && <><MenuItem icon="share" hint="Every dated week at once" onClick={go(publishBlock)}>Publish the block</MenuItem><MenuLine /></>}
                  <MenuItem icon="note" hint={hasNotes ? "Written, the athlete can read them" : "Your Loom summary, for the athlete"} onClick={go(() => setDialog({ is: "notes" }))}>Block notes</MenuItem>
                  <MenuItem icon="edit" onClick={go(() => setRenaming(true))}>Rename</MenuItem>
                  <MenuItem icon="hide" onClick={go(hideBlock)}>{meso.hidden ? "Show this block again" : "Hide this block"}</MenuItem>
                  <MenuLine />
                  <MenuItem icon="plus" hint="Starts from the last week's layout" onClick={go(newBlock)}>New block</MenuItem>
                  <MenuItem icon="share" onClick={go(() => { shareProgram(meso, coachName); showToast(`${soft(meso.name)} is in the shared blocks now.`); })}>Share with the other coaches</MenuItem>
                  <MenuItem icon="down" onClick={go(() => setDialog({ is: "library" }))}>Import a shared block</MenuItem>
                  <MenuLine />
                  {live && <MenuItem icon="out" danger onClick={go(unassign)}>Take the program out of the app</MenuItem>}
                  <MenuItem icon="bin" danger onClick={go(removeBlock)}>Delete this block</MenuItem>
                </>;
              }}
            </Menu>
          )}
          {readOnly
            ? <button className="cc-chip" aria-current={colorCode} onClick={() => { keep(COLORCODE_KEY, colorCode ? "0" : "1"); setColorCode(!colorCode); }}>Colour code</button>
            : (
              <Menu className="cc-chip" title="View options" button={<>View<Icon name="down" className="sm" /></>}>
                {(close) => <>
                  {([["one", "One week at a time"], ["rows", "All weeks under each other"], ["cols", "All weeks next to each other"]] as const).filter(([v]) => !phone || v !== "cols").map(([v, text]) => <MenuItem key={v} checked={layout === v} onClick={() => { close(); keep(LAYOUT_KEY, v); setLayout(v); }}>{text}</MenuItem>)}
                  <MenuLine />
                  <MenuItem checked={colorCode} onClick={() => { keep(COLORCODE_KEY, colorCode ? "0" : "1"); setColorCode(!colorCode); }}>Colour per lift</MenuItem>
                  <MenuItem checked={diffs} onClick={flip(setDiffs)}>Changes since last week</MenuItem>
                  {live && <MenuItem checked={maxes} onClick={flip(setMaxes)}>Best lifts per exercise</MenuItem>}
                  {live && <MenuItem checked={suggest} hint="A field on every exercise, sent to the app as you fill it in" onClick={flip(setSuggest)}>Suggest loads</MenuItem>}
                </>}
              </Menu>
            )}
        </div>
        <div className="cc-wkbar">
          <button className="cc-more" aria-label="Previous week" title="Previous week (←)" disabled={at <= 0} onClick={() => hop.current(-1)}><Icon name="down" className="sm cc-left" /></button>
          <div className="cc-wkbar-list" ref={bar}>
            {weeks.map((w) => {
              const state = readOnly || !live ? null : weekSyncStatus(athleteId, w);
              return (
                <button key={w.id} aria-current={w.id === shown.id && layout === "one"} className={w.id === currentId ? "cc-now" : undefined} title={state === "stale" ? "Changes the athlete doesn't see yet" : state === "unsent" ? "Not published yet" : undefined} onClick={() => goTo(w.id)} onDragEnter={readOnly ? undefined : () => { if (w.id !== shown.id) goTo(w.id); }}>
                  <b>{soft(w.name)}{state && state !== "synced" && <i data-s={state} />}</b><small>{w.id === currentId ? "This week" : w.startDate ? fmtRange(w.startDate) : "No dates"}</small>
                </button>
              );
            })}
          </div>
          <button className="cc-more" aria-label="Next week" title="Next week (→)" disabled={at < 0 || at >= line.length - 1} onClick={() => hop.current(1)}><Icon name="down" className="sm cc-right" /></button>
          {phone && <button className="cc-xbtn cc-tools" aria-label="Options" aria-expanded={tools} onClick={() => setTools(!tools)}><Icon name={tools ? "x" : "more"} /></button>}
          {currentId && (layout !== "one" || shown.id !== currentId) && <button className="cc-xbtn cc-wkbar-back" onClick={goToday}>Back to this week</button>}
          {!readOnly && (
            <div className="cc-wkbar-tools">
              <button className="cc-xbtn" aria-label="Undo" disabled={!undoable} onClick={undo} title="Undo the last change (⌘Z)"><Icon name="undo" className="sm" /><span>Undo</span></button>
              <button className="cc-xbtn cc-dbbtn" aria-label="Exercises" aria-pressed={phone ? undefined : panel} title="The exercise database, to drag from" onClick={() => { if (phone) { setAdding(true); return; } keep(PANEL_KEY, panel ? "0" : "1"); setPanel(!panel); }}><Icon name="book" className="sm" /><span>Exercises</span></button>
            </div>
          )}
        </div>
        {live && <ExternalsStrip athleteId={athleteId} weekStart={(layout === "one" ? shown : weeks.find((w) => w.id === currentId))?.startDate} current={layout !== "one" || shown.id === currentId} readOnly={readOnly} />}
        {colorCode && <div className="cc-mg-legend">{MG_LEGEND.map(([g, label]) => <span key={g} className="cc-mg-key" data-mg={g}><i />{label}</span>)}</div>}
        {ramp && <p className="cc-prog-tip">Auto-ramp is on: change an RPE or load in a later week, and the weeks since week 1 fill in evenly. <button onClick={flip(setRamp)}>Turn off</button></p>}

        <div className={panel && !phone ? "cc-prog-grid" : undefined}>
          <div className="cc-prog-main">
            <div key={layout === "one" ? shown.id : layout} className={`${layout === "cols" ? "cc-wk-cols" : "cc-wk-stack"}${colorCode ? " cc-colorcode" : ""}`}>
              {(layout === "one" ? [shown] : weeks).map((w) => {
                const i = meso.weeks.indexOf(w);
                return (
                  <WeekBlock
                    key={w.id} week={w} prevWeek={i > 0 ? meso.weeks[i - 1] : null} current={w.id === currentId} layout={layout} rev={rev}
                    open={layout !== "rows" || openWeeks.has(w.id)} editing={editing?.weekId === w.id ? editing : null} drop={drop?.weekId === w.id ? drop : null}
                  />
                );
              })}
              {!readOnly && (
                <div className="cc-wk-more">
                  <button className="cc-xbtn" onClick={() => addWeeks(meso.weeks[meso.weeks.length - 1].id, { kind: "same", n: 1, opts: {} })}><Icon name="plus" className="sm" />Week</button>
                  <button className="cc-xbtn" onClick={() => setDialog({ is: "addWeeks", weekId: meso.weeks[meso.weeks.length - 1].id })}>Several weeks</button>
                  {hiddenWeeks.map((w) => <button key={w.id} className="cc-xbtn cc-quiet" onClick={() => commit(ops.mapWeek(now.current, w.id, (x) => ({ ...x, hidden: undefined })))}>Show {lower(w.name)} again</button>)}
                </div>
              )}
            </div>
          </div>
          {panel && !phone && <ExercisePanel exercises={exercises} setExercises={setExercises} addTo={addTo} program={program} onAdd={(row) => addTo && commit(ops.addRow(now.current, addTo.weekId, addTo.loc, row))} onClose={() => { keep(PANEL_KEY, "0"); setPanel(false); }} />}
        </div>

        {phone && adding && !readOnly && (
          <Sheet tall title="Add exercises" onClose={() => setAdding(false)}>
            <ExercisePanel
              phone exercises={exercises} setExercises={setExercises} addTo={addTo} program={program} onClose={() => setAdding(false)}
              onAdd={(row) => { if (!addTo) return; commit(ops.addRow(now.current, addTo.weekId, addTo.loc, row)); showToast(`${exName(row.name)} added.`, 1600); }}
              onBlank={() => { if (!addTo) return; const row = blankRow(); setAdding(false); commit(ops.addRow(now.current, addTo.weekId, addTo.loc, row)); setEditing({ ...addTo, exId: row.id }); }}
            />
          </Sheet>
        )}

        {tight && !readOnly && live && !editing && !unsent.length && weekSyncStatus(athleteId, shown) === "unsent" && shown.days.some((d) => d.exercises.length) && (
          <div className="cc-unsent" role="status"><span>{soft(shown.name)} isn't in the app yet</span><button className="cc-mini" onClick={() => api.publish(shown.id)}>Publish</button></div>
        )}
        {unsent.length > 0 && !editing && (
          <div className="cc-unsent" role="status">
            <span>{phone && unsent.length > 1 ? `${unsent.length} weeks have` : `${andList(unsent.map((w, i) => (i ? lower(w.name) : soft(w.name))))} ${unsent.length === 1 ? "has" : "have"}`} changes {athleteName} doesn't see yet</span>
            <button className="cc-mini" onClick={() => send(unsent.map((w) => w.id), true)}>{phone ? "Publish" : "Publish changes"}</button>
          </div>
        )}

        {!readOnly && <>
          <datalist id="ex-db">{exercises.map((x) => <option key={x.id} value={exName(x.name)} />)}</datalist>
        </>}
      </div>

      {dialog?.is === "dates" && dlgWeek && <WeekDatesModal week={dlgWeek} onPick={(startDate) => commit(ops.mapWeek(now.current, dlgWeek.id, (w) => ({ ...w, startDate })), `${dlgWeek.id}:date`)} onClose={() => setDialog(null)} />}
      {dialog?.is === "addWeeks" && dlgWeek && <AddWeeksModal weekName={lower(dlgWeek.name)} onAdd={(c) => addWeeks(dlgWeek.id, c)} onClose={() => setDialog(null)} />}
      {dialog?.is === "copyFrom" && dlgWeek && <CopyWeekModal currentAthleteId={athleteId} weekName={lower(dlgWeek.name)} onCopy={(days) => { commit(ops.fillWeek(now.current, dlgWeek.id, days)); setDialog(null); showWeek(dlgWeek.id); }} onClose={() => setDialog(null)} />}
      {dialog?.is === "publish" && dlgWeek && <PublishModal athleteName={athleteName} dates={dialog.dates} onPick={(v) => { setDialog(null); send([dlgWeek.id], v === "upcoming"); }} onClose={() => setDialog(null)} />}
      {dialog?.is === "progress" && dlgWeek && (
        <ProgressModal
          program={program} meso={meso} week={dlgWeek} tab={dialog.tab} oneRm={oneRm} locked={locked} athleteName={athleteName}
          onApply={(next, n) => { commit(next); setDialog(null); showToast(`${n} exercise${n === 1 ? "" : "s"} changed. Undo brings them back.`); }} onClose={() => setDialog(null)}
        />
      )}
      {dialog?.is === "library" && <LibraryModal onImport={(m) => { const c = cloneShared(m); commit({ ...now.current, mesocycles: [...now.current.mesocycles, c] }); setDialog(null); pickBlock(c.id); }} onClose={() => setDialog(null)} />}
      {dialog?.is === "notes" && <BlockNotesEditor athleteId={athleteId} athleteName={athleteName} meso={meso} onClose={() => { setDialog(null); setRev((n) => n + 1); }} />}
      {dialog?.is === "rpe" && (
        <RpeScopeModal
          name={dialog.name} mode={dialog.mode} onClose={() => setDialog(null)}
          onPick={(scope) => {
            const { at, name, mode } = dialog;
            setDialog(null);
            if (scope === "session") commit(ops.patchRow(now.current, at, { rpeMode: mode }));
            else if (scope === "block") commit(ops.rpeModeInBlock(now.current, meso.id, name, mode));
            else { setExerciseRpe(name, mode); setExercises(loadExercises()); commit(ops.patchRow(now.current, at, { rpeMode: "auto" })); }
          }}
        />
      )}
      {dialog?.is === "across" && (() => {
        const { at } = dialog;
        const w = ops.findWeek(program, at.weekId)?.week;
        const ex = w && ops.listOf(w, at.loc).find((e) => e.id === at.exId);
        if (!ex || "pain" in at.loc) return null;
        const { dayId } = at.loc;
        return (
          <BlockModal
            ex={ex} weekNames={meso.weeks.map((x) => soft(x.name))} curWeekIndex={meso.weeks.findIndex((x) => x.id === at.weekId)}
            onRamp={(from, to) => { commit(ops.rampRow(now.current, at.weekId, dayId, at.exId, from, to)); setDialog(null); }}
            onPushLater={() => { commit(ops.pushRowLater(now.current, at.weekId, dayId, at.exId)); setDialog(null); }}
            onClose={() => setDialog(null)}
          />
        );
      })()}
    </ProgramContext.Provider>
  );
}

/* ------------------------------------------------- the exercise database --- */
function ExercisePanel({ exercises, setExercises, addTo, program, onAdd, onClose, phone, onBlank }: { phone?: boolean; onBlank?: () => void; exercises: DbExercise[]; setExercises: (l: DbExercise[]) => void; addTo: { weekId: string; loc: Loc } | null; program: Program; onAdd: (row: ExRow) => void; onClose: () => void }) {
  const [group, setGroup] = useState<ExGroup | "all">("all");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [video, setVideo] = useState("");
  const list = exercises.filter((x) => (group === "all" || x.group === group) && nameMatches(x.name, q));
  const where = (() => {
    const w = addTo && ops.findWeek(program, addTo.weekId)?.week;
    if (!addTo || !w) return null;
    if ("pain" in addTo.loc) return `the pain alternative of ${lower(w.name)}`;
    const d = w.days.find((x) => x.id === (addTo.loc as { dayId: string }).dayId);
    return d ? `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.weekday]}${addTo.loc.alt ? " (Option B)" : ""}, ${lower(w.name)}` : null;
  })();
  const save = () => {
    if (!name.trim()) return;
    const as = resolveName(name, loadExercises().map((x) => x.name));
    addExercise({ id: uid("db"), name: as, group: group === "all" ? "accessory" : group, video: video.trim() || undefined });
    setExercises(loadExercises());
    setName(""); setVideo(""); setAdding(false); setGroup("all"); setQ(exName(as)); // the new one, or the one that was already there
  };
  return (
    <aside className="cc-panel cc-exp">
      <div className="cc-exp-head"><b>Exercises</b><button className="cc-more" aria-label="Close the exercises" title="Close" onClick={onClose}><Icon name="x" className="sm" /></button></div>
      <p>{phone ? where ? <>Tap one to add it to <b>{where}</b>.</> : "Tap Exercise under a day first, so it knows where to add." : where ? <>Drag one into a day, or click to add it to <b>{where}</b>.</> : "Drag one into a day."}</p>
      <input className="cc-db-search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="cc-db-filters">
        {(["all", "squat", "bench", "deadlift", "pull", "accessory"] as const).map((g) => <button key={g} aria-current={group === g} onClick={() => setGroup(g)}>{g}</button>)}
      </div>
      <div className="cc-exp-list">
        {list.map((ex) => (
          <button key={ex.id} type="button" draggable={!phone} disabled={phone && !where} onDragStart={(e) => e.dataTransfer.setData(DRAG, JSON.stringify({ db: ex.id }))} onClick={() => onAdd(dbToRow(ex))}>{exName(ex.name)}<small>{ex.group}</small></button>
        ))}
        {!list.length && <p>Nothing found.</p>}
      </div>
      {adding ? (
        <div className="cc-exp-new">
          <input autoFocus className="cc-db-search" placeholder="Exercise name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
          <input className="cc-db-search" placeholder="Video link (optional)" value={video} onChange={(e) => setVideo(e.target.value)} />
          <button className="cc-mini cc-mini-solid" onClick={save}>Save {group === "all" ? "" : `under ${group}`}</button>
        </div>
      ) : <div className="cc-exp-foot">
        <button className="cc-fullbtn" onClick={() => { setAdding(true); setName(q); }}>New exercise</button>
        {onBlank && where && <button className="cc-fullbtn" onClick={onBlank}>Type it in the day</button>}
      </div>}
    </aside>
  );
}
