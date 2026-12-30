import { useState } from "react";
import { uid } from "../../../lib/nutrition/calc";
import { badDose, cleanItems, doseReady, doseText, folded, FREQUENCIES, GUIDE, guideAmount, hasItem, oddAmount, PER, shownRows, UNITS, type GuideGroup, type GuidePart, type GuideRow } from "../../../lib/nutrition/guide";
import type { GuideItem, Supplement } from "../../../lib/nutrition/types";
import { showToast } from "../../athlete/toast";
import { Icon } from "../Icon";
import { Modal } from "../ProgramModals";
import { From, NumIn, Tabs, useCoach, Waiting, type View } from "./shared";

type Part = GuidePart | "supplements";
const TITLE: Record<Part, string> = { rpe: "Training intensity", hydration: "Hydration", food: "Nutrition around the day", supplements: "Supplements" };
const SUB: Record<Part, string> = {
  rpe: "Extra carbohydrates for demanding sessions, on top of the daily target.",
  hydration: "Shown as advice, not as a target. The water button counts to the water in the daily targets.",
  food: "Fiber, and what to eat before and after training.",
  supplements: "Only what is in this list shows on the athlete's phone.",
};

/** What the coach advises next to the numbers. Everything is per athlete; what stays empty isn't shown. */
export function GuidePanel({ v }: { v: View }) {
  const [edit, setEdit] = useState<Part | null>(null), g = v.person.guide, ready = v.person.checkinOn != null;
const lines = (p: GuidePart) => shownRows(g, p, true).flatMap((x) => x.rows.map((r) => { const i = folded(g[p]![r.key], r); return `${[x.title && p === "food" ? `${x.title}, ${r.title.toLowerCase()}` : r.title, guideAmount(i, r.unit)].filter(Boolean).join(": ")}${i.hide ? " (hidden)" : ""}`; })).join("\n");
  const text = (p: Part) => (p === "supplements" ? (g.supplements ?? []).map((s) => [s.name, doseText(s)].filter(Boolean).join(", ")).join("\n") : lines(p));
  return (
    <section className="cc-panel">
      <div className="cn-h"><h2>Guidelines</h2><From who="coach" /></div>
      <p className="cn-say">Calories and macros get a recommended range of 15% either side of the daily targets by themselves.</p>
      {(Object.keys(TITLE) as Part[]).map((p) => <div key={p} className="cn-guide"><div><b>{TITLE[p]}</b><Waiting v={v} item={`guide:${p}`} /><span className="cc-cell-s n-num">{!ready ? "Loading…" : text(p) || "Not filled in"}</span></div>{!v.by && <button className="cc-xbtn" disabled={!ready} aria-label={`Edit ${TITLE[p].toLowerCase()}`} onClick={() => setEdit(p)}>Edit</button>}</div>)}
      {edit && (edit === "supplements" ? <SuppEditor v={v} onClose={() => setEdit(null)} /> : <PartEditor v={v} part={edit} onClose={() => setEdit(null)} />)}
    </section>
  );
}

