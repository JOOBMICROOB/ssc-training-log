import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { loadProgram, saveProgram, weekOrder, dayDate, startWeekday, weekForToday, landingWeek, blockIsOver, WEEKDAY_NAME, diffDay, rowPresc, isAmrapReps, toTemplate, toPainTemplate, movementGroup, type Program, type Week, type ExRow, type DayDiff, type ExGroup } from "./coachProgram";
import { openOnToday } from "./openOnToday";
import { DiffLine } from "./DiffLine";
import { ExDetail } from "./ExDetail";
import { weekState, WEEK_STATE_LABEL } from "./coachStats";
import { getSessionFor, getDashboard, loggedDatesForWeek, clearWeekLogs, publishProgramWeek, exerciseBests, type ExBest } from "../../lib/data/athleteData";
import { epleyE1rm } from "../../lib/calc/epley";
import { fmtKg } from "../../lib/calc/records";
import { Avatar } from "./Avatar";
import type { MainLift, SessionCardio } from "../../lib/program/program";
import { soft } from "../athlete/softText";

/**
 * Program viewer (Program & Planner → 3 · Program, the review page). Shows a
 * whole BLOCK: every week stacked vertically, each with its per-lift metrics
 * (planned sets · logged tonnage · best e1RM) on top so you can read the block's
 * progression at a glance, then expand any week to the session detail with the
 * athlete's logged loads. Live athlete = real logs; demo = prescribed plan only.
 */

type Layout = "rows" | "cols"; // rows = weeks stacked / days across · cols = weeks across / days stacked
const LAYOUT_KEY = "ssc.coach.viewLayout";
const COLORCODE_KEY = "ssc.coach.colorCode";

// Movement groups shown in the colour-code legend, in reading order.
const MG_LEGEND: { group: Exclude<ExGroup, "accessory">; label: string }[] = [
  { group: "squat", label: "Squat" },
  { group: "bench", label: "Bench" },
  { group: "deadlift", label: "Deadlift" },
  { group: "pull", label: "Back / pull" },
];

type ViewSet = { reps: string; target: string; loggedKg: number | null; rpe: number | null; note: string; repsDone: number | null };
// `skipped`: the athlete marked this exercise as not done (reason id, "" = none given).
type ViewEx = { rowId: string; name: string; mainLift: MainLift | null; colorGroup: ExGroup; scheme: string; sets: ViewSet[]; canSuggest: boolean; suggest: string; skipped?: string | null };
const SKIP_LABEL: Record<string, string> = { pain: "pain", time: "no time", equipment: "equipment", other: "other" };
// `swap`: the athlete did the day's Option B or the week's pain alternative instead of
// the planned session — the day then shows what they actually did.
type ViewDay = { weekday: number; date: string | null; rest: boolean; exercises: ViewEx[]; sessionRpe: number | null; pain: number | null; diff: DayDiff; cardio: SessionCardio[]; swap?: "B" | "P" };

