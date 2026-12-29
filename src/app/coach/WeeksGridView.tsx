import { useEffect, useMemo, useRef, useState } from "react";
import { type ClientRow } from "./coachData";
import { plannedWeeks, yearMondays, monthOf, weekDetailFor, weekLabel, type Coverage } from "./coachPlanning";
import { mondayOf } from "./coachProgram";
import { Avatar } from "./Avatar";
import { NotesPopup } from "./NotesPopup";
import { soft } from "../athlete/softText";
import { Icon } from "./Icon";
import { usePhone } from "./phone";

const CHECKS_KEY = "ssc.coach.weekChecks";
const loadChecks = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(CHECKS_KEY) || "[]")); } catch { return new Set(); } };
const saveChecks = (s: Set<string>) => { try { localStorage.setItem(CHECKS_KEY, JSON.stringify([...s])); } catch { /* ignore */ } };

/** Square style for a planned week: solid, or a half square for a part-week. */
function cellFill(state: "filled" | "avail" | "draft", coverage: Coverage, now: boolean): import("react").CSSProperties {
  const fill = state === "filled" ? "var(--good)" : state === "avail" ? "var(--navy)" : "color-mix(in srgb, var(--accent) 32%, transparent)";
  const border = state === "draft" ? "1.5px dashed var(--accent-700)" : `1px solid ${fill}`;
  const bg =
    coverage === "full"
      ? fill
      : coverage === "start"
        ? `linear-gradient(90deg, transparent 0 50%, ${fill} 50% 100%)` // week starts mid-week → right half
        : `linear-gradient(90deg, ${fill} 0 50%, transparent 50% 100%)`; // week ends mid-week → left half
  return {
    width: 14,
    height: 14,
    borderRadius: 4,
    background: bg,
    border,
    display: "inline-block",
    boxSizing: "border-box",
    cursor: "pointer",
    // The week in progress right now stands out with an amber ring — it's the one being filled in.
    ...(now ? { boxShadow: "0 0 0 2px var(--bg, #fff), 0 0 0 3.5px var(--accent-700)" } : {}),
  };
}

/** Multi-line hover text for a week cell — status + per-session breakdown. */
function hoverText(
  name: string,
  athleteId: string,
  mon: string,
  mesoName: string,
  weekName: string,
  state: "filled" | "avail" | "draft",
  coverage: Coverage,
  isNow: boolean,
): string {
  const st = state === "filled" ? "filled in" : state === "avail" ? "available — not logged yet" : "draft — not sent";
  const lines = [`${name} · ${mesoName} · ${weekName}${isNow ? "  (THIS WEEK)" : ""}`, st];
  if (coverage !== "full") lines.push("part-week");
  const d = weekDetailFor(athleteId, mon);
  if (d) {
    if (d.firstTrainingDay) lines.push(`First training day: ${d.firstTrainingDay}`);
    lines.push(`Sessions logged: ${d.loggedSessions}/${d.totalSessions}`);
    for (const s of d.sessions) {
      const mark = s.state === "logged" ? "✓" : s.state === "started" ? "◐" : "·";
      lines.push(`  ${mark} ${s.dayName} — ${s.title} (${s.loggedSets}/${s.totalSets})`);
    }
  }
  lines.push("— click for full detail —");
  return lines.join("\n");
}

/**
 * Year-at-a-glance planner: every athlete stacked as a row, every Monday of the
 * year as a column. A cell is ticked when that athlete has a week written whose
 * start lands on that Monday — solid for published, outline for a draft — so the
 * coach can see in one look who is programmed how far ahead, and where the gaps
 * are. Reads the same written weeks as the Block Plan and the Client Board.
 */
