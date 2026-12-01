import { useMemo, useState } from "react";
import { rpeLoadRange } from "../../lib/calc/rpeChart";
import { weekOrder, WEEKDAY_NAME, isAmrapReps, type Week, type ExRow } from "./coachProgram";

export type SuggestUpdate = { where: "day" | "alt" | "pain"; dayId?: string; exId: string; suggest: string };
type Row = SuggestUpdate & { label: string; ex: ExRow; oneRm: number; pct: number; reps: number; rpe: number; current: string };

const LIFT_NAME: Record<string, string> = { squat: "squat", bench: "bench", deadlift: "deadlift" };
const fmt = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/**
 * Builder helper: suggested loads from the RPE chart. For every RPE-prescribed
 * squat / bench / deadlift row of this week (Option B and the pain alternative
 * included) it shows the chart's % of the athlete's 1RM (from their profile) and a
 * −4% / +4% range rounded to 2.5 kg. Tick what to use → it lands in "Suggest kg".
 * Rows that already have a suggestion start unticked, so nothing is overwritten by
 * accident.
 */
export function RpeLoadsModal({ week, oneRm, athleteName, onApply, onClose }: {
  week: Week;
  oneRm: Record<string, number>;
  athleteName: string;
  onApply: (updates: SuggestUpdate[]) => void;
  onClose: () => void;
}) {
  const { rows, skipped } = useMemo(() => {
    const rows: Row[] = [];
    const skipped: string[] = [];
    const consider = (ex: ExRow, where: Row["where"], label: string, dayId?: string) => {
      if (!ex.name.trim() || ex.intensity !== "rpe" || isAmrapReps(ex.reps)) return; // only RPE rows
      if (!ex.mainLift) { skipped.push(`${ex.name} — not a squat / bench / deadlift lift`); return; }
      const rm = oneRm[ex.mainLift] ?? 0;
      if (!rm) { skipped.push(`${ex.name} — no ${LIFT_NAME[ex.mainLift]} 1RM on ${athleteName}'s profile`); return; }
      const r = rpeLoadRange(rm, ex.reps, ex.value);
      if (!r) { skipped.push(`${ex.name} — ${ex.reps} reps @ RPE ${ex.value || "?"} is off the chart (1–12 reps, RPE 6–10)`); return; }
      rows.push({ where, dayId, exId: ex.id, suggest: r.text, label, ex, oneRm: rm, pct: r.pct, reps: r.reps, rpe: r.rpe, current: (ex.suggest ?? "").trim() });
    };
    for (const wd of weekOrder(week)) {
      const d = week.days.find((x) => x.weekday === wd);
      if (!d || d.rest) continue;
      d.exercises.forEach((ex) => consider(ex, "day", WEEKDAY_NAME[wd], d.id));
      d.alt?.forEach((ex) => consider(ex, "alt", `${WEEKDAY_NAME[wd]} · Option B`, d.id));
    }
    week.pain?.forEach((ex) => consider(ex, "pain", "🩹 Pain alternative"));
    return { rows, skipped };
  }, [week, oneRm, athleteName]);

  const key = (r: Row) => `${r.where}|${r.dayId ?? ""}|${r.exId}`;
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.filter((r) => !r.current).map(key)));
  const toggle = (r: Row) => setPicked((p) => { const n = new Set(p); if (n.has(key(r))) n.delete(key(r)); else n.add(key(r)); return n; });
  const chosen = rows.filter((r) => picked.has(key(r)));

  return (
    <div className="cc-modal-scrim" onClick={onClose}>
      <div className="cc-modal" onClick={(e) => e.stopPropagation()} style={{ width: "min(94vw, 720px)", maxHeight: "90vh", overflowY: "auto" }}>
        <div className="cc-modal-title">⚡ Suggested loads from RPE · {week.name}</div>
        <div className="cc-modal-sub">
          RPE chart % × {athleteName}'s 1RM, then a range of −4% / +4%, rounded to 2.5 kg. Ticked rows go into “Suggest kg” (the athlete sees it as a hint, never a cap).
        </div>

        {rows.length === 0 ? (
          <p className="cc-cell-s" style={{ margin: "16px 0 4px" }}>No RPE-prescribed squat / bench / deadlift rows with a known 1RM in this week.</p>
        ) : (
          <div style={{ marginTop: 14, display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="cc-mini" onClick={() => setPicked(new Set(rows.map(key)))}>Tick all</button>
              <button className="cc-mini" onClick={() => setPicked(new Set())}>Untick all</button>
            </div>
            {rows.map((r) => {
              const on = picked.has(key(r));
              return (
                <label key={key(r)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 11px", border: `1px solid ${on ? "var(--accent)" : "var(--divider)"}`, borderRadius: 10, cursor: "pointer", background: on ? "color-mix(in srgb, var(--accent) 7%, transparent)" : "transparent" }}>
                  <input type="checkbox" checked={on} onChange={() => toggle(r)} />
                  <div style={{ flex: "1 1 0", minWidth: 0 }}>
                    <div style={{ font: "600 13px/1.2 var(--font-heading)", color: "var(--navy)" }}>{r.ex.name}</div>
                    <div style={{ font: "400 10.5px/1.4 var(--font-body)", color: "var(--muted)", marginTop: 2 }}>
                      {r.label} · {r.ex.sets}×{r.ex.reps} @ RPE {r.ex.value} · 1RM {fmt(r.oneRm)} kg × {fmt(r.pct)}%{r.current ? ` · now: ${r.current} kg` : ""}
                    </div>
                  </div>
                  <div style={{ font: "700 15px/1 var(--font-heading)", color: "var(--navy)", whiteSpace: "nowrap" }}>{r.suggest} kg</div>
                </label>
              );
            })}
          </div>
        )}

        {skipped.length > 0 && (
          <details style={{ marginTop: 12 }}>
            <summary className="cc-cell-s" style={{ cursor: "pointer" }}>Skipped · {skipped.length}</summary>
            <ul style={{ margin: "6px 0 0 18px", padding: 0, font: "400 11px/1.5 var(--font-body)", color: "var(--muted)" }}>
              {skipped.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          </details>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button className="cc-mini" onClick={onClose}>Cancel</button>
          <button className="cc-mini cc-mini-solid" style={{ padding: "0 16px" }} disabled={!chosen.length} onClick={() => { onApply(chosen.map(({ where, dayId, exId, suggest }) => ({ where, dayId, exId, suggest }))); onClose(); }}>
            Put {chosen.length} in the sheet
          </button>
        </div>
      </div>
    </div>
  );
}
