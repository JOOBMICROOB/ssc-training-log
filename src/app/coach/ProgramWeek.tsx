import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AMRAP_REPS, CARDIO_DISCIPLINES, RPE_MODES, RPE_MODE_LABEL, SCHEMES, WEEKDAY_NAME, WEEK_ORDER,
  isAmrapReps, movementGroup, rowPresc, rpeSummary,
  type CardioItem, type ExRow, type IntensityType, type RpeMode, type Week,
} from "./coachProgram";
import { sameLoc, type Loc, type RowRef } from "./programOps";
import {
  LIFTS, LIFT_LABEL, SKIP_LABEL, SYNC_LABEL, buildDays, computeStats, fmtDay, fmtRange, lastWeekLine, localIso, rowTarget, setLine, tons, weekSyncStatus,
  type ViewDay, type ViewEx,
} from "./programView";
import { weekState, WEEK_STATE_LABEL } from "./coachStats";
import { bestLabel, loggedDatesForWeek, type ExBest } from "../../lib/data/athleteData";
import { fmtKg } from "../../lib/calc/records";
import { rpeLoadRange } from "../../lib/calc/rpeChart";
import { inferLift, nameInLiftFamily } from "../../lib/program/deriveRecords";
import { soft } from "../athlete/softText";
import { DiffLine } from "./DiffLine";
import { ExDetail } from "./ExDetail";
import { Icon } from "./Icon";
import { Menu, MenuItem, MenuLine } from "./Menu";

/** One week of the program page: the review view, and (for a coach) every edit in the same place. */

export type Layout = "rows" | "cols"; // rows = weeks stacked, days across · cols = weeks across, days stacked
export type Drop = { weekId: string; loc: Loc; before: string | null };
export const DRAG = "application/x-ssc";

/** What the page lets a coach do. Stable for the page's life, so a week only redraws when it changed. */
export type Api = {
  open: (r: RowRef | null) => void;
  patch: (r: RowRef, patch: Partial<ExRow>) => void;
  named: (r: RowRef) => void;
  ramped: (r: RowRef, field: "value" | "suggest") => void;
  suggest: (r: RowRef, value: string) => void;
  rpeMode: (r: RowRef, name: string, mode: RpeMode) => void;
  across: (r: RowRef) => void;
  add: (weekId: string, loc: Loc) => void;
  remove: (r: RowRef) => void;
  dup: (r: RowRef) => void;
  nudge: (r: RowRef, dir: -1 | 1) => void;
  hover: (d: Drop | null) => void;
  drop: (to: Drop, data: string) => void;
  training: (weekId: string, dayId: string) => void;
  clearDay: (weekId: string, dayId: string) => void;
  moveDay: (weekId: string, dayId: string, weekday: number) => void;
  copyDay: (weekId: string, dayId: string) => void;
  dayNote: (weekId: string, dayId: string, note: string | undefined) => void;
  optionB: (weekId: string, dayId: string, on: boolean) => void;
  addCardio: (weekId: string, dayId: string) => void;
  patchCardio: (weekId: string, dayId: string, id: string, patch: Partial<CardioItem>) => void;
  removeCardio: (weekId: string, dayId: string, id: string) => void;
  pain: (weekId: string, on: boolean) => void;
  painNote: (weekId: string, note: string) => void;
  toggleWeek: (weekId: string) => void;
  renameWeek: (weekId: string, name: string) => void;
  weekDates: (weekId: string) => void;
  addWeeks: (weekId: string) => void;
  copyFrom: (weekId: string) => void;
  hideWeek: (weekId: string) => void;
  clearLogs: (weekId: string) => void;
  removeWeek: (weekId: string) => void;
  publish: (weekId: string) => void;
};
export type ProgramCtx = {
  api: Api | null; // null = read-only (the nutritionist)
  athleteId: string; athleteName: string; live: boolean;
  bests: Map<string, ExBest> | null;
  oneRm: Record<string, number>;
  diffs: boolean; maxes: boolean; ranges: boolean; suggest: boolean;
};
export const ProgramContext = createContext<ProgramCtx>(null!);
const useProgram = () => useContext(ProgramContext);

export const REP_RANGES = ["2-4", "4-6", "6-8", "8-10", "8-12", "10-12", "12-15", "15-20"];