export function WeeksGridView({
  roster,
  onOpenProgram,
  onSelect,
}: {
  roster: ClientRow[];
  onOpenProgram: (athleteId: string) => void;
  onSelect: (athleteId: string) => void;
}) {
  const phone = usePhone();
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [detail, setDetail] = useState<{ athleteId: string; name: string; monday: string } | null>(null);
  const [notesFor, setNotesFor] = useState<{ athleteId: string; name: string } | null>(null);
  const [checked, setChecked] = useState<Set<string>>(() => loadChecks());

  const toggleCheck = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      saveChecks(next);
      return next;
    });
  const clearChecks = () => { setChecked(new Set()); saveChecks(new Set()); };

  // Weeks is program-planning, so it's scoped to THIS coach's own + shared
  // athletes only — never other coaches' rosters.
  const rows: ClientRow[] = roster;
  // The first weeks of next year too, so December still shows what is planned ahead.
  const mondays = useMemo(() => [...yearMondays(year), ...yearMondays(year + 1).slice(0, 8)], [year]);
  const thisMonday = mondayOf(
    (() => {
      const n = new Date();
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
    })(),
  );

  // Per-athlete planned-week map, computed once.
  const plans = useMemo(() => {
    const m = new Map<string, ReturnType<typeof plannedWeeks>>();
    rows.forEach((r) => m.set(r.athleteId, plannedWeeks(r.athleteId)));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, rows.length]);

  const totalPlanned = rows.reduce((s, r) => s + (plans.get(r.athleteId)?.size ?? 0), 0);
  const covered = rows.filter((r) => (plans.get(r.athleteId)?.size ?? 0) > 0).length;

  const NAME_W = phone ? 178 : 236;
  const COL_W = phone ? 36 : 24;
  // Open on this week (a month of history to its left) instead of on 1 January.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const now = mondays.indexOf(thisMonday);
    if (scroller.current && now >= 0) scroller.current.scrollLeft = Math.max(0, (now - (phone ? 1 : 4)) * COL_W);
  }, [mondays, thisMonday, COL_W, phone]);

  const template = `${NAME_W}px repeat(${mondays.length}, ${COL_W}px)`;

  return (
    <div className="cc-page">
      <div className="cc-head-row">
        <div>
          <h1>Weeks</h1>
          <p className="cc-sub">Every athlete against every week of the year (Monday start). Solid is published, dashed is a draft still to send.</p>
        </div>
        <div className="cc-stats">
          <Stat k="Athletes covered" v={`${covered}/${rows.length}`} />
          <Stat k="Weeks written" v={totalPlanned} />
        </div>
      </div>

      <div className="cc-chips">
        <button className="cc-chip" aria-label="Previous year" onClick={() => setYear((y) => y - 1)}>◂</button>
        <button className="cc-chip" aria-current>{year}</button>
        <button className="cc-chip" aria-label="Next year" onClick={() => setYear((y) => y + 1)}>▸</button>
        {checked.size > 0 && (
          <button className="cc-chip" title="Uncheck all selected athletes" onClick={clearChecks} style={{ borderColor: "var(--accent-700)", color: "var(--accent-700)" }}>
            ✕ Clear checks ({checked.size})
          </button>
        )}
        <span style={{ flex: 1 }} />
        <span className="cc-yg-legend"><i className="cc-yg-filled" /> filled in</span>
        <span className="cc-yg-legend"><i className="cc-yg-avail" /> available</span>
        <span className="cc-yg-legend"><i className="cc-yg-draft" /> draft</span>
        <span className="cc-yg-legend"><i className="cc-yg-now" /> this week</span>
      </div>

      <div ref={scroller} className="cc-grid-scroll" style={{ marginTop: 18 }}>
        <div className="cc-yggrid" style={{ gridTemplateColumns: template }}>
          {/* header: month + day */}
          <div className="cc-yg-corner">Athlete</div>
          {mondays.map((mon, i) => {
            const prev = i > 0 ? monthOf(mondays[i - 1]) : "";
            const mo = monthOf(mon);
            const day = new Date(`${mon}T00:00:00`).getDate();
            const isNow = mon === thisMonday;
            return (
              <div key={mon} className={`cc-yg-head${isNow ? " cc-yg-head-now" : ""}`}>
                <span className="cc-yg-mo">{mo !== prev ? mo : ""}</span>
                <span className="cc-yg-day">{day}</span>
              </div>
            );
          })}

          {/* athlete rows */}
          {rows.map((r) => {
            const plan = plans.get(r.athleteId);
            return (
              <div key={r.athleteId} className="cc-yg-rowline" style={{ display: "contents" }}>
                <div className="cc-yg-name" style={{ display: "flex", alignItems: "center", gap: 6, cursor: "default" }}>
                  <button
                    className="cc-yg-check"
                    onClick={() => toggleCheck(r.athleteId)}
                    title={checked.has(r.athleteId) ? "Uncheck" : "Check for this work session"}
                    style={{ flex: "0 0 auto", width: 18, height: 18, borderRadius: 5, cursor: "pointer",
                      border: `1.5px solid ${checked.has(r.athleteId) ? "var(--good, #4f9d69)" : "rgba(29,31,32,.3)"}`,
                      background: checked.has(r.athleteId) ? "var(--good, #4f9d69)" : "transparent",
                      color: "#fff", font: "600 13px/1 var(--font-heading)", display: "grid", placeItems: "center" }}
                  >{checked.has(r.athleteId) ? "✓" : ""}</button>
                  <button
                    title="Open programme"
                    onClick={() => { onSelect(r.athleteId); onOpenProgram(r.athleteId); }}
                    style={{ flex: "1 1 0", minWidth: 0, display: "flex", alignItems: "center", gap: 8, border: "none", background: "transparent", cursor: "pointer", padding: 0, textAlign: "left" }}
                  >
                    {!phone && <Avatar src={r.avatar} name={r.name} size={26} />}
                    <span className="cc-yg-nametxt">{r.name}</span>
                  </button>
                  {phone ? <button className="cc-ico" aria-label={`Notes for ${r.name}`} onClick={() => setNotesFor({ athleteId: r.athleteId, name: r.name })}><Icon name="note" className="sm" /></button> : <button
                    title="Notes"
                    onClick={() => setNotesFor({ athleteId: r.athleteId, name: r.name })}
                    style={{ flex: "0 0 auto", width: 24, height: 24, borderRadius: 7, cursor: "pointer", border: "1px solid var(--divider)", background: "transparent", display: "grid", placeItems: "center", fontSize: 14 }}
                  >🗒️</button>}
                </div>
                {mondays.map((mon) => {
                  const w = plan?.get(mon);
                  const isNow = mon === thisMonday;
                  const state = w ? (!w.published ? "draft" : w.filled ? "filled" : "avail") : null;
                  return (
                    <div key={mon} className={`cc-yg-cell${isNow ? " cc-yg-cell-now" : ""}`} onClick={phone && w ? () => setDetail({ athleteId: r.athleteId, name: r.name, monday: mon }) : undefined}>
                      {w && state && (
                        <span
                          style={cellFill(state, w.coverage, isNow)}
                          title={hoverText(r.name, r.athleteId, mon, w.mesoName, w.weekName, state, w.coverage, isNow)}
                          onClick={() => setDetail({ athleteId: r.athleteId, name: r.name, monday: mon })}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      {rows.length === 0 && <p className="cc-sub" style={{ marginTop: 18 }}>No athletes on this list yet.</p>}

      {detail && (
        <WeekDetailModal
          athleteId={detail.athleteId}
          name={detail.name}
          monday={detail.monday}
          onClose={() => setDetail(null)}
          onOpen={() => { onSelect(detail.athleteId); onOpenProgram(detail.athleteId); setDetail(null); }}
        />
      )}

      {notesFor && (
        <NotesPopup athleteId={notesFor.athleteId} athleteName={notesFor.name} onClose={() => setNotesFor(null)} />
      )}
    </div>
  );
}

/** Full-detail card for a single week: every session, logged vs to-fill. */
function WeekDetailModal({
  athleteId,
  name,
  monday,
  onClose,
  onOpen,
}: {
  athleteId: string;
  name: string;
  monday: string;
  onClose: () => void;
  onOpen: () => void;
}) {
  const d = weekDetailFor(athleteId, monday);
  return (
    <div
      onClick={onClose} className="cc-wkd-shade"
      style={{ position: "fixed", inset: 0, background: "rgba(10,20,30,0.44)", display: "grid", placeItems: "center", zIndex: 60, padding: 20 }}
    >
      <div
        onClick={(e) => e.stopPropagation()} className="cc-wkd"
        style={{ width: "min(420px, 94vw)", background: "var(--card, #fff)", borderRadius: 16, padding: 20, boxShadow: "0 24px 60px rgba(0,0,0,0.28)" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <div style={{ font: "600 16px/1.2 var(--font-head, inherit)" }}>{name}</div>
            <div className="cc-sub" style={{ marginTop: 2 }}>
              Week of {weekLabel(monday)}
              {d ? `, ${soft(d.mesoName)}, ${soft(d.weekName).toLowerCase()}` : ""}
            </div>
          </div>
          <button className="cc-wk-del" title="Close" onClick={onClose}>×</button>
        </div>

        {!d ? (
          <p className="cc-sub" style={{ marginTop: 14 }}>No training written for this week.</p>
        ) : (
          <>
            <div style={{ display: "flex", gap: 14, margin: "14px 0 10px", flexWrap: "wrap" }}>
              <Badge k="Sessions logged" v={`${d.loggedSessions}/${d.totalSessions}`} />
              {d.firstTrainingDay && <Badge k="First training day" v={d.firstTrainingDay} />}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {d.sessions.map((s) => {
                const tone = s.state === "logged" ? "var(--good)" : s.state === "started" ? "var(--accent-700)" : "var(--muted)";
                return (
                  <div key={s.date} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, background: "color-mix(in srgb, var(--divider) 40%, transparent)" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 8, background: tone, flex: "0 0 auto" }} />
                    <span style={{ font: "600 13px/1 var(--font-body)", minWidth: 34 }}>{s.dayName}</span>
                    <span style={{ flex: 1, font: "500 13.5px/1.3 var(--font-body)" }}>{s.title}</span>
                    <span style={{ font: "600 13px/1 var(--font-body)", color: tone }}>
                      {s.state === "logged" ? "logged" : s.state === "started" ? "started" : "to fill"} · {s.loggedSets}/{s.totalSets}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <button className="cc-mini cc-mini-solid" style={{ marginTop: 16, width: "100%", padding: "11px 16px", fontSize: 13.5 }} onClick={onOpen}>
          Open programme →
        </button>
      </div>
    </div>
  );
}

function Badge({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div style={{ font: "600 12.5px/1 var(--font-body)", color: "var(--muted)" }}>{k}</div>
      <div style={{ font: "600 14px/1.2 var(--font-body)", marginTop: 3 }}>{v}</div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string | number }) {
  return (
    <div className="cc-stat cc-corner" style={{ position: "relative" }}>
      <i />
      <div className="cc-stat-k">{k}</div>
      <div className="cc-stat-v">{v}</div>
    </div>
  );
}