const LIFTS: MainLift[] = ["squat", "bench", "deadlift"];
const LIFT_LABEL: Record<MainLift, string> = { squat: "Squat", bench: "Bench", deadlift: "Deadlift" };
const parseReps = (s: string) => parseInt(s, 10) || 1;
const nf = (n: number) => Math.round(n).toLocaleString("nl-BE");
const tons = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${nf(kg)} kg`);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDay = (iso: string) => { const d = new Date(`${iso}T00:00:00`); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function fmtRange(startDate?: string) {
  if (!startDate) return "not dated";
  const s = new Date(`${startDate}T00:00:00`); const e = new Date(s); e.setDate(e.getDate() + 6);
  return `${s.getDate()} ${MON[s.getMonth()]} – ${e.getDate()} ${MON[e.getMonth()]}`;
}
function rowTarget(r: ExRow): string {
  if (isAmrapReps(r.reps)) return `AMRAP · ${r.value || "?"} kg${r.goalRpe ? ` @RPE${r.goalRpe}` : ""}`;
  if (r.intensity === "seconds") return `${r.value || "?"} s`;
  if (r.intensity === "backoff") return `−${r.value || "?"}% off top set`;
  if (r.intensity === "linkpct") return `−${r.value || "?"}% linked`;
  if (r.intensity === "load" || r.intensity === "fixed") return `${r.value} kg`;
  // Advisory suggested kg (RPE / % / to-failure rows) shown alongside the target.
  const sug = r.suggest?.trim() ? ` · ~${r.suggest.trim()} kg` : "";
  if (r.intensity === "failure") return `to failure${sug}`;
  if (r.intensity === "percent") return `${r.value}%${sug}`;
  return (r.value ? `RPE${r.value}` : "") + sug;
}

// Confirmation that what the coach built for a week is exactly what the athlete
// has in their app: compare the built week's template against the athlete's live
// published week (the coach console keeps every live athlete's real app_state in
// sync). "synced" = identical to their app; "stale" = edited since last publish
// (needs a re-publish); "unsent" = never published to them yet.
type SyncStatus = "synced" | "stale" | "unsent";
const SYNC_META: Record<SyncStatus, { label: string; color: string; bg: string }> = {
  synced: { label: "✓ In sync with app", color: "var(--good, #2e7d5a)", bg: "color-mix(in srgb, var(--good, #4f9d69) 16%, transparent)" },
  stale: { label: "⚠ Edited — re-publish", color: "#b26a00", bg: "rgba(217,164,65,.20)" },
  unsent: { label: "Not published yet", color: "var(--muted)", bg: "color-mix(in srgb, var(--muted) 14%, transparent)" },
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
const canonEx = (e: { name: string; sets: Parameters<typeof canonSet>[0][] }) => ({ n: e.name.trim().toLowerCase(), s: e.sets.map(canonSet) });
type CanonDayIn = { rest: boolean; exercises: { name: string; sets: Parameters<typeof canonSet>[0][] }[]; alt?: { name: string; sets: Parameters<typeof canonSet>[0][] }[]; note?: string };
const REST_DAY: CanonDayIn = { rest: true, exercises: [] };
const canonDay = (d: CanonDayIn): string =>
  JSON.stringify(d.rest ? { rest: true } : { ex: d.exercises.map(canonEx), alt: d.alt?.map(canonEx) ?? null, note: (d.note ?? "").trim() });

function weekSyncStatus(athleteId: string, week: Week): SyncStatus | null {
  if (!week.startDate) return null;
  const hasTraining = week.days.some((d) => !d.rest && d.exercises.length > 0);
  if (!hasTraining) return null; // rest-only / empty week — nothing to confirm
  const published = getDashboard(athleteId).publishedWeeks?.[week.startDate]?.week;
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
  const pubPain = getDashboard(athleteId).publishedWeeks?.[week.startDate]?.pain;
  const canonPain = (p: typeof builtPain) => JSON.stringify(p ? { ex: p.exercises.map(canonEx), note: (p.note ?? "").trim() } : null);
  if (canonPain(builtPain) !== canonPain(pubPain)) return "stale";
  return "synced";
}

function buildDays(week: Week, live: boolean, athleteId: string, prevWeek: Week | null): ViewDay[] {
  return weekOrder(week).map((wd) => {
    const d = week.days.find((x) => x.weekday === wd)!;
    const date = dayDate(week, wd);
    const dayCardio = (d.cardio ?? []).filter((c) => c.value.trim() || c.note?.trim() || c.discipline);
    const rest = d.rest || (!d.exercises.length && !dayCardio.length);
    // The prescription always comes from what the coach BUILT (so drafts show);
    // the athlete's logged loads (if any) are overlaid on top, by position.
    const session = live && date && !rest ? getSessionFor(athleteId, date) : null;
    // Swapped to Option B / the pain alternative → show the session they really did
    // (its own exercises + logs), not the planned rows with mismatched logs on top.
    if (session && session.option !== "A") {
      return {
        weekday: wd,
        date,
        rest,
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
    return {
      weekday: wd,
      date,
      rest,
      cardio: session ? session.cardio : dayCardio.map((c) => ({ ...c, log: {} })),
      diff: diffDay(d.exercises, prevRows),
      sessionRpe: session?.sessionRpe ?? null,
      pain: session?.pain ?? null,
      exercises: d.exercises.map((r, ei) => {
        const sEx = session?.exercises[ei];
        // A suggested kg is only meaningful when the row doesn't already carry a
        // concrete number (RPE / %1RM / to-failure rows) — same rule as rowToEx.
        const canSuggest = !isAmrapReps(r.reps) && (r.intensity === "rpe" || r.intensity === "percent" || r.intensity === "failure");
        return {
          rowId: r.id,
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
            return { reps: r.reps, target: rowTarget(r), loggedKg: real ? st!.weightKg : null, rpe: real ? st!.rpe : null, note: st?.note ?? "", repsDone: real ? (st!.repsDone ?? null) : null };
          }),
        };
      }),
    };
  });
}

type LiftStat = { planned: number; loggedSets: number; vol: number; e1rm: number };
function computeStats(days: ViewDay[]) {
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

export function ProgramViewer({ athleteId, athleteName, avatar, live, onOpenBuilder, readOnly = false }: { athleteId: string; athleteName: string; avatar?: string; live: boolean; onOpenBuilder: () => void; readOnly?: boolean }) {
  // Held in state (not a bare memo) so the coach can tweak suggested loads right
  // here in the review view and see them reflected immediately.
  const [program, setProgram] = useState<Program>(() => loadProgram(athleteId));
  // Re-read whenever the program is saved anywhere (a publish, a suggest-load, a
  // cloud pull) or the tab regains focus — so a newly published week shows up here
  // without a manual reload.
  useEffect(() => {
    const reload = () => setProgram(loadProgram(athleteId));
    const onProg = (e: Event) => { const id = (e as CustomEvent).detail; if (!id || id === athleteId) reload(); };
    const onVis = () => { if (document.visibilityState === "visible") reload(); };
    reload();
    window.addEventListener("ssc-program", onProg);
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", onVis);
    return () => { window.removeEventListener("ssc-program", onProg); window.removeEventListener("focus", reload); document.removeEventListener("visibilitychange", onVis); };
  }, [athleteId]);
  // The athlete's all-time bests per exercise — feeds the per-exercise RM / last-done
  // panel. Recomputed whenever the program state changes (cheap, local).
  const bests = useMemo<Map<string, ExBest> | null>(() => (live ? exerciseBests(athleteId) : null), [live, athleteId, program]);
  // "Current" is the week that contains today, not a stored pointer.
  const currentId = useMemo(() => weekForToday(program, localIso(new Date())), [program]);
  // Follows the running block until the coach picks another one.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const meso = program.mesocycles.find((m) => m.id === pickedId) ?? landingWeek(program, localIso(new Date())).meso;
  const pastBlocks = program.mesocycles.filter((m) => blockIsOver(program, m, localIso(new Date())));

  // "Suggest loads" mode. Off by default → the viewer is purely for review and the
  // per-exercise suggest field stays hidden. Flip it on to edit suggested loads.
  const [suggestMode, setSuggestMode] = useState(false);

  // Set (or clear) the suggested working load on one row, straight from the viewer.
  // Saves the draft (cloud-synced) and — for a live athlete — pushes it to their app
  // right away (auto). Days they've already logged are left untouched (onlyUpcoming).
  const setSuggest = (weekId: string, rowId: string, value: string) => {
    const next: Program = {
      ...program,
      mesocycles: program.mesocycles.map((m) => ({
        ...m,
        weeks: m.weeks.map((w) =>
          w.id !== weekId ? w : {
            ...w,
            status: live ? ("published" as const) : w.status,
            days: w.days.map((d) => ({
              ...d,
              exercises: d.exercises.map((ex) => (ex.id === rowId ? { ...ex, suggest: value.trim() || undefined } : ex)),
            })),
          }),
      })),
    };
    saveProgram(next);
    setProgram(next);
    if (live) {
      const w = next.mesocycles.flatMap((m) => m.weeks).find((x) => x.id === weekId);
      if (w) publishProgramWeek(athleteId, toTemplate(w), { blockStart: w.startDate, weekStartsOn: startWeekday(w) ?? undefined, blockName: meso.name, weekName: w.name, onlyUpcoming: true });
    }
  };

  // Expanded weeks live here (not inside each WeekBlock) so they stay open
  // across data-sync re-renders.
  const [openWeeks, setOpenWeeks] = useState<Set<string>>(() => new Set(currentId ? [currentId] : []));
  const toggleWeek = (id: string) =>
    setOpenWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Open on today's session, also when the program only arrives from the cloud later on.
  useEffect(() => { if (currentId) setOpenWeeks((prev) => (prev.has(currentId) ? prev : new Set(prev).add(currentId))); }, [currentId]);
  useLayoutEffect(() => openOnToday(".cc-wk-current", ".cc-view-today"), [currentId]);

  // Layout preference is saved per coach profile and applies to every program.
  const [layout, setLayout] = useState<Layout>(() => (localStorage.getItem(LAYOUT_KEY) as Layout) || "rows");
  const chooseLayout = (l: Layout) => { setLayout(l); try { localStorage.setItem(LAYOUT_KEY, l); } catch { /* ignore */ } };

  // Colour-code exercises by movement group (squat / bench / deadlift / back).
  // Off by default — a review-only toggle, saved per coach like the layout.
  const [colorCode, setColorCode] = useState<boolean>(() => localStorage.getItem(COLORCODE_KEY) === "1");
  const toggleColorCode = () => setColorCode((v) => { const next = !v; try { localStorage.setItem(COLORCODE_KEY, next ? "1" : "0"); } catch { /* ignore */ } return next; });

  return (
    <div className="cc-page">
      <div className="cc-head-row">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 12 }}><Avatar src={avatar} name={athleteName} size={40} />Program · {athleteName}</h1>
          <p className="cc-sub">The whole block, week by week — planned sets, logged tonnage and best e1RM on top of each week. Expand a week for the session detail.</p>
          <div style={{ display: "flex", gap: 14, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
            <label className="cc-week-date">
              Block
              <select className="cc-day-select" value={meso.id} onChange={(e) => setPickedId(e.target.value)}>
                {program.mesocycles.filter((m) => !pastBlocks.includes(m)).map((m) => (
                  <option key={m.id} value={m.id}>{soft(m.name)}, {m.weeks.length} wk</option>
                ))}
                {pastBlocks.length > 0 && (
                  <optgroup label="Past blocks">
                    {[...pastBlocks].reverse().map((m) => <option key={m.id} value={m.id}>{soft(m.name)}, {m.weeks.length} wk</option>)}
                  </optgroup>
                )}
              </select>
            </label>
            {!readOnly && (
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span className="cc-side-k" style={{ marginBottom: 0 }}>Layout</span>
                <button className="cc-chip" aria-current={layout === "rows"} onClick={() => chooseLayout("rows")}>Weeks stacked</button>
                <button className="cc-chip" aria-current={layout === "cols"} onClick={() => chooseLayout("cols")}>Weeks across</button>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button
                className="cc-chip"
                aria-current={colorCode}
                onClick={toggleColorCode}
                title="Tint each exercise by movement group — squat, bench, deadlift and back/pull. Variations follow their main lift; accessories stay neutral."
              >{colorCode ? "✓ Colour code" : "Colour code"}</button>
              {colorCode && (
                <div className="cc-mg-legend">
                  {MG_LEGEND.map((m) => (
                    <span key={m.group} className="cc-mg-key" data-mg={m.group}><i />{m.label}</span>
                  ))}
                </div>
              )}
            </div>
            {live && !readOnly && (
              <button
                className="cc-chip"
                aria-current={suggestMode}
                onClick={() => setSuggestMode((v) => !v)}
                title="Turn on to set suggested working loads per exercise — they're pushed to the athlete's app the moment you enter them. Off = review only."
              >{suggestMode ? "✓ Suggesting loads" : "Suggest loads"}</button>
            )}
          </div>
        </div>
        {!readOnly && (
          <button className="cc-mini cc-mini-solid" style={{ padding: "11px 16px", fontSize: 13 }} onClick={onOpenBuilder}>Open program builder →</button>
        )}
      </div>

      <div className={`${!readOnly && layout === "cols" ? "cc-wk-cols" : "cc-wk-stack"}${colorCode ? " cc-colorcode" : ""}`}>
        {meso.weeks.map((w, wi) => (
          <WeekBlock key={w.id} week={w} prevWeek={wi > 0 ? meso.weeks[wi - 1] : null} live={live} athleteId={athleteId} current={w.id === currentId} athleteName={athleteName} layout={readOnly ? "rows" : layout} open={readOnly || layout === "cols" || openWeeks.has(w.id)} onToggle={() => toggleWeek(w.id)} bests={bests} suggestMode={suggestMode && !readOnly} onSetSuggest={(rowId, v) => setSuggest(w.id, rowId, v)} readOnly={readOnly} />
        ))}
      </div>
    </div>
  );
}

function WeekBlock({ week, prevWeek, live, athleteId, current, athleteName, layout, open, onToggle, bests, suggestMode, onSetSuggest, readOnly = false }: { week: Week; prevWeek: Week | null; live: boolean; athleteId: string; current: boolean; athleteName: string; layout: Layout; open: boolean; onToggle: () => void; bests: Map<string, ExBest> | null; suggestMode: boolean; onSetSuggest: (rowId: string, value: string) => void; readOnly?: boolean }) {
  const cols = layout === "cols";
  const [refresh, setRefresh] = useState(0);
  const [openEx, setOpenEx] = useState<Set<string>>(new Set()); // exercises with their RM/last-done panel expanded
  const toggleEx = (id: string) => setOpenEx((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const days = useMemo(() => buildDays(week, live, athleteId, prevWeek), [week, live, athleteId, prevWeek, refresh]);
  const { base, totalVol, anyLogged } = useMemo(() => computeStats(days), [days]);
  const state = weekState(athleteId, week, live);
  const totalChanges = days.reduce((s, dv) => s + dv.diff.count, 0);
  const todayIso = localIso(new Date());
  const sync = live ? weekSyncStatus(athleteId, week) : null;
  const hasLogged = live && !!week.startDate && loggedDatesForWeek(athleteId, week.startDate).length > 0;
  const canClear = live && !readOnly && !!week.startDate && (hasLogged || sync === "synced" || sync === "stale");
  const clearWeek = () => {
    if (!week.startDate) return;
    if (!confirm(`Clear all logged data for ${week.name} (${fmtRange(week.startDate)})?\n\nThis permanently wipes ${athleteName}'s logged numbers for this week on both apps so it's completely loggable again. The programme itself stays. This can't be undone.`)) return;
    clearWeekLogs(athleteId, week.startDate);
    setRefresh((n) => n + 1);
  };

  return (
    <div className={`cc-wk-block${current ? " cc-wk-current" : ""}${cols ? " cc-wk-block-col" : ""}`}>
      <div className="cc-wk-head">
        <div className="cc-wk-id">
          <div className="cc-wk-title">{soft(week.name)}
            {current && <span className="cc-now-badge" style={{ marginLeft: 8 }}><span className="cc-now-dot" style={{ boxShadow: "none" }} />On now</span>}
            {sync && (
              <span
                title={sync === "synced" ? "What you see here matches exactly what the athlete has in their app." : sync === "stale" ? "You've edited this week since it was last published — re-publish so the athlete sees it too." : "This week isn't in the athlete's app yet — publish to send it."}
                style={{ marginLeft: 8, padding: "2px 8px", borderRadius: 999, font: "600 12.5px/1.4 var(--font-body)", color: SYNC_META[sync].color, background: SYNC_META[sync].bg, whiteSpace: "nowrap" }}
              >{SYNC_META[sync].label}</span>
            )}
          </div>
          <div className="cc-wk-dates">{fmtRange(week.startDate)} · <span className={`cc-wk-status cc-st-${state}`}>{WEEK_STATE_LABEL[state]}</span>
            {prevWeek && <span className={`cc-diff-count${totalChanges ? "" : " cc-diff-count-zero"}`} style={{ marginLeft: 8 }}>{totalChanges ? `${totalChanges} change${totalChanges === 1 ? "" : "s"} vs ${soft(prevWeek.name).toLowerCase()}` : `no changes vs ${soft(prevWeek.name).toLowerCase()}`}</span>}
          </div>
        </div>

        <div className="cc-wk-metrics">
          {LIFTS.map((l) => (
            <div key={l} className="cc-wk-metric">
              <div className="cc-wk-metric-lift">{LIFT_LABEL[l]}</div>
              <div className="cc-wk-metric-row"><span>{base[l].planned} sets</span><span>{base[l].vol ? tons(base[l].vol) : "—"}</span><span>e1RM {base[l].e1rm ? fmtKg(Math.round(base[l].e1rm * 10) / 10) : "—"}</span></div>
            </div>
          ))}
          <div className="cc-wk-metric cc-wk-metric-total">
            <div className="cc-wk-metric-lift">Total</div>
            <div className="cc-wk-metric-row"><span>{tons(totalVol)}</span><span>tonnage</span></div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
          {!cols && !readOnly && <button className="cc-wk-toggle" onClick={onToggle}>{open ? "▴ Hide" : "▾ Sessions"}</button>}
          {canClear && (
            <button
              title="Delete every logged number for this week on both apps, so it's completely loggable again. The plan stays; only the logged data is wiped. Use it if a session bugs out."
              onClick={clearWeek}
              style={{ border: "1px solid rgba(217,138,138,.5)", background: "transparent", color: "#b45454", borderRadius: 8, padding: "5px 10px", font: "600 13px/1.2 var(--font-body)", cursor: "pointer", whiteSpace: "nowrap" }}
            >Clear logged data</button>
          )}
        </div>
      </div>

      {open && (
        <>
          {!anyLogged && live && <div className="cc-cell-s" style={{ padding: "0 16px 8px" }}>No sets logged in this week yet.</div>}
          {!live && <div className="cc-cell-s" style={{ padding: "0 16px 8px" }}>{athleteName} is a demo athlete — prescribed plan, no logged loads.</div>}
          <div className="cc-wk-days">
          {days.map((dv) =>
            dv.rest || (!dv.exercises.length && !dv.cardio.length) ? (
              <div key={dv.weekday} className={`cc-view-day cc-view-rest${dv.date === todayIso ? " cc-view-today" : ""}`}>
                <span className="cc-day-name">{WEEKDAY_NAME[dv.weekday]}{dv.date === todayIso ? <span className="cc-today-tag">Today</span> : null}</span>
                <span className="cc-day-sub">rest{dv.date ? ` · ${fmtDay(dv.date)}` : ""}</span>
              </div>
            ) : (
              <div key={dv.weekday} className={`cc-view-day${dv.date === todayIso ? " cc-view-today" : ""}`}>
                <div className="cc-view-day-head">
                  <span className="cc-day-name">{WEEKDAY_NAME[dv.weekday]}{dv.date ? ` · ${fmtDay(dv.date)}` : ""}{dv.date === todayIso ? <span className="cc-today-tag">Today</span> : null}</span>
                  {dv.swap && (
                    <span className="cc-alt-badge" title={dv.swap === "P" ? "The athlete swapped this day for the week's pain alternative" : "The athlete picked Option B for this day"}>
                      {dv.swap === "P" ? "🩹 Pain alternative" : "Option B"}
                    </span>
                  )}
                  {(dv.sessionRpe != null || dv.pain != null) && (
                    <span className="cc-view-day-meta">
                      {dv.sessionRpe != null && <>session RPE {dv.sessionRpe}</>}
                      {dv.sessionRpe != null && dv.pain != null && " · "}
                      {dv.pain != null && <>pain {dv.pain}/10</>}
                    </span>
                  )}
                </div>
                {dv.cardio.map((c) => {
                  const logged = [c.log?.type, c.log?.time, c.log?.distance, c.log?.rpe != null ? `RPE ${c.log.rpe}` : null].filter(Boolean).join(" · ");
                  return (
                    <div key={c.id} className="cc-view-cardio">
                      <span className="cc-view-cardio-ico">🏃</span>
                      <span className="cc-view-cardio-kind">{c.discipline ? `${c.discipline} · ${c.kind}` : c.kind}</span>
                      <span className="cc-view-cardio-val">{c.value || "—"}{c.note ? ` · ${c.note}` : ""}</span>
                      {logged && <span className="cc-view-cardio-log">logged · {logged}</span>}
                    </div>
                  );
                })}
                {dv.exercises.map((ex, i) => {
                  const rdiff = prevWeek ? dv.diff.diffs[i] : undefined;
                  return (
                  <div key={i} data-mg={ex.colorGroup} className={`cc-view-ex${rdiff?.isNew ? " cc-diff-new" : rdiff?.changed ? " cc-diff-changed" : ""}`}>
                    <div className="cc-view-ex-head">
                      {live && bests ? (
                        <button type="button" className={`cc-view-ex-name cc-view-ex-toggle${openEx.has(ex.rowId) ? " cc-open" : ""}`} onClick={() => toggleEx(ex.rowId)} title="Show this exercise's rep-maxes (1RM–8RM) and the last session logged">
                          <span className="cc-exd-caret">{openEx.has(ex.rowId) ? "▾" : "▸"}</span>{soft(ex.name)}
                        </button>
                      ) : (
                        <span className="cc-view-ex-name">{soft(ex.name)}</span>
                      )}
                      <span className="cc-view-ex-scheme">{ex.scheme}</span>
                    </div>
                    {ex.skipped != null && (
                      <div className="cc-skip-badge" title="The athlete marked this exercise as not done">⊘ not done{ex.skipped ? ` · ${SKIP_LABEL[ex.skipped] ?? ex.skipped}` : ""}</div>
                    )}
                    {suggestMode && ex.canSuggest && (
                      <label className="cc-view-suggest">
                        <span className="cc-view-suggest-lbl">suggest load</span>
                        <input
                          className="cc-view-suggest-in"
                          inputMode="decimal"
                          placeholder="—"
                          key={ex.suggest}
                          defaultValue={ex.suggest}
                          onBlur={(e) => { if (e.target.value.trim() !== (ex.suggest || "")) onSetSuggest(ex.rowId, e.target.value); }}
                          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                        />
                        <span className="cc-view-suggest-k">kg</span>
                      </label>
                    )}
                    {openEx.has(ex.rowId) && live && bests && <ExDetail name={ex.name} bests={bests} />}
                    {rdiff && <DiffLine d={rdiff} prevName={prevWeek?.name} />}
                    <div className="cc-view-sets">
                      {ex.sets.map((s, si) => (
                        <div key={si}>
                          <div className="cc-view-set">
                            <span className="cc-vs-n">S{si + 1}</span>
                            <span className="cc-vs-target">{s.reps}{s.target ? ` @ ${s.target}` : ""}</span>
                            <span className={`cc-vs-logged${s.loggedKg != null || s.repsDone != null ? " cc-vs-hit" : ""}`}>{s.loggedKg != null ? `${fmtKg(s.loggedKg)} kg` : s.repsDone == null ? "—" : ""}{s.repsDone != null && <span title={`Prescribed ${s.reps} reps`} style={String(s.repsDone) !== String(s.reps).trim() ? { color: "#c98a1e", fontWeight: 700 } : undefined}>{s.loggedKg != null ? ` × ${s.repsDone}` : `${s.repsDone} reps`}</span>}{s.loggedKg != null && s.rpe != null ? ` @${s.rpe}` : ""}</span>
                          </div>
                          {s.note && <div className="cc-vs-note">“{s.note}”</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                  );
                })}
                {prevWeek && dv.diff.removed.map((r) => (
                  <div key={`rm_${r.id}`} className="cc-view-ex cc-ex-removed">
                    <span className="cc-removed-chip">removed</span>
                    <span className="cc-removed-name">{soft(r.name)}</span>
                    <span className="cc-removed-meta">was {r.sets}×{r.reps} · {rowPresc(r)}</span>
                  </div>
                ))}
              </div>
            ),
          )}
          </div>
        </>
      )}
    </div>
  );
}