function Shell({ part, dirty, ok, onSave, onClose, children }: { part: Part; dirty: boolean; ok: boolean; onSave: () => Promise<string | null>; onClose: () => void; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), leave = () => { if (!dirty || confirm("Close without saving?")) onClose(); };
  const save = async () => { setBusy(true); setErr(""); const bad = await onSave(); setBusy(false); if (bad) setErr(bad); else { showToast(`${TITLE[part]} saved, not published yet`); onClose(); } };
  return <div className="cn-wide-modal"><Modal title={TITLE[part]} sub={SUB[part]} onClose={leave}><div className="cn-form">{children}{err && <p className="cn-warn bad" role="alert">{err}</p>}</div>
    <div className="cc-modal-foot"><button className="cc-xbtn" onClick={leave}>Cancel</button><button className="cc-mini cc-mini-solid" disabled={busy || !ok || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></div></Modal></div>;
}
const Text = ({ label, value, onValue, placeholder, max = 200, list, }: { label: string; value: string; onValue: (t: string) => void; placeholder?: string; max?: number; list?: string }) => <label className="cn-num w"><span className="cn-lab">{label}</span><input className="cc-db-search" list={list} maxLength={max} placeholder={placeholder} value={value} onChange={(e) => onValue(e.target.value)} /></label>;

/** The blocks of a part: each has its own box to show or hide it. After training is one block with three limits. */
const blocksOf = (g: GuideGroup) => (g.block ? [{ key: g.title, title: g.title, hint: undefined as string | undefined, rows: g.rows }] : g.rows.map((r) => ({ key: r.key, title: g.title && r.unit === "g" && r.is ? `${g.title}, ${r.title.toLowerCase()}` : r.title, hint: r.hint, rows: [r] })));
function PartEditor({ v, part, onClose }: { v: View; part: GuidePart; onClose: () => void }) {
  const c = useCoach(), had = v.person.guide[part] ?? {}, rows = GUIDE[part].flatMap((g) => g.rows), [start] = useState<Record<string, GuideItem>>(() => Object.fromEntries(rows.filter((r) => had[r.key]).map((r) => [r.key, folded(had[r.key], r)]))), [o, setO] = useState(start);
  const set = (k: string, patch: GuideItem) => setO((x) => ({ ...x, [k]: { ...x[k], ...patch } })), show = (l: GuideRow[], on: boolean) => setO((x) => ({ ...x, ...Object.fromEntries(l.map((r) => [r.key, { ...x[r.key], hide: on ? undefined : true }])) }));
  const n = (x: number | null) => x ?? undefined, odd = (r: GuideRow) => oddAmount(o[r.key]?.from, r.unit) || oddAmount(o[r.key]?.to, r.unit), first = v.client.name.split(" ")[0];
  return (
    <Shell part={part} dirty={JSON.stringify(cleanItems(o)) !== JSON.stringify(cleanItems(had))} ok={!rows.some(odd)} onSave={() => c.saveGuide(v.userId, { [part]: cleanItems(o) })} onClose={onClose}>
      {GUIDE[part].map((g) => <div key={g.title} className="cn-grid">{g.title && !g.block && part === "food" && g.rows[0].is == null && <h3>{g.title}</h3>}{blocksOf(g).map((b) => { const hidden = b.rows.some((r) => o[r.key]?.hide), filled = b.rows.some((r) => hasItem(o[r.key])); return (
        <section key={b.key} className={`cn-gbox${hidden ? " off" : ""}`} aria-label={b.title}><div className="cn-mealhead"><b>{b.title}{b.hint && <span className="cc-cell-s">{b.hint}</span>}</b>{part !== "rpe" && <label className="cn-check cn-show"><input type="checkbox" checked={!hidden} onChange={(e) => show(b.rows, e.target.checked)} />{hidden ? "Hidden" : filled ? `${first} sees this` : "Show when filled in"}</label>}</div>
          {b.rows.map((r) => { const i = o[r.key] ?? {}, label = part === "rpe" ? "Extra carbs" : r.is && b.rows.length > 1 ? r.title : r.is ? "Minimum" : "Amount"; return <div key={r.key} className="cn-grow">
            <div className={`cn-gline g${1 + (r.is || r.one ? 0 : 1) + (r.per ? 1 : 0)}${r.anytime ? "" : " w"}`}><NumIn label={label} unit={r.unit} value={i.from ?? null} bad={oddAmount(i.from, r.unit)} onValue={(x) => set(r.key, { from: n(x) })} />
              {!r.is && !r.one && <NumIn label="Up to" unit={r.unit} value={i.to ?? null} bad={oddAmount(i.to, r.unit)} onValue={(x) => set(r.key, { to: n(x) })} />}
              {r.per && <label className="cn-num"><span className="cn-lab">Per</span><select className="cc-sel" value={i.per ?? ""} onChange={(e) => set(r.key, { per: e.target.value || undefined })}><option value="">Total</option>{PER.map((x) => <option key={x}>{x}</option>)}</select></label>}
              {!r.anytime && <Text label="When" value={i.timing ?? ""} onValue={(t) => set(r.key, { timing: t })} />}</div>
            <label className="cn-num"><span className="cn-lab">Instructions<i> the athlete reads this</i></span><textarea className="cc-db-search" rows={part === "food" && b.rows.length > 1 ? 1 : 2} maxLength={1000} value={i.note ?? ""} onChange={(e) => set(r.key, { note: e.target.value })} /></label></div>; })}
        </section>); })}</div>)}
    </Shell>
  );
}

const EXAMPLES = ["Creatine", "Caffeine", "Beta-Alanine", "Electrolytes", "Vitamin D"];
function SuppEditor({ v, onClose }: { v: View; onClose: () => void }) {
  const c = useCoach(), start = v.person.guide.supplements ?? [], [l, setL] = useState<Supplement[]>(start), set = (id: string, patch: Partial<Supplement>) => setL((x) => x.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const move = (i: number) => setL((x) => { const y = [...x]; [y[i - 1], y[i]] = [y[i], y[i - 1]]; return y; });
  const add = () => setL((x) => [...x, { id: uid(), name: "", dose: null, unit: "g", timing: "", frequency: "Every day", note: "" }]);
  const save = () => c.saveGuide(v.userId, { supplements: l.map(({ range, dose_to, ...s }) => ({ ...s, ...(range ? { range, dose: Math.min(s.dose!, dose_to!), dose_to: Math.max(s.dose!, dose_to!) } : {}), name: s.name.trim(), timing: s.timing.trim(), frequency: s.frequency.trim(), note: s.note.trim() })) });
  return (
    <Shell part="supplements" dirty={JSON.stringify(l) !== JSON.stringify(start)} ok={l.every((s) => s.name.trim() && doseReady(s))} onSave={save} onClose={onClose}>
      <datalist id="sp-names">{EXAMPLES.map((x) => <option key={x} value={x} />)}</datalist><datalist id="sp-freq">{FREQUENCIES.map((x) => <option key={x} value={x} />)}</datalist>
      {!l.length && <p className="cn-say">Nothing recommended to {v.client.name.split(" ")[0]} yet.</p>}
      {l.map((s, i) => <section key={s.id} className="cn-gbox" aria-label={s.name || `Supplement ${i + 1}`}>
        <div className="cn-mealhead"><input className="cc-db-search" autoFocus={!s.name} list="sp-names" maxLength={80} placeholder="Name of the supplement" aria-label={`Name of supplement ${i + 1}`} value={s.name} onChange={(e) => set(s.id, { name: e.target.value })} />{i > 0 && <button className="cc-more" aria-label={`Move ${s.name || "this"} up`} onClick={() => move(i)}><Icon name="up2" className="sm" /></button>}<button className="cc-more" aria-label={`Remove ${s.name || "this supplement"}`} onClick={() => setL(l.filter((x) => x.id !== s.id))}><Icon name="x" className="sm" /></button></div>
        <Tabs label={`Dosage of ${s.name || "this supplement"}`} value={s.range ? "range" : "fixed"} options={[["fixed", "Fixed dosage"], ["range", "Dosage range"]]} onPick={(k) => set(s.id, k === "range" ? { range: true } : { range: undefined, dose_to: undefined })} />
        <div className={`cn-gline supp${s.range ? " range" : ""}`}><NumIn label={s.range ? "From" : "Dosage"} value={s.dose} bad={badDose(s.dose)} onValue={(n) => set(s.id, { dose: n })} />{s.range && <NumIn label="To" value={s.dose_to ?? null} bad={badDose(s.dose_to) || (s.dose != null && s.dose === s.dose_to)} onValue={(n) => set(s.id, { dose_to: n })} />}<label className="cn-num"><span className="cn-lab">Unit</span><select className="cc-sel" value={s.unit} onChange={(e) => set(s.id, { unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label><Text label="How often" list="sp-freq" max={80} value={s.frequency} onValue={(t) => set(s.id, { frequency: t })} /><Text label="When" placeholder="With breakfast" value={s.timing} onValue={(t) => set(s.id, { timing: t })} /></div>
        <Text label="Instructions" max={500} value={s.note} onValue={(t) => set(s.id, { note: t })} /></section>)}
      <button className="cc-xbtn" style={{ justifySelf: "start" }} disabled={l.length >= 30} onClick={add}>+ Add a supplement</button>
    </Shell>
  );
}
