import { T } from "../../../lib/i18n";
import { useState } from "react";
import { changesIn, reportProblem, VALUES, valuesOf, type Values } from "../../../lib/nutrition/reports";
import type { Food } from "../../../lib/nutrition/types";
import { useNutri } from "./state";
import { I, Num, Sheet, SheetHead } from "./ui";

const sent = new Set<string>(); // reported while the app is open
export const wasReported = (id: string) => sent.has(id);

/** The label says something else: the athlete fills in what it says, a coach decides (0035). */
export function ReportFood({ food, onClose }: { food: Food; onClose: () => void }) {
  const { foods } = useNutri(), was = valuesOf(food);
  const [v, setV] = useState<Values>(was), [note, setNote] = useState(""), [more, setMore] = useState(false), [busy, setBusy] = useState(false), [bad, setBad] = useState("");
  const changed = new Set<string>(changesIn(was, v).map((c) => c.k));
  return (
    <Sheet label={T("Report wrong values")} onClose={onClose}>{(close) => <>
      <SheetHead title={T("Values not right?")} sub={[food.name, food.brand].filter(Boolean).join(" · ")} onClose={() => close()} />
      <p className="n-s" style={{ margin: "10px 0 0" }}>{T`Change what is different on the label, per 100 ${food.unit}. A coach checks it before it changes for everyone.`}</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); if (busy) return;
        const no = reportProblem(food, v, note); if (no) { setBad(no); return; }
        setBad(""); setBusy(true); const failed = await foods.report(food, v, note); setBusy(false);
        if (failed) setBad(failed); else { sent.add(food.id); close(); }
      }}>
        <div className="nu-grid nu-report">{VALUES.slice(0, more ? 8 : 4).map(([k, label, unit]) => <div key={k} className={changed.has(k) ? "ch" : ""}><Num label={label} unit={unit} value={v[k] ?? null} onValue={(n) => setV((o) => ({ ...o, [k]: n }))} />{changed.has(k) && <small className="n-s">{was[k] == null ? T("Was empty") : T`Was ${String(was[k]).replace(".", ",")}`}</small>}</div>)}</div>
        {!more && <button type="button" className="n-link" onClick={() => setMore(true)}>{T("More: saturated fat, sugar, fiber, salt")}</button>}
        <label className="n-label" htmlFor="rf-note">{T("Note, if you like")}</label><input id="rf-note" className="n-field" placeholder={T("New recipe on the pack")} value={note} maxLength={500} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
        {bad && <p className="nu-warn" role="alert">{bad}</p>}
        <button className="n-btn" style={{ marginTop: 16 }} disabled={busy}>{busy ? T("Sending…") : T("Send to Coach")}</button>
      </form>
    </>}</Sheet>
  );
}
/** The small way in, at the end of the sheet of a product. */
export const ReportLink = ({ food, onOpen }: { food: Food; onOpen: () => void }) => (wasReported(food.id) ? <p className="nu-flag done" role="status"><I n="check" sm />{T("Reported, a coach will check it")}</p> : <button type="button" className="nu-flag" onClick={onOpen}><I n="flag" sm />{T("Values not right?")}</button>);
