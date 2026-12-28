import { exName } from "../../lib/program/exerciseNames";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { getSharedPrograms, peekProgram, startWeekday, RPE_MODE_LABEL, WEEKDAY_NAME, type Day, type ExRow, type Mesocycle, type Program, type ProgressOpts, type RpeMode, type Week } from "./coachProgram";
import { getClients } from "./coachData";
import { intensityStep, rampable } from "./programOps";
import { FAMILIES, changesBetween, evenly, familyOf, isDeload, progress, setBlockRpe, usualRpe, type Family, type Locked, type OneRms, type Pick, type Scope } from "./progression";
import { fmtDay, localIso } from "./programView";
import { soft } from "../athlete/softText";

/** The program page's dialogs: everything that needs more than a click. */

export function Modal({ title, sub, onClose, children }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="cc-modal-scrim" onClick={onClose}>
      <div className="cc-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="cc-modal-title">{title}</div>
        {sub && <div className="cc-modal-sub">{sub}</div>}
        {children}
      </div>
    </div>
  );
}

/** A question with a few full-width answers; the first one is the usual choice. */
export function ChoiceModal<T extends string>({ title, sub, choices, onPick, onClose }: { title: string; sub: ReactNode; choices: [T, string, string][]; onPick: (v: T) => void; onClose: () => void }) {
  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      <div className="cc-choices">
        {choices.map(([v, label, hint], i) => (
          <button key={v} className={i === 0 ? "cc-choice-main" : undefined} onClick={() => onPick(v)}><b>{label}</b><span>{hint}</span></button>
        ))}
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}
export const RpeScopeModal = ({ name, mode, onPick, onClose }: { name: string; mode: RpeMode; onPick: (v: "session" | "block" | "always") => void; onClose: () => void }) => (
  <ChoiceModal
    title={`Athlete logs RPE: ${RPE_MODE_LABEL[mode].toLowerCase()}`} sub={`Where should this count for ${exName(name) || "this exercise"}?`} onPick={onPick} onClose={onClose}
    choices={[["session", "Only this session", "Just this one exercise on this day."], ["block", "This whole block", "Every time it appears in this block."], ["always", "Always", "Saved as the default for this exercise, in any block."]]}
  />
);
export const PublishModal = ({ athleteName, dates, onPick, onClose }: { athleteName: string; dates: string[]; onPick: (v: "upcoming" | "all") => void; onClose: () => void }) => (
  <ChoiceModal
    title="This week already has logged sessions" onPick={onPick} onClose={onClose}
    sub={`${athleteName} already trained on ${dates.map((d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })).join(", ")}. Logged data is never deleted.`}
    choices={[["upcoming", "Update the days still to come", "Recommended. What is already logged stays exactly as it was done."], ["all", "Overwrite the whole week", "The new plan goes on every day. Logged numbers are kept, but sessions already done are re-arranged to fit the new plan."]]}
  />
);

