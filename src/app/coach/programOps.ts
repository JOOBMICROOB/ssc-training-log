import { nameKey, sameExercise } from "../../lib/program/exerciseNames";
import {
  uid, blankRow, progressWeek, deloadWeek, nextWeekStart, weekOrder, mondayOf, smartDefaults, looseLift,
  type Program, type Mesocycle, type Week, type Day, type ExRow, type IntensityType, type ProgressOpts, type RpeMode, type CardioItem,
} from "./coachProgram";

/**
 * Every edit a coach can make to a program, as plain functions: program in, new
 * program out. The page only decides what to show; what an edit does lives here, so
 * it can be tested. Weeks that aren't touched keep their identity (cheap re-renders).
 */

/** Which list of exercises: a day's session, that day's Option B, or the week's pain alternative. */
export type Loc = { dayId: string; alt?: boolean } | { pain: true };
export type RowRef = { weekId: string; loc: Loc; exId: string };
export const sameLoc = (a: Loc, b: Loc) => ("pain" in a ? "pain" in b : !("pain" in b) && a.dayId === b.dayId && !!a.alt === !!b.alt);

export const findWeek = (p: Program, weekId: string): { meso: Mesocycle; week: Week } | null => {
  for (const meso of p.mesocycles) { const week = meso.weeks.find((w) => w.id === weekId); if (week) return { meso, week }; }
  return null;
};
export const mapMeso = (p: Program, mesoId: string, fn: (m: Mesocycle) => Mesocycle): Program =>
  ({ ...p, mesocycles: p.mesocycles.map((m) => (m.id === mesoId ? fn(m) : m)) });
export const mapWeek = (p: Program, weekId: string, fn: (w: Week) => Week): Program =>
  ({ ...p, mesocycles: p.mesocycles.map((m) => (m.weeks.some((w) => w.id === weekId) ? { ...m, weeks: m.weeks.map((w) => (w.id === weekId ? fn(w) : w)) } : m)) });
export const mapDay = (p: Program, weekId: string, dayId: string, fn: (d: Day) => Day): Program =>
  mapWeek(p, weekId, (w) => ({ ...w, days: w.days.map((d) => (d.id === dayId ? fn(d) : d)) }));

export const listOf = (w: Week, loc: Loc): ExRow[] => {
  if ("pain" in loc) return w.pain ?? [];
  const d = w.days.find((x) => x.id === loc.dayId);
  return (loc.alt ? d?.alt : d?.exercises) ?? [];
};

/** A linked load points at its source by position: follow the source when rows move, let go when it's gone. */
function relink(before: ExRow[], after: ExRow[]): ExRow[] {
  return after.map((e, i) => {
    if (e.linkEi == null) return e;
    const src = before[e.linkEi]?.id;
    const at = src ? after.findIndex((x) => x.id === src) : -1;
    const linkEi = at >= 0 && at < i ? at : undefined;
    return linkEi === e.linkEi ? e : { ...e, linkEi };
  });
}
const mapList = (p: Program, weekId: string, loc: Loc, fn: (rows: ExRow[]) => ExRow[]): Program => {
  const run = (rows: ExRow[]) => relink(rows, fn(rows));
  if ("pain" in loc) return mapWeek(p, weekId, (w) => ({ ...w, pain: run(w.pain ?? []) }));
  return mapDay(p, weekId, loc.dayId, (d) => (loc.alt ? { ...d, alt: run(d.alt ?? []) } : { ...d, rest: false, exercises: run(d.exercises) }));
};
const insertAt = (rows: ExRow[], row: ExRow, beforeExId?: string | null): ExRow[] => {
  const out = rows.filter((e) => e.id !== row.id);
  const i = beforeExId ? out.findIndex((e) => e.id === beforeExId) : -1;
  if (i >= 0) out.splice(i, 0, row); else out.push(row);
  return out;
};

// ---- exercises ----
export const patchRow = (p: Program, r: RowRef, patch: Partial<ExRow>): Program => {
  const run = (rows: ExRow[]) => rows.map((e) => (e.id === r.exId ? { ...e, ...patch } : e));
  const { loc } = r;
  if ("pain" in loc) return mapWeek(p, r.weekId, (w) => ({ ...w, pain: run(w.pain ?? []) }));
  return mapDay(p, r.weekId, loc.dayId, (d) => (loc.alt ? { ...d, alt: run(d.alt ?? []) } : { ...d, exercises: run(d.exercises) }));
};
export const addRow = (p: Program, weekId: string, loc: Loc, row: ExRow, beforeExId?: string | null) => mapList(p, weekId, loc, (rows) => insertAt(rows, row, beforeExId));
export const removeRow = (p: Program, r: RowRef) => mapList(p, r.weekId, r.loc, (rows) => rows.filter((e) => e.id !== r.exId));
export const dupRow = (p: Program, r: RowRef, id = uid("ex")) =>
  mapList(p, r.weekId, r.loc, (rows) => rows.flatMap((e) => (e.id === r.exId ? [e, { ...e, id }] : [e])));