/* ------------------------------------------------------------------- fields --- */
function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return <label className={`cc-f${wide ? " cc-f-wide" : ""}`}><span>{label}</span>{children}</label>;
}
/** A text field that saves while typing and reports once when a changed value is left. */
function Txt({ value, onChange, onDone, ...rest }: { value: string; onChange: (v: string) => void; onDone?: () => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const was = useRef(value);
  return (
    <input
      className="cc-in" value={value} {...rest}
      onChange={(e) => onChange(e.target.value)}
      onFocus={(e) => { was.current = e.target.value; e.target.select(); }}
      onBlur={(e) => { if (e.target.value !== was.current) onDone?.(); }}
    />
  );
}

/* ---------------------------------------------------------- editing one exercise --- */
function RowEditor({ at, row, rows, full, done, lastWeek }: { at: RowRef; row: ExRow; rows: ExRow[]; full: boolean; done: boolean; lastWeek: string | null }) {
  const { api, athleteName, bests, live, oneRm, ranges } = useProgram();
  const box = useRef<HTMLDivElement>(null);
  const a = api!;
  const set = (patch: Partial<ExRow>) => a.patch(at, patch);
  const i = rows.indexOf(row);
  const amrap = isAmrapReps(row.reps);
  const type = row.intensity === "load" ? "fixed" : row.intensity;

  useEffect(() => {
    const first = box.current?.querySelector<HTMLInputElement>(row.name && row.name !== "NEW EXERCISE" ? "[data-value]" : "[data-name]") ?? box.current?.querySelector<HTMLInputElement>("[data-sets]");
    first?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Leave the field first, so what depends on a finished value (database, ramp) still runs.
  const close = () => { (document.activeElement as HTMLElement | null)?.blur(); a.open(null); };

  // Squat / bench / deadlift by name, variations included: they run off that lift's 1RM.
  const lift = inferLift(row.name) ?? (["squat", "bench", "deadlift"] as const).find((l) => nameInLiftFamily(row.name, l)) ?? null;
  const rm = lift ? oneRm[lift] || 0 : 0;
  const chart = type === "rpe" && !amrap && rm ? rpeLoadRange(rm, row.reps, row.value) : null;
  const chartWhy = !lift
    ? "Only for squat, bench and deadlift (it needs their 1RM)"
    : !rm ? `No ${lift} 1RM on ${athleteName}'s profile yet. Set it under Current PRs`
    : !chart ? "Not on the RPE chart (1–12 reps, RPE 6–10)"
    : `1RM ${String(rm).replace(".", ",")} kg × ${String(Math.round(chart.pct * 10) / 10).replace(".", ",")}%, −4% / +4%, rounded to 2.5`;
  const pct = parseFloat(row.value.replace(",", "."));
  const pctKg = type === "percent" && row.mainLift && oneRm[row.mainLift] && isFinite(pct) ? `${Math.round((pct / 100) * oneRm[row.mainLift] / 2.5) * 2.5} kg` : "";

  const valueLabel = amrap ? "Load (kg)" : { rpe: "RPE", percent: "% of 1RM", fixed: "Load (kg)", load: "Load (kg)", seconds: "Seconds", backoff: "% off top set", linkpct: "% off", failure: "" }[type];
  const canSuggest = !amrap && (type === "rpe" || type === "percent" || type === "failure");

  return (
    <div
      ref={box} className="cc-edit"
      onKeyDown={(e) => { const t = (e.target as HTMLElement).tagName; if (e.key === "Escape" || (e.key === "Enter" && t === "INPUT")) { e.preventDefault(); close(); } }}
    >
      <Txt className="cc-in cc-edit-name" data-name aria-label="Exercise name" placeholder="Exercise name" list="ex-db" value={row.name} onChange={(v) => set({ name: v.toUpperCase() })} onDone={() => a.named(at)} />
      {done && <p className="cc-edit-note">Already logged: a change here only reaches {athleteName}'s app if you overwrite the week.</p>}
      <div className="cc-edit-grid">
        <Field label="Sets"><Txt data-sets type="number" min={1} value={String(row.sets)} onChange={(v) => set({ sets: Math.max(1, Math.round(Number(v)) || 1) })} /></Field>
        <Field label="Reps">
          {ranges || amrap || row.scheme === "Accessory" ? (
            <select className="cc-in" value={row.reps} onChange={(e) => set({ reps: e.target.value, ...(e.target.value === AMRAP_REPS ? { intensity: "rpe" as IntensityType } : {}) })}>
              {!REP_RANGES.includes(row.reps) && !amrap && <option value={row.reps}>{row.reps || "—"}</option>}
              {REP_RANGES.map((r) => <option key={r} value={r}>{r}</option>)}
              <option value={AMRAP_REPS}>AMRAP</option>
            </select>
          ) : <Txt list="reps-opts" value={row.reps} onChange={(v) => set({ reps: v })} />}
        </Field>
        {!amrap && (
          <Field label="Work by">
            <select className="cc-in" value={type} onChange={(e) => set({ intensity: e.target.value as IntensityType, ...(e.target.value === "failure" ? { value: "" } : {}) })}>
              <option value="rpe">RPE</option><option value="percent">% 1RM</option><option value="fixed">Load</option><option value="failure">To failure</option><option value="seconds">Seconds</option>
              {full && <><option value="backoff">Back-off %</option><option value="linkpct">Linked %</option></>}
            </select>
          </Field>
        )}
        {valueLabel && <Field label={valueLabel}><Txt data-value list={type === "rpe" && !amrap ? "rpe-opts" : undefined} inputMode="decimal" value={row.value} onChange={(v) => set({ value: v })} onDone={() => full && a.ramped(at, "value")} /></Field>}
        {amrap && <Field label="Goal RPE"><Txt list="rpe-opts" value={row.goalRpe ?? ""} onChange={(v) => set({ goalRpe: v })} /></Field>}
      </div>
      {type === "linkpct" && (
        <Field label="Comes off the top set of" wide>
          <select className="cc-in" value={row.linkEi ?? ""} onChange={(e) => set({ linkEi: e.target.value === "" ? undefined : Number(e.target.value) })}>
            <option value="">Choose an exercise</option>
            {rows.slice(0, i).map((o, oi) => <option key={o.id} value={oi}>{soft(o.name) || `Exercise ${oi + 1}`}</option>)}
          </select>
        </Field>
      )}
      {canSuggest && (
        <Field label="Suggested load (kg)" wide>
          <span className="cc-edit-sug">
            <Txt value={row.suggest ?? ""} placeholder={pctKg || "Optional"} onChange={(v) => set({ suggest: v })} onDone={() => full && a.ramped(at, "suggest")} />
            {type === "rpe" && <button type="button" className="cc-xbtn" disabled={!chart} title={chartWhy} onClick={() => chart && set({ suggest: chart.text })}>{chart ? `Use ${chart.text}` : "RPE chart"}</button>}
          </span>
        </Field>
      )}
      {lastWeek && <p className="cc-edit-last"><span>Last week</span>{lastWeek}</p>}
      <div className="cc-edit-grid cc-edit-two">
        <Field label="Type of set">
          <select
            className="cc-in" value={row.scheme}
            onChange={(e) => set({
              scheme: e.target.value,
              ...(e.target.value === "Timed" ? { intensity: "seconds" as IntensityType, value: row.intensity === "seconds" ? row.value : "" }
                : full && e.target.value === "Auto backdown" ? { intensity: "backoff" as IntensityType, value: row.intensity === "backoff" ? row.value : "10" } : {}),
            })}
          >
            {!SCHEMES.includes(row.scheme as (typeof SCHEMES)[number]) && <option value={row.scheme}>{row.scheme || "—"}</option>}
            {SCHEMES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Athlete logs RPE">
          <select className="cc-in" value={row.rpeMode ?? "auto"} onChange={(e) => a.rpeMode(at, row.name, e.target.value as RpeMode)}>
            {RPE_MODES.map((m) => <option key={m} value={m}>{m === "auto" ? `Auto (${rpeSummary(row)})` : RPE_MODE_LABEL[m]}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Cue" wide><Txt className="cc-in cc-in-left" placeholder="Optional" value={row.cue} onChange={(v) => set({ cue: v })} /></Field>
      <Field label="Video link" wide><Txt className="cc-in cc-in-left" placeholder="Optional" value={row.video} onChange={(v) => set({ video: v })} /></Field>
      {live && bests && <ExDetail name={row.name} bests={bests} />}
      <div className="cc-edit-foot">
        <button type="button" title="Move up" aria-label="Move up" disabled={i === 0} onClick={() => a.nudge(at, -1)}><Icon name="down" className="sm cc-flip" /></button>
        <button type="button" title="Move down" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => a.nudge(at, 1)}><Icon name="down" className="sm" /></button>
        <button type="button" title="Duplicate" aria-label="Duplicate" onClick={() => a.dup(at)}><Icon name="copy" className="sm" /></button>
        <button type="button" title="Remove" aria-label="Remove" className="cc-edit-bin" onClick={() => a.remove(at)}><Icon name="bin" className="sm" /></button>
        <button type="button" className="cc-mini cc-mini-solid" onClick={close}>Done</button>
      </div>
      {full && <button type="button" className="cc-xbtn cc-edit-across" title="Ramp this number from the first to the last week, or copy this exercise to every later week" onClick={() => a.across(at)}>Change in other weeks</button>}
    </div>
  );
}

/* ------------------------------------------------------------- one exercise --- */
function ExItem({ ex, at, rows, editing, before, showDiff, diff, prevName, done, lastWeek }: {
  ex: ViewEx; at: RowRef | null; rows: ExRow[]; editing: boolean; before: boolean; showDiff: boolean;
  diff?: ViewDay["diff"]["diffs"][number]; prevName?: string; done?: boolean; lastWeek?: () => string | null;
}) {
  const { api, live, bests, maxes, suggest } = useProgram();
  const [history, setHistory] = useState(false);
  const [dragging, setDragging] = useState(false);
  const canEdit = !!api && !!at && !!ex.row;
  const mark = showDiff && diff ? (diff.isNew ? " cc-diff-new" : diff.changed ? " cc-diff-changed" : "") : "";
  const best = maxes && bests ? bestLabel(ex.name, ex.mainLift, bests) : "";
  const open = () => api!.open(at);

  return (
    <div
      data-mg={ex.colorGroup}
      className={`cc-view-ex${mark}${canEdit && !editing ? " cc-can-edit" : ""}${editing ? " cc-editing" : ""}${dragging ? " cc-dragging" : ""}${before ? " cc-drop-line" : ""}`}
      draggable={canEdit && !editing}
      onDragStart={(e) => { e.dataTransfer.setData(DRAG, JSON.stringify({ row: at })); e.dataTransfer.effectAllowed = "copyMove"; setDragging(true); }}
      onDragEnd={() => { setDragging(false); api?.hover(null); }}
      onDragOver={canEdit ? (e) => {
        e.preventDefault(); e.stopPropagation();
        const box = e.currentTarget.getBoundingClientRect(), i = rows.findIndex((x) => x.id === at!.exId);
        api!.hover({ weekId: at!.weekId, loc: at!.loc, before: e.clientY > box.top + box.height / 2 ? rows[i + 1]?.id ?? null : at!.exId });
      } : undefined}
      onClick={canEdit && !editing ? open : undefined}
    >
      {editing && at && ex.row ? (
        <RowEditor at={at} row={ex.row} rows={rows} full={!("pain" in at.loc) && !at.loc.alt} done={!!done} lastWeek={lastWeek?.() ?? null} />
      ) : (
        <div className="cc-view-ex-head">
          {canEdit ? (
            <button type="button" className="cc-view-ex-name cc-view-ex-toggle" title="Edit this exercise" onClick={(e) => { e.stopPropagation(); open(); }}>{soft(ex.name) || "Unnamed exercise"}</button>
          ) : live && bests ? (
            <button type="button" className="cc-view-ex-name cc-view-ex-toggle" aria-expanded={history} onClick={() => setHistory((v) => !v)} title="Show rep maxes and the last session logged">
              <span className="cc-exd-caret">{history ? "▾" : "▸"}</span>{soft(ex.name)}
            </button>
          ) : <span className="cc-view-ex-name">{soft(ex.name)}</span>}
          <span className="cc-view-ex-scheme">{ex.scheme}</span>
        </div>
      )}
      {!editing && ex.row?.cue && <div className="cc-view-cue">{ex.row.cue}</div>}
      {ex.skipped != null && <div className="cc-skip-badge" title="The athlete marked this exercise as not done">Not done{ex.skipped ? `, ${SKIP_LABEL[ex.skipped] ?? ex.skipped}` : ""}</div>}
      {!editing && best && <div className="cc-view-cue">Best: {best}</div>}
      {suggest && canEdit && !editing && ex.canSuggest && (
        <label className="cc-view-suggest" onClick={(e) => e.stopPropagation()}>
          <span className="cc-view-suggest-lbl">Suggest</span>
          <input
            key={ex.suggest} className="cc-view-suggest-in" placeholder="—" defaultValue={ex.suggest}
            onBlur={(e) => { if (e.target.value.trim() !== ex.suggest) api!.suggest(at!, e.target.value.trim()); }}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          />
          <span className="cc-view-suggest-k">kg</span>
        </label>
      )}
      {history && bests && !editing && <ExDetail name={ex.name} bests={bests} />}
      {showDiff && diff && <DiffLine d={diff} prevName={prevName} />}
      {ex.sets.length > 0 ? (
        <div className="cc-view-sets">
          {ex.sets.map((s, si) => (
            <div key={si}>
              <div className="cc-view-set">
                <span className="cc-vs-n">S{si + 1}</span>
                <span className="cc-vs-target">{setLine(s.reps, s.target)}</span>
                <span className={`cc-vs-logged${s.loggedKg != null || s.repsDone != null ? " cc-vs-hit" : ""}`}>
                  {s.loggedKg != null ? `${fmtKg(s.loggedKg)} kg` : s.repsDone == null ? "—" : ""}
                  {s.repsDone != null && <span title={`Prescribed ${s.reps} reps`} className={String(s.repsDone) !== s.reps.trim() ? "cc-vs-off" : undefined}>{s.loggedKg != null ? ` × ${s.repsDone}` : `${s.repsDone} reps`}</span>}
                  {s.loggedKg != null && s.rpe != null ? ` @${s.rpe}` : ""}
                </span>
              </div>
              {s.note && <div className="cc-vs-note">“{s.note}”</div>}
            </div>
          ))}
        </div>
      ) : ex.row && !editing && (
        <div className="cc-vs-target cc-view-line">{ex.row.sets} × {setLine(ex.row.intensity === "seconds" || isAmrapReps(ex.row.reps) ? "" : ex.row.reps, rowTarget(ex.row))}</div>
      )}
    </div>
  );
}
const asView = (r: ExRow): ViewEx => ({ rowId: r.id, row: r, name: r.name, mainLift: r.mainLift, colorGroup: movementGroup(r), scheme: r.scheme, sets: [], canSuggest: false, suggest: "" });

/** Option B or the pain alternative: the same exercises, one line each. */
function ExList({ weekId, loc, rows, editing, drop }: { weekId: string; loc: Loc; rows: ExRow[]; editing: string | null; drop: Drop | null }) {
  const { api } = useProgram();
  const here = drop && sameLoc(drop.loc, loc) ? drop : null;
  return (
    <div {...dropZone(api, { weekId, loc, before: null })}>
      {rows.map((r) => (
        <ExItem key={r.id} ex={asView(r)} at={{ weekId, loc, exId: r.id }} rows={rows} editing={editing === r.id} before={here?.before === r.id} showDiff={false} />
      ))}
      {api && <AddButton on={!!here && here.before === null} onClick={() => api.add(weekId, loc)} />}
    </div>
  );
}
const AddButton = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
  <button type="button" className={`cc-add-row${on ? " cc-drop-line" : ""}`} onClick={onClick}><Icon name="plus" className="sm" />Exercise</button>
);
const dropZone = (api: Api | null, to: Drop) => (api ? {
  onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); api.hover(to); },
  onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); api.drop(to, e.dataTransfer.getData(DRAG)); },
} : {});

function Cardio({ c, weekId, dayId, start }: { c: ViewDay["cardio"][number]; weekId: string; dayId: string; start: boolean }) {
  const { api } = useProgram();
  const [edit, setEdit] = useState(start);
  const set = (patch: Partial<CardioItem>) => api!.patchCardio(weekId, dayId, c.id, patch);
  if (edit && api) return (
    <div className="cc-view-ex cc-editing">
      <div className="cc-edit" onKeyDown={(e) => { if (e.key === "Escape" || (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT")) setEdit(false); }}>
        <div className="cc-edit-grid cc-edit-two">
          <Field label="Cardio">
            <select className="cc-in" value={c.discipline ?? ""} onChange={(e) => set({ discipline: e.target.value || undefined })}>
              <option value="">Any</option>{CARDIO_DISCIPLINES.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Measured by">
            <select className="cc-in" value={c.kind} onChange={(e) => set({ kind: e.target.value as CardioItem["kind"] })}>
              <option value="time">Time</option><option value="distance">Distance</option><option value="interval">Interval</option>
            </select>
          </Field>
        </div>
        <Field label="What to do" wide><Txt autoFocus className="cc-in cc-in-left" value={c.value} placeholder={c.kind === "time" ? "e.g. 30 min zone 2" : c.kind === "distance" ? "e.g. 5 km easy" : "e.g. 6 × 400 m, 90 s rest"} onChange={(v) => set({ value: v })} /></Field>
        <Field label="Note" wide><Txt className="cc-in cc-in-left" value={c.note ?? ""} placeholder="Optional" onChange={(v) => set({ note: v })} /></Field>
        <div className="cc-edit-foot">
          <button type="button" className="cc-edit-bin" title="Remove cardio" aria-label="Remove cardio" onClick={() => api.removeCardio(weekId, dayId, c.id)}><Icon name="bin" className="sm" /></button>
          <button type="button" className="cc-mini cc-mini-solid" onClick={() => setEdit(false)}>Done</button>
        </div>
      </div>
    </div>
  );
  const logged = [c.log?.type, c.log?.time, c.log?.distance, c.log?.rpe != null ? `RPE ${c.log.rpe}` : null].filter(Boolean).join(" · ");
  return (
    <div className={`cc-view-cardio${api ? " cc-can-edit" : ""}`} onClick={api ? () => setEdit(true) : undefined}>
      <Icon name="run" className="sm" />
      <div>
        <div className="cc-view-cardio-val">{[c.discipline, c.value].filter(Boolean).join(", ") || "Cardio"}</div>
        {c.note && <div className="cc-view-cue">{c.note}</div>}
        {logged && <div className="cc-view-cardio-log">Logged: {logged}</div>}
      </div>
    </div>
  );
}

/** A note for the athlete: reads as text, turns into a field when clicked. */
function Note({ value, onChange, onRemove, start = false }: { value: string; onChange: (v: string) => void; onRemove: () => void; start?: boolean }) {
  const { api } = useProgram();
  const [edit, setEdit] = useState(start);
  if (edit && api) return (
    <textarea
      autoFocus className="cc-day-note cc-view-note-in" aria-label="Note for the athlete" placeholder="Note for the athlete" value={value}
      onChange={(e) => onChange(e.target.value)} onBlur={() => { setEdit(false); if (!value.trim()) onRemove(); }} onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); }}
    />
  );
  return value.trim() ? <div className={`cc-view-note${api ? " cc-can-edit" : ""}`} onClick={() => setEdit(true)}><Icon name="note" className="sm" /><span>{value}</span></div> : null;
}

/* ------------------------------------------------------------------ one day --- */
function DayCard({ dv, week, prevWeek, editing, drop, onPlan }: { dv: ViewDay; week: Week; prevWeek: Week | null; editing: RowRef | null; drop: Drop | null; onPlan: () => void }) {
  const { api, athleteId, live, diffs } = useProgram();
  const [noting, setNoting] = useState(false);
  const [newCardio, setNewCardio] = useState(false);
  const loc: Loc = { dayId: dv.dayId };
  const day = week.days.find((d) => d.id === dv.dayId)!;
  const today = dv.date === localIso(new Date());
  const here = drop && sameLoc(drop.loc, loc) ? drop : null;
  const ed = (l: Loc) => (editing && sameLoc(editing.loc, l) ? editing.exId : null);
  const edMain = ed(loc), edAlt = ed({ ...loc, alt: true });
  const addCardio = () => { setNewCardio(true); api!.addCardio(week.id, dv.dayId); };

  if (dv.rest) return (
    <div className={`cc-view-day cc-view-rest${today ? " cc-view-today" : ""}${here ? " cc-drop-on" : ""}`} {...dropZone(api, { weekId: week.id, loc, before: null })}>
      <span className="cc-day-name">{WEEKDAY_NAME[dv.weekday]}{today && <span className="cc-today-tag">Today</span>}</span>
      <span className="cc-day-sub">Rest{dv.date ? ` · ${fmtDay(dv.date)}` : ""}</span>
      {api && (
        <Menu className="cc-more cc-rest-add" title={`Add to ${WEEKDAY_NAME[dv.weekday]}`} button={<Icon name="plus" className="sm" />}>
          {(close) => <>
            <MenuItem icon="bar" onClick={() => { close(); api.training(week.id, dv.dayId); }}>Make it a training day</MenuItem>
            <MenuItem icon="run" onClick={() => { close(); addCardio(); }}>Cardio only</MenuItem>
          </>}
        </Menu>
      )}
    </div>
  );

  return (
    <div className={`cc-view-day${today ? " cc-view-today" : ""}${edMain || edAlt ? " cc-day-wide" : ""}${here ? " cc-drop-on" : ""}`} {...(dv.swap ? {} : dropZone(api, { weekId: week.id, loc, before: null }))}>
      <div className="cc-view-day-head">
        <span className="cc-day-name">{WEEKDAY_NAME[dv.weekday]}{dv.date ? ` · ${fmtDay(dv.date)}` : ""}{today && <span className="cc-today-tag">Today</span>}{dv.done && !dv.swap && <span className="cc-done-tag">Logged</span>}</span>
        {api && (
          <Menu title={`${WEEKDAY_NAME[dv.weekday]} options`} button={<Icon name="more" className="sm" />}>
            {(close) => {
              const go = (fn: () => void) => () => { close(); fn(); };
              return <>
                {dv.swap && <><MenuItem icon="list" onClick={go(onPlan)}>Show the planned session</MenuItem><MenuLine /></>}
                <MenuItem icon="run" onClick={go(addCardio)}>Add cardio</MenuItem>
                {!day.note?.trim() && <MenuItem icon="note" onClick={go(() => setNoting(true))}>Add a note for the athlete</MenuItem>}
                {day.alt === undefined
                  ? <MenuItem icon="list" hint="The athlete can pick it instead" onClick={go(() => api.optionB(week.id, dv.dayId, true))}>Add Option B</MenuItem>
                  : <MenuItem icon="x" onClick={go(() => api.optionB(week.id, dv.dayId, false))}>Remove Option B</MenuItem>}
                <MenuLine />
                <div className="cc-menu-days"><span>Move to</span><div>
                  {WEEK_ORDER.map((wd) => <button key={wd} type="button" aria-label={WEEKDAY_NAME[wd]} aria-current={wd === dv.weekday} onClick={go(() => api.moveDay(week.id, dv.dayId, wd))}>{WEEKDAY_NAME[wd].slice(0, 2)}</button>)}
                </div></div>
                <MenuItem icon="copy" onClick={go(() => api.copyDay(week.id, dv.dayId))}>Copy to the next empty day</MenuItem>
                <MenuItem icon="bin" danger onClick={go(() => api.clearDay(week.id, dv.dayId))}>Clear this day</MenuItem>
              </>;
            }}
          </Menu>
        )}
        {(dv.swap || dv.sessionRpe != null || dv.pain != null) && (
          <span className="cc-view-day-meta">
            {dv.swap && <span className="cc-alt-badge">{dv.swap === "P" ? "Did the pain alternative" : "Did Option B"}</span>}
            {[dv.sessionRpe != null && `Session RPE ${dv.sessionRpe}`, dv.pain != null && `Pain ${dv.pain}/10`].filter(Boolean).join(" · ")}
          </span>
        )}
      </div>
      {(noting || dv.note.trim()) && <Note key={String(noting)} start={noting} value={dv.note} onChange={(v) => api!.dayNote(week.id, dv.dayId, v)} onRemove={() => { setNoting(false); api!.dayNote(week.id, dv.dayId, undefined); }} />}
      {dv.cardio.map((c, i) => <Cardio key={c.id} c={c} weekId={week.id} dayId={dv.dayId} start={newCardio && i === dv.cardio.length - 1} />)}
      {dv.exercises.map((ex, i) => (
        <ExItem
          key={ex.rowId} ex={ex} at={ex.row ? { weekId: week.id, loc, exId: ex.rowId } : null} rows={day.exercises}
          editing={!!ex.row && edMain === ex.rowId} before={here?.before === ex.rowId}
          showDiff={diffs && !!prevWeek && !dv.swap} diff={dv.diff.diffs[i]} prevName={prevWeek?.name} done={dv.done}
          lastWeek={() => lastWeekLine(prevWeek, dv.weekday, day.exercises, i, athleteId, live)}
        />
      ))}
      {diffs && prevWeek && dv.diff.removed.map((r) => (
        <div key={`rm_${r.id}`} className="cc-view-ex cc-ex-removed">
          <span className="cc-removed-chip">Removed</span>
          <span className="cc-removed-name">{soft(r.name)}</span>
          <span className="cc-removed-meta">was {r.sets}×{r.reps} · {rowPresc(r)}</span>
        </div>
      ))}
      {api && !dv.swap && <AddButton on={!!here && here.before === null} onClick={() => api.add(week.id, loc)} />}
      {day.alt && !dv.swap && (
        <div className="cc-view-alt">
          <div className="cc-view-alt-head"><span className="cc-alt-badge">Option B</span>the athlete can pick this instead</div>
          <ExList weekId={week.id} loc={{ ...loc, alt: true }} rows={day.alt} editing={edAlt} drop={drop} />
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- one week --- */
export const WeekBlock = memo(function WeekBlock({ week, prevWeek, current, layout, open, editing, drop, rev }: {
  week: Week; prevWeek: Week | null; current: boolean; layout: Layout; open: boolean; editing: RowRef | null; drop: Drop | null; rev: number;
}) {
  const { api, athleteId, athleteName, live, diffs } = useProgram();
  const cols = layout === "cols";
  const [planOnly, setPlanOnly] = useState<Set<number>>(new Set());
  const [renaming, setRenaming] = useState(false);
  const [painNoting, setPainNoting] = useState(false);
  // `rev` counts what changes outside the program itself: new logs, a publish.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const days = useMemo(() => buildDays(week, live, athleteId, prevWeek, planOnly), [week, live, athleteId, prevWeek, planOnly, rev]);
  const { base, totalVol, anyLogged } = useMemo(() => computeStats(days), [days]);
  const state = weekState(athleteId, week, live);
  const changes = days.reduce((s, dv) => s + dv.diff.count, 0);
  const sync = live && api ? weekSyncStatus(athleteId, week) : null;
  const canClear = live && !!week.startDate && (loggedDatesForWeek(athleteId, week.startDate).length > 0 || sync === "synced" || sync === "stale");
  const training = week.days.filter((d) => !d.rest && d.exercises.length);
  const sets = training.reduce((s, d) => s + d.exercises.reduce((n, e) => n + e.sets, 0), 0);
  const painEd = editing && "pain" in editing.loc ? editing.exId : null;

  return (
    <div className={`cc-wk-block${current ? " cc-wk-current" : ""}${cols ? " cc-wk-block-col" : ""}${editing ? " cc-wk-editing" : ""}`} data-week={week.id}>
      <div className="cc-wk-head">
        <div className="cc-wk-id">
          <div className="cc-wk-title">
            {renaming ? (
              <input
                autoFocus className="cc-rename-input" aria-label="Week name" defaultValue={week.name} onFocus={(e) => e.target.select()}
                onBlur={(e) => { setRenaming(false); api!.renameWeek(week.id, e.target.value); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = week.name; e.currentTarget.blur(); } }}
              />
            ) : <span onDoubleClick={api ? () => setRenaming(true) : undefined}>{soft(week.name)}</span>}
            {current && <span className="cc-now-badge">On now</span>}
            {sync && <span className={`cc-sync cc-sync-${sync}`} title={SYNC_LABEL[sync].why}>{SYNC_LABEL[sync].label}</span>}
          </div>
          <div className="cc-wk-dates">
            {api ? <button type="button" className="cc-wk-when" title="Change the dates" onClick={() => api.weekDates(week.id)}>{week.startDate ? fmtRange(week.startDate) : "Pick the dates"}</button> : fmtRange(week.startDate)}
            {!(live && state === "available") && <span className={`cc-wk-status cc-st-${state}`}>{WEEK_STATE_LABEL[state]}</span>}
            <span>{training.length} days, {sets} sets</span>
            {diffs && prevWeek && changes > 0 && <span className="cc-diff-count">{changes} change{changes === 1 ? "" : "s"} vs {soft(prevWeek.name).toLowerCase()}</span>}
          </div>
        </div>
        <div className="cc-wk-metrics">
          {LIFTS.map((l) => (
            <div key={l} className="cc-wk-metric">
              <div className="cc-wk-metric-lift">{LIFT_LABEL[l]}</div>
              <div className="cc-wk-metric-row"><span>{base[l].loggedSets ? `${base[l].loggedSets}/` : ""}{base[l].planned} sets</span>{base[l].vol > 0 && <span>{tons(base[l].vol)}</span>}{base[l].e1rm > 0 && <span>e1RM {fmtKg(Math.round(base[l].e1rm * 10) / 10)}</span>}</div>
            </div>
          ))}
          <div className="cc-wk-metric cc-wk-metric-total">
            <div className="cc-wk-metric-lift">Total</div>
            <div className="cc-wk-metric-row"><span>{anyLogged ? tons(totalVol) : "—"}</span></div>
          </div>
        </div>
        <div className="cc-wk-act">
          {api && sync !== "synced" && training.length > 0 && <button type="button" className={`cc-mini${sync === "stale" ? " cc-mini-solid" : ""}`} onClick={() => api.publish(week.id)}>Publish</button>}
          {api && (
            <Menu title={`${soft(week.name)} options`} button={<Icon name="more" />}>
              {(close) => {
                const go = (fn: () => void) => () => { close(); fn(); };
                return <>
                  {(sync === "synced" || !training.length) && <MenuItem icon="share" onClick={go(() => api.publish(week.id))}>{sync === "synced" ? "Publish again" : "Publish"}</MenuItem>}
                  <MenuItem icon="copy" hint="Same, progressed, linear or deload" onClick={go(() => api.addWeeks(week.id))}>Make more weeks from this one</MenuItem>
                  <MenuItem icon="down" onClick={go(() => api.copyFrom(week.id))}>Fill from another athlete</MenuItem>
                  {week.pain === undefined
                    ? <MenuItem icon="care" hint="One extra session, for when pain is too high" onClick={go(() => api.pain(week.id, true))}>Add a pain alternative</MenuItem>
                    : <MenuItem icon="care" onClick={go(() => api.pain(week.id, false))}>Remove the pain alternative</MenuItem>}
                  <MenuLine />
                  <MenuItem icon="edit" onClick={go(() => setRenaming(true))}>Rename</MenuItem>
                  <MenuItem icon="cal" onClick={go(() => api.weekDates(week.id))}>Change the dates</MenuItem>
                  <MenuItem icon="hide" hint="Out of sight here, nothing is lost" onClick={go(() => api.hideWeek(week.id))}>Hide this week</MenuItem>
                  <MenuLine />
                  {canClear && <MenuItem icon="undo" danger onClick={go(() => api.clearLogs(week.id))}>Clear logged data</MenuItem>}
                  <MenuItem icon="bin" danger onClick={go(() => api.removeWeek(week.id))}>Delete this week</MenuItem>
                </>;
              }}
            </Menu>
          )}
          {!cols && api && <button type="button" className={`cc-more cc-wk-fold${open ? " cc-on" : ""}`} aria-expanded={open} aria-label={open ? "Hide the sessions" : "Show the sessions"} title={open ? "Hide the sessions" : "Show the sessions"} onClick={() => api.toggleWeek(week.id)}><Icon name="down" /></button>}
        </div>
      </div>

      {open && (
        <>
          {!live && <div className="cc-cell-s cc-wk-hint">{athleteName} is a demo athlete: the plan only, no logged loads.</div>}
          <div className="cc-wk-days">
            {days.map((dv) => (
              <DayCard key={dv.dayId} dv={dv} week={week} prevWeek={prevWeek} editing={editing} drop={drop} onPlan={() => setPlanOnly((s) => new Set(s).add(dv.weekday))} />
            ))}
            {week.pain && (
              <div className={`cc-view-day cc-view-pain${painEd ? " cc-day-wide" : ""}`}>
                <div className="cc-view-day-head">
                  <span className="cc-day-name">Pain alternative</span>
                  {api && (
                    <Menu title="Pain alternative options" button={<Icon name="more" className="sm" />}>
                      {(close) => <>
                        {!week.painNote?.trim() && <MenuItem icon="note" onClick={() => { close(); setPainNoting(true); }}>Add a note for the athlete</MenuItem>}
                        <MenuItem icon="bin" danger onClick={() => { close(); api.pain(week.id, false); }}>Remove</MenuItem>
                      </>}
                    </Menu>
                  )}
                  <span className="cc-view-day-meta">Any day this week, once</span>
                </div>
                {(painNoting || week.painNote?.trim()) && <Note key={String(painNoting)} start={painNoting} value={week.painNote ?? ""} onChange={(v) => api!.painNote(week.id, v)} onRemove={() => { setPainNoting(false); api!.painNote(week.id, ""); }} />}
                <ExList weekId={week.id} loc={{ pain: true }} rows={week.pain} editing={painEd} drop={drop} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
});