/* ------------------------------------------- progress a week, or the whole block --- */
const SCOPES: [Scope, string][] = [
  ["week", "Only this week"],
  ["later", "This week and the ones after it"],
  ["build", "Build up from this week, a step more each week"],
];
/** Any amount, any lifts, any weeks. The list below shows exactly what will change before it does. */
export function ProgressModal({ program, meso, week, tab: first, oneRm, locked, athleteName, onApply, onClose }: {
  program: Program; meso: Mesocycle; week: Week; tab: "step" | "weeks"; oneRm: OneRms; locked: Locked; athleteName: string; onApply: (next: Program, n: number) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState(first);
  const [what, setWhat] = useState<"rpe" | "pct" | "kg">("rpe");
  const [amount, setAmount] = useState({ rpe: 1, pct: 3, kg: 2.5 });
  const [scope, setScope] = useState<Scope>("week");
  const [families, setFamilies] = useState<Family[]>(FAMILIES.map(([f]) => f));
  const weeks = tab === "step" && scope === "week" ? [week] : meso.weeks;
  const rows = weeks.flatMap((w) => w.days.flatMap((d) => d.exercises));
  const schemes = [...new Set(rows.map((r) => r.scheme).filter(Boolean))];
  const [off, setOff] = useState<string[]>([]); // types of set left out
  const [deloads, setDeloads] = useState(true);
  const pick = useMemo<Pick>(() => ({ families, ...(off.length ? { schemes: schemes.filter((x) => !off.includes(x)) } : {}) }), [families, off, schemes.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rpe, setRpe] = useState<string[]>(() => meso.weeks.map((w) => usualRpe(w)));
  const spread = () => {
    const n = (s: string) => parseFloat(s.replace(",", "."));
    const use = meso.weeks.map((_, i) => i).filter((i) => !(deloads && isDeload(meso.weeks[i])));
    const a = n(rpe[use[0]] ?? ""), b = n(rpe[use[use.length - 1]] ?? "");
    if (!isFinite(a) || !isFinite(b)) return;
    const v = evenly(a, b, use.length);
    setRpe((old) => old.map((x, i) => (use.includes(i) ? String(v[use.indexOf(i)]) : x)));
  };
  const next = useMemo(() => (tab === "step"
    ? progress(program, week.id, { step: { [what]: amount[what] }, pick, scope, skipDeloads: deloads }, oneRm, locked)
    // A week still on its own usual RPE is left alone, so mixed weeks aren't flattened by opening this.
    : setBlockRpe(program, meso.id, rpe.map((v, i) => { const x = parseFloat(v.replace(",", ".")); return v.trim() === usualRpe(meso.weeks[i]) || !(x >= 1 && x <= 10) || (deloads && isDeload(meso.weeks[i])) ? null : v.trim(); }), pick, oneRm, locked)
  ), [tab, program, week.id, meso, what, amount, pick, scope, deloads, rpe, oneRm]); // eslint-disable-line react-hooks/exhaustive-deps
  const changes = useMemo(() => changesBetween(program, next), [program, next]);
  const by = { rpe: 0.5, pct: 1, kg: 2.5 }[what];
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const present = FAMILIES.filter(([f]) => rows.some((r) => familyOf(r) === f));
  const names = soft(week.name).toLowerCase();
  const manyWeeks = tab === "weeks" || scope !== "week";

  return (
    <Modal title={tab === "step" ? `Progress ${names}` : `RPE for ${soft(meso.name)}`} onClose={onClose}>
      <div className="cc-copy-seg cc-seg-main">
        <button aria-current={tab === "step"} onClick={() => setTab("step")}>One step</button>
        <button aria-current={tab === "weeks"} onClick={() => setTab("weeks")}>RPE per week</button>
      </div>
      {tab === "step" ? <>
        <div className="cc-seg-row">
          <div className="cc-copy-seg">{([["rpe", "RPE"], ["pct", "Load in %"], ["kg", "Load in kg"]] as const).map(([v, text]) => <button key={v} aria-current={what === v} onClick={() => setWhat(v)}>{text}</button>)}</div>
          <div className="cc-stepper">
            <button aria-label="Less" onClick={() => setAmount({ ...amount, [what]: amount[what] - by })}>−</button>
            <output>{amount[what] > 0 ? "+" : amount[what] < 0 ? "−" : ""}{Math.abs(amount[what])}{what === "pct" ? "%" : what === "kg" ? " kg" : ""}</output>
            <button aria-label="More" onClick={() => setAmount({ ...amount, [what]: amount[what] + by })}>+</button>
          </div>
        </div>
        {meso.weeks[meso.weeks.length - 1].id !== week.id && <select className="cc-in cc-prog-scope" aria-label="Which weeks" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>{SCOPES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>}
      </> : <>
        <div className="cc-rpe-weeks">
          {meso.weeks.map((w, i) => (
            <label key={w.id}><span>{soft(w.name)}</span><input className="cc-in" inputMode="decimal" placeholder="–" disabled={deloads && isDeload(w)} value={rpe[i]} onFocus={(e) => e.target.select()} onChange={(e) => setRpe(rpe.map((x, k) => (k === i ? e.target.value : x)))} /></label>
          ))}
        </div>
        <button className="cc-xbtn cc-rpe-even" onClick={spread}>Fill evenly from first to last</button>
      </>}
      <div className="cc-checks" role="group" aria-label="Which exercises">
        {present.map(([f, text]) => <button key={f} aria-pressed={families.includes(f)} onClick={() => setFamilies(toggle(families, f))}>{text}</button>)}
      </div>
      {schemes.length > 1 && (
        <div className="cc-checks" role="group" aria-label="Which types of set">
          {schemes.map((x) => <button key={x} aria-pressed={!off.includes(x)} onClick={() => setOff(toggle(off, x))}>{x}</button>)}
        </div>
      )}
      {meso.weeks.some(isDeload) && (tab === "weeks" || scope !== "week") && <label className="cc-check-line"><input type="checkbox" checked={deloads} onChange={(e) => setDeloads(e.target.checked)} />Leave deload weeks as they are</label>}
      <div className="cc-changes" aria-live="polite">
        {changes.length ? changes.slice(0, 80).map((c, i) => (
          <div key={i}><span><b>{exName(c.name)}</b><small>{manyWeeks ? `${soft(c.week)}, ` : ""}{WEEKDAY_NAME[c.weekday]}</small></span><span>{c.from} → <b>{c.to}</b></span></div>
        )) : <p>Nothing changes with these choices.</p>}
        {changes.length > 80 && <p>and {changes.length - 80} more</p>}
      </div>
      <p className="cc-modal-help">Sessions {athleteName} already logged stay as they are. Loads round to 2.5 kg, an RPE stops at 10.</p>
      <div className="cc-modal-foot">
        <button className="cc-xbtn" onClick={onClose}>Cancel</button>
        <button className="cc-mini cc-mini-solid" disabled={!changes.length} onClick={() => onApply(next, changes.length)}>{changes.length ? `Change ${changes.length} exercise${changes.length === 1 ? "" : "s"}` : "Change"}</button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------- more weeks from one --- */
export type AddWeeksChoice = { kind: "same" | "progress" | "linear" | "deload"; n: number; opts: ProgressOpts };
export function AddWeeksModal({ weekName, onAdd, onClose }: { weekName: string; onAdd: (c: AddWeeksChoice) => void; onClose: () => void }) {
  const [kind, setKind] = useState<AddWeeksChoice["kind"]>("progress");
  const [n, setN] = useState(4);
  const [rpeDelta, setRpeDelta] = useState(1);
  const [loadPct, setLoadPct] = useState(2);
  const [fixedDelta, setFixedDelta] = useState(0);
  const [compoundsOnly, setCompoundsOnly] = useState(false);
  const seg = <T,>(label: string, list: [T, string][], value: T, set: (v: T) => void) => (
    <div className="cc-seg-row"><span>{label}</span><div className="cc-copy-seg">{list.map(([v, text]) => <button key={text} aria-current={value === v} onClick={() => set(v)}>{text}</button>)}</div></div>
  );
  return (
    <Modal title={`Make more weeks from ${weekName}`} sub="They are added at the end of the block, each on the next free week." onClose={onClose}>
      <div className="cc-copy-seg cc-seg-main">
        {([["progress", "Progressed"], ["same", "Identical"], ["linear", "Linear ramp"], ["deload", "Deload"]] as const).map(([k, text]) => <button key={k} aria-current={kind === k} onClick={() => setKind(k)}>{text}</button>)}
      </div>
      <p className="cc-modal-help">{{
        progress: "Every new week goes up a little from the one before it.",
        same: "Exact copies of this week.",
        linear: "Identical weeks with auto-ramp switched on: type the end RPE or load in the last week and the weeks between fill in evenly.",
        deload: "One week with a set less on everything after the first exercise of each day, and 1 RPE lower.",
      }[kind]}</p>
      {kind !== "deload" && seg("How many weeks", [1, 2, 3, 4, 5, 6].map((x) => [x, String(x)] as [number, string]), n, setN)}
      {kind === "progress" && <>
        {seg("RPE, per week", [[0, "Hold"], [0.5, "+0.5"], [1, "+1"]], rpeDelta, setRpeDelta)}
        {seg("% of 1RM, per week", [[0, "Hold"], [2, "+2%"], [3, "+3%"]], loadPct, setLoadPct)}
        {seg("Fixed load, per week", [[0, "Hold"], [2.5, "+2.5 kg"], [5, "+5 kg"]], fixedDelta, setFixedDelta)}
        {seg("Apply to", [[false, "All exercises"], [true, "Compounds only"]], compoundsOnly, setCompoundsOnly)}
      </>}
      <div className="cc-modal-foot">
        <button className="cc-xbtn" onClick={onClose}>Cancel</button>
        <button className="cc-mini cc-mini-solid" onClick={() => onAdd({ kind, n: kind === "deload" ? 1 : n, opts: kind === "progress" ? { rpeDelta, loadPct, fixedDelta, compoundsOnly } : {} })}>
          {kind === "deload" ? "Add a deload week" : `Add ${n} week${n === 1 ? "" : "s"}`}
        </button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ shared blocks --- */
export function LibraryModal({ onImport, onClose }: { onImport: (m: Mesocycle) => void; onClose: () => void }) {
  const list = getSharedPrograms();
  return (
    <Modal title="Shared blocks" sub="Blocks other coaches shared. Importing adds a copy to this athlete." onClose={onClose}>
      <div className="cc-lib">
        {list.map((sp) => (
          <div key={sp.id}><div><b>{soft(sp.name)}</b><span>{sp.weeks} weeks, by {sp.author}</span></div><button className="cc-mini" onClick={() => onImport(sp.mesocycle)}>Import</button></div>
        ))}
        {!list.length && <p className="cc-modal-help">Nothing shared yet.</p>}
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

/* --------------------------------------------------------------- week dates --- */
export function WeekDatesModal({ week, onPick, onClose }: { week: Week; onPick: (iso: string) => void; onClose: () => void }) {
  const start = startWeekday(week);
  return (
    <Modal title={`Dates of ${soft(week.name).toLowerCase()}`} sub={start == null ? "Pick any day: the week starts there." : `Starts on ${WEEKDAY_NAME[start]} ${fmtDay(week.startDate!)}. Pick another day to move it.`} onClose={onClose}>
      <div className="cc-dates">
        <MiniCalendar startDate={week.startDate} trainingWeekdays={week.days.filter((d) => !d.rest && d.exercises.length).map((d) => d.weekday)} onPick={onPick} />
        <input type="date" className="cc-in" aria-label="Start date" value={week.startDate ?? ""} onChange={(e) => e.target.value && onPick(e.target.value)} />
      </div>
      <div className="cc-modal-foot"><button className="cc-mini cc-mini-solid" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

/* --------------------------------------------- copy a week from another athlete --- */
export function CopyWeekModal({ currentAthleteId, weekName, onCopy, onClose }: { currentAthleteId: string; weekName: string; onCopy: (days: Day[]) => void; onClose: () => void }) {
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
          label: `${soft(m.name)}, ${soft(w.name).toLowerCase()}`,
          days: w.days,
          ex: w.days.reduce((a, d) => a + (d.rest ? 0 : d.exercises.length), 0),
        })),
    );
  }, [src]);
  const [weekKey, setWeekKey] = useState(() => weeks[0]?.key ?? "");
  const chosen = weeks.find((w) => w.key === weekKey) ?? weeks[0];

  return (
    <Modal title={`Fill ${weekName} from another athlete`} sub="Takes over the exercises, sets and RPEs. The week keeps its own name and dates." onClose={onClose}>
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
              This replaces every day that is in {weekName} now.
            </p>
            <div className="cc-modal-foot">
              <button className="cc-xbtn" onClick={onClose}>Cancel</button>
              <button className="cc-mini cc-mini-solid" disabled={!chosen} onClick={() => chosen && onCopy(chosen.days)}>Fill {weekName}</button>
            </div>
          </>
        )}
    </Modal>
  );
}

/* ------------------------------------------ one exercise, the whole block --- */
// One home for block-wide edits of a single exercise: a linear ramp of its number
// across every week (RPE / %1RM / load / seconds / backoff), and a "push this
// exercise to every later week" so a tweak carries forward.
export function BlockModal({ ex, weekNames, curWeekIndex, onRamp, onPushLater, onClose }: {
  ex: ExRow;
  weekNames: string[];
  curWeekIndex: number;
  onRamp: (from: number, to: number) => void;
  onPushLater: () => void;
  onClose: () => void;
}) {
  const t = ex.intensity;
  const canRamp = rampable(t);
  const step = intensityStep(t);
  const unit = t === "rpe" ? "RPE" : t === "percent" || t === "backoff" ? "%" : t === "fixed" || t === "load" ? "kg" : t === "seconds" ? "s" : "";
  const label = (v: number) => (t === "rpe" ? `RPE ${v}` : t === "percent" || t === "backoff" ? `${v}%` : t === "fixed" || t === "load" ? `${v} kg` : t === "seconds" ? `${v} s` : String(v));
  const cur = parseFloat(String(ex.value).replace(",", "."));
  const base = isFinite(cur) ? cur : t === "rpe" ? 7 : t === "percent" ? 70 : 0;
  const [from, setFrom] = useState(base);
  const [to, setTo] = useState(t === "rpe" ? Math.min(10, base + 2) : t === "percent" ? Math.min(100, base + 10) : base + (t === "fixed" || t === "load" ? 10 : 0));
  const n = weekNames.length;
  const round = (x: number) => Math.round(x / step) * step;
  const valAt = (i: number) => (n <= 1 ? from : round(from + ((to - from) * i) / (n - 1)));
  const isLast = curWeekIndex >= n - 1;
  return (
    <Modal title={`${exName(ex.name) || "This exercise"} in other weeks`} onClose={onClose}>

        {canRamp ? (
          <>
            <div className="cc-side-k" style={{ marginTop: 16 }}>Even steps from {weekNames[0]?.toLowerCase()} to {weekNames[n - 1]?.toLowerCase()}</div>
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
              Rounded to {step}{unit ? ` ${unit}` : ""}.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
              <button className="cc-mini cc-mini-solid" onClick={() => onRamp(from, to)}>Ramp {n} week{n === 1 ? "" : "s"}</button>
            </div>
          </>
        ) : (
          <p style={{ font: "400 13px/1.5 var(--font-body)", color: "var(--muted)", margin: "14px 0 0" }}>
            There is no single number to ramp here, but you can still copy the exercise to every later week.
          </p>
        )}

        <div className="cc-side-k" style={{ marginTop: 26 }}>Same in every week to come</div>
        <p style={{ font: "400 13px/1.4 var(--font-body)", color: "var(--muted)", margin: "6px 0 10px" }}>
          Puts this exercise, exactly as it is now, in the same spot of every week after {weekNames[curWeekIndex]?.toLowerCase() ?? "this one"}.
        </p>
        <button className="cc-mini" style={{ width: "100%" }} disabled={isLast} onClick={onPushLater}>
          {isLast ? "This is the last week of the block" : `Copy to all weeks after ${weekNames[curWeekIndex]?.toLowerCase() ?? ""}`}
        </button>

    </Modal>
  );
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
    </div>
  );
}