export const nudgeRow = (p: Program, r: RowRef, dir: -1 | 1) =>
  mapList(p, r.weekId, r.loc, (rows) => {
    const i = rows.findIndex((e) => e.id === r.exId), j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return rows;
    const out = [...rows];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  });
/** After another order: the exercise whose load hung on one that now comes later, if any. */
export const lostLink = (before: Program, after: Program, r: RowRef): ExRow | undefined => {
  const a = findWeek(before, r.weekId), b = findWeek(after, r.weekId);
  if (!a || !b) return undefined;
  const old = new Map(listOf(a.week, r.loc).map((e) => [e.id, e]));
  return listOf(b.week, r.loc).find((e) => e.linkEi == null && old.get(e.id)?.linkEi != null);
};
/** Drag & drop: inside one week an exercise moves; dropped in another week it's a copy. */
export function dropRow(p: Program, from: RowRef, to: { weekId: string; loc: Loc; before: string | null }): Program {
  const src = findWeek(p, from.weekId);
  const row = src && listOf(src.week, from.loc).find((e) => e.id === from.exId);
  if (!row) return p;
  if (from.weekId !== to.weekId) return addRow(p, to.weekId, to.loc, { ...row, id: uid("ex"), linkEi: undefined }, to.before);
  if (sameLoc(from.loc, to.loc)) return to.before === row.id ? p : addRow(p, to.weekId, to.loc, row, to.before);
  return addRow(removeRow(p, from), to.weekId, to.loc, { ...row, linkEi: undefined }, to.before);
}

/**
 * After typing a name: the scheme the coach almost always wants (comp lift → top /
 * working set on RPE, the rest accessory to failure). The intensity only changes while
 * it's still the untouched RPE default, so a load set on purpose is never lost.
 */
export function smartScheme(rows: ExRow[], exId: string): Partial<ExRow> | null {
  const i = rows.findIndex((e) => e.id === exId);
  const cur = rows[i];
  if (!cur || !cur.name.trim()) return null;
  const lift = looseLift(cur.name);
  const def = smartDefaults(cur.name, !!lift && rows.slice(0, i).some((e) => looseLift(e.name) === lift));
  const nudge = cur.intensity === "rpe" && def.intensity !== "rpe";
  return { scheme: def.scheme, ...(nudge ? { intensity: def.intensity, ...(def.intensity === "failure" ? { value: "" } : {}) } : {}) };
}

/** How the athlete is asked for an RPE, for every time this exercise appears in the block. */
export const rpeModeInBlock = (p: Program, mesoId: string, name: string, mode: RpeMode): Program => {
  const run = (rows: ExRow[]) => rows.map((e) => (sameExercise(e.name, name) ? { ...e, rpeMode: mode } : e));
  return mapMeso(p, mesoId, (m) => ({
    ...m,
    weeks: m.weeks.map((w) => ({
      ...w,
      ...(w.pain ? { pain: run(w.pain) } : {}),
      days: w.days.map((d) => ({ ...d, exercises: run(d.exercises), ...(d.alt ? { alt: run(d.alt) } : {}) })),
    })),
  }));
};

// ---- one exercise across the block ----
export const intensityStep = (t: IntensityType) => (t === "rpe" ? 0.5 : t === "fixed" || t === "load" ? 2.5 : 1);
export const rampable = (t: IntensityType) => t === "rpe" || t === "percent" || t === "fixed" || t === "load" || t === "seconds" || t === "backoff";
const num = (v: unknown) => parseFloat(String(v ?? "").replace(",", "."));
const keyOf = (e: ExRow) => nameKey(e.name);

/** The same slot in every week: same weekday, same name, same place among equal names. */
function slotOf(p: Program, weekId: string, dayId: string, exId: string) {
  const at = findWeek(p, weekId);
  const day = at?.week.days.find((d) => d.id === dayId);
  const ex = day?.exercises.find((e) => e.id === exId);
  if (!at || !day || !ex) return null;
  return { ...at, day, ex, key: keyOf(ex), pos: day.exercises.filter((e) => keyOf(e) === keyOf(ex)).indexOf(ex), weekIdx: at.meso.weeks.indexOf(at.week) };
}
type Slot = NonNullable<ReturnType<typeof slotOf>>;
const spread = (p: Program, s: Slot, field: "value" | "suggest", valueFor: (i: number) => string | null, maxIdx: number): Program =>
  mapMeso(p, s.meso.id, (m) => ({
    ...m,
    weeks: m.weeks.map((w, i) => {
      const v = i > maxIdx ? null : valueFor(i);
      if (v == null) return w;
      return {
        ...w,
        days: w.days.map((d) => {
          if (d.weekday !== s.day.weekday) return d;
          let seen = -1;
          return { ...d, exercises: d.exercises.map((e) => (keyOf(e) === s.key && ++seen === s.pos ? { ...e, [field]: v } : e)) };
        }),
      };
    }),
  }));
export function rampRow(p: Program, weekId: string, dayId: string, exId: string, from: number, to: number): Program {
  const s = slotOf(p, weekId, dayId, exId);
  if (!s) return p;
  const n = s.meso.weeks.length, step = intensityStep(s.ex.intensity);
  return spread(p, s, "value", (i) => String(Math.round((n <= 1 ? from : from + ((to - from) * i) / (n - 1)) / step) * step), n - 1);
}
/** Auto-ramp: the weeks between week 1 and the edited one fill in evenly (week 1 is the start). */
export function autoRamp(p: Program, weekId: string, dayId: string, exId: string, field: "value" | "suggest"): Program {
  const s = slotOf(p, weekId, dayId, exId);
  if (!s || s.weekIdx <= 0 || (field === "value" && !rampable(s.ex.intensity))) return p;
  const first = s.meso.weeks[0].days.find((d) => d.weekday === s.day.weekday)?.exercises.filter((e) => keyOf(e) === s.key)[s.pos];
  const from = num(first?.[field]), to = num(s.ex[field]);
  if (!isFinite(from) || !isFinite(to)) return p;
  const step = intensityStep(s.ex.intensity);
  return spread(p, s, field, (i) => (i === 0 ? null : String(Math.round((from + ((to - from) * i) / s.weekIdx) / step) * step)), s.weekIdx);
}
/** Put this exercise, as it is now, in the same spot of every later week. */
export function pushRowLater(p: Program, weekId: string, dayId: string, exId: string): Program {
  const s = slotOf(p, weekId, dayId, exId);
  if (!s) return p;
  const at = s.day.exercises.indexOf(s.ex);
  return mapMeso(p, s.meso.id, (m) => ({
    ...m,
    weeks: m.weeks.map((w, i) => (i <= s.weekIdx ? w : {
      ...w,
      days: w.days.map((d) => {
        if (d.weekday !== s.day.weekday) return d;
        const list = [...d.exercises];
        const copy = { ...s.ex, id: uid("ex") };
        if (at < list.length) list[at] = copy; else list.push(copy);
        return { ...d, rest: false, exercises: list };
      }),
    })),
  }));
}

// ---- days ----
/** Making a day a training day also dates an undated week (this week), or it lands nowhere. */
export const makeTraining = (p: Program, weekId: string, dayId: string, today: string, row = blankRow()) =>
  mapWeek(p, weekId, (w) => ({ ...w, startDate: w.startDate ?? mondayOf(today), days: w.days.map((d) => (d.id === dayId ? { ...d, rest: false, exercises: [...d.exercises, row] } : d)) }));
export const clearDay = (p: Program, weekId: string, dayId: string) => mapDay(p, weekId, dayId, (d) => ({ ...d, rest: true, exercises: [] }));
/** Move a session to another weekday; whatever was there comes back to this one. */
export const moveDay = (p: Program, weekId: string, dayId: string, weekday: number) =>
  mapWeek(p, weekId, (w) => {
    const from = w.days.find((d) => d.id === dayId)?.weekday;
    if (from == null) return w;
    return { ...w, days: w.days.map((d) => (d.id === dayId ? { ...d, weekday } : d.weekday === weekday ? { ...d, weekday: from } : d)) };
  });
/** Copy a session onto the next empty day of the week. Null when every day is taken. */
export function duplicateDay(p: Program, weekId: string, dayId: string): Program | null {
  const w = findWeek(p, weekId)?.week;
  const src = w?.days.find((d) => d.id === dayId);
  if (!w || !src) return null;
  const order = weekOrder(w), start = order.indexOf(src.weekday);
  const target = order.map((_, k) => w.days.find((d) => d.weekday === order[(start + k + 1) % order.length])).find((d) => d && d.id !== dayId && (d.rest || !d.exercises.length) && !d.cardio?.length)
    ?? order.map((_, k) => w.days.find((d) => d.weekday === order[(start + k + 1) % order.length])).find((d) => d && d.id !== dayId && (d.rest || !d.exercises.length));
  if (!target) return null;
  return mapDay(p, weekId, target.id, (d) => ({ ...d, rest: false, exercises: src.exercises.map((e) => ({ ...e, id: uid("ex") })) }));
}
export const addCardio = (p: Program, weekId: string, dayId: string, id = uid("cd")) =>
  mapDay(p, weekId, dayId, (d) => ({ ...d, rest: false, cardio: [...(d.cardio ?? []), { id, kind: "time", value: "" } as CardioItem] }));
export const patchCardio = (p: Program, weekId: string, dayId: string, cid: string, patch: Partial<CardioItem>) =>
  mapDay(p, weekId, dayId, (d) => ({ ...d, cardio: (d.cardio ?? []).map((c) => (c.id === cid ? { ...c, ...patch } : c)) }));
export const removeCardio = (p: Program, weekId: string, dayId: string, cid: string) =>
  mapDay(p, weekId, dayId, (d) => ({ ...d, cardio: (d.cardio ?? []).filter((c) => c.id !== cid) }));

// ---- weeks ----
/** New weeks go after the block's last one, whichever week they were copied from. */
function append(p: Program, mesoId: string, weekId: string, make: (src: Week, name: string, i: number) => Week, n: number): { program: Program; ids: string[] } {
  const ids: string[] = [];
  const program = mapMeso(p, mesoId, (m) => {
    const weeks = [...m.weeks];
    let src = m.weeks.find((w) => w.id === weekId) ?? m.weeks[m.weeks.length - 1];
    for (let i = 0; i < n; i++) {
      const last = weeks.reduce<string | undefined>((a, w) => (w.startDate && (!a || w.startDate > a) ? w.startDate : a), undefined);
      const made = make(src, `WEEK ${weeks.length + 1}`, i);
      const w = { ...made, hidden: undefined, startDate: last ? nextWeekStart(last) : made.startDate };
      weeks.push(w);
      ids.push(w.id);
      src = w;
    }
    return { ...m, weeks };
  });
  return { program, ids };
}
export const copyForward = (p: Program, mesoId: string, weekId: string, n: number, opts: ProgressOpts = {}) => append(p, mesoId, weekId, (src, name) => progressWeek(src, name, opts), n);
export const addDeload = (p: Program, mesoId: string, weekId: string) => append(p, mesoId, weekId, (src) => deloadWeek(src, "DELOAD"), 1);
export function addBlock(p: Program, fromWeek: Week): { program: Program; id: string } {
  const id = uid("meso");
  return { program: { ...p, mesocycles: [...p.mesocycles, { id, name: `Block ${p.mesocycles.length + 1}`, color: "#2c455d", weeks: [{ ...progressWeek(fromWeek, "WEEK 1"), status: "draft" }] }] }, id };
}
/** Fill a week with another week's sessions; it keeps its own name, date and status. */
export const fillWeek = (p: Program, weekId: string, src: Day[]) =>
  mapWeek(p, weekId, (w) => ({
    ...w,
    days: src.map((d) => ({ ...d, id: uid("day"), exercises: d.exercises.map((e) => ({ ...e, id: uid("ex") })), alt: d.alt?.map((e) => ({ ...e, id: uid("ex") })) })),
  }));
export function removeWeek(p: Program, weekId: string): Program {
  const at = findWeek(p, weekId);
  if (!at) return p;
  const currentWeekId = p.currentWeekId === weekId ? undefined : p.currentWeekId;
  if (at.meso.weeks.length === 1) return { ...p, currentWeekId, mesocycles: p.mesocycles.filter((m) => m.id !== at.meso.id) };
  return { ...mapMeso(p, at.meso.id, (m) => ({ ...m, weeks: m.weeks.filter((w) => w.id !== weekId) })), currentWeekId };
}
export const removeBlock = (p: Program, mesoId: string): Program => {
  const m = p.mesocycles.find((x) => x.id === mesoId);
  return { ...p, currentWeekId: m?.weeks.some((w) => w.id === p.currentWeekId) ? undefined : p.currentWeekId, mesocycles: p.mesocycles.filter((x) => x.id !== mesoId) };
};
