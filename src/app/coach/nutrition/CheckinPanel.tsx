import { useMemo, useState } from "react";
import { addDays, fineText, kcalText, kgText, range, weekStart } from "../../../lib/nutrition/calc";
import { report } from "../../../lib/nutrition/insights";
import { oddSweat, sweat } from "../../../lib/nutrition/sweat";
import type { CheckinField, Endurance, SweatTest } from "../../../lib/nutrition/types";
import { activityName, answerText, ASKED, averageText, CHECKIN, GROUPS, needsWhy, whyKey } from "../../athlete/nutrition/checkin";
import { MONDAY_FIRST, WEEKDAYS, WEEKLY_TEXT, weeklyOf, weekText } from "../../../lib/nutrition/weekly";
import { showToast } from "../../athlete/toast";
import { Icon } from "../Icon";
import { Modal } from "../ProgramModals";
import { From, day, today as now, useCoach, type View } from "./shared";

/** The daily check-in: the coach's switch, and what the athlete filled in, week by week. */
export function CheckinPanel({ v }: { v: View }) {
  const c = useCoach(), today = now(), so = v.side.startsOn, p = v.person, [back, setBack] = useState(0), [busy, setBusy] = useState(false), [all, setAll] = useState(false), [ask, setAsk] = useState(false), off = p.guide.checkin?.off ?? [];
  const from = addDays(weekStart(today, so), -7 * back), days = range(from, addDays(from, 6)), first = v.client.name.split(" ")[0];
  const avg = useMemo(() => report(v.data, days[0], days[6], today).checkin, [v, from]), of = (d: string) => p.days.get(d)?.checkin ?? {};
  const fields = (Object.keys(CHECKIN) as CheckinField[]).filter((f) => days.some((d) => of(d)[f] != null)), missed = days.filter((d) => of(d).supp_note), told = days.flatMap((d) => (Object.keys(CHECKIN) as CheckinField[]).filter((f) => of(d)[whyKey(f)]).map((f) => ({ d, f, x: +of(d)[f]!, text: of(d)[whyKey(f)]! })));
  const sessions = [...p.sessions].sort((a, b) => b.date.localeCompare(a.date) || +b.sort - +a.sort), runs = sessions.filter((s): s is Endurance => s.kind === "endurance" && s.date >= days[0] && s.date <= days[6]), tests = sessions.filter((s): s is SweatTest => s.kind === "sweat");
  const flip = async () => { const on = !p.checkinOn; setBusy(true); const bad = await c.setCheckin(v.userId, on); setBusy(false); showToast(bad ?? `Check-ins ${on ? "on" : "off"}, not published yet`); };
  return (
    <section className="cn-card">
      <div className="cn-between"><div className="cn-h"><h2>Check-in</h2><From who="athlete" />{["checkin_on", "guide:checkin"].some((k) => k in v.live.drafts) && !v.by && <span className="cn-tag cn-waits">Not published</span>}</div>
        <label className="cn-switch"><span>{p.checkinOn == null ? "Loading…" : p.checkinOn ? "On for this athlete" : "Off for this athlete"}</span><input type="checkbox" role="switch" aria-label={`Daily check-in for ${v.client.name}`} checked={!!p.checkinOn} disabled={busy || p.checkinOn == null || !!v.by} onChange={() => void flip()} /><i aria-hidden="true" /></label></div>
      {p.checkinOn && <div className="cn-between"><span className="cc-cell-s">{off.length ? `${ASKED.length - off.length} of ${ASKED.length} questions asked` : "All questions asked"}</span>{!v.by && <button className="cc-xbtn" onClick={() => setAsk(true)}>Choose questions</button>}</div>}
      {p.checkinOn && <WeeklyDay v={v} />}
      {ask && <Questions v={v} off={off} onClose={(msg) => { setAsk(false); if (msg) showToast(msg); }} />}
      {p.checkinOn === false && v.live.checkinOn === false && <p className="cn-info">{first} can't fill in a daily check-in, endurance session or sweat test now. {v.by ? `Only ${v.by} can turn this on.` : "Only a coach can turn this on."}{sessions.length || [...p.days.values()].some((d) => Object.keys(d.checkin ?? {}).length) ? " What was filled in before stays." : ""}</p>}
      <div className="cn-between cn-nav"><div className="cn-step"><button className="cc-more" aria-label="Week before" onClick={() => setBack(back + 1)}><Icon name="back" className="sm" /></button><b>{back === 0 ? "This week" : back === 1 ? "Last week" : `${day(days[0])} – ${day(days[6])}`}</b><button className="cc-more" aria-label="Week after" disabled={!back} onClick={() => setBack(back - 1)}><Icon name="go" className="sm" /></button></div><span className="cc-cell-s">1 to 5 as the athlete felt it. Not a medical check.</span></div>
      {!fields.length ? <p className="cn-say">Nothing filled in this week.</p> : <div className="cn-scroll"><table className="cn-table cn-checkin n-num"><thead><tr><th />{days.map((d) => <th key={d}>{day(d, { weekday: "short" })}</th>)}<th>Average</th></tr></thead><tbody>
        {fields.map((f) => <tr key={f}><td>{CHECKIN[f].short ?? CHECKIN[f].name}{CHECKIN[f].unit && <span className="cn-unit"> {CHECKIN[f].unit}</span>}</td>{days.map((d) => { const x = of(d)[f]; return <td key={d} className={x == null ? "none" : needsWhy(f, +x) ? "low" : ""} title={x != null && CHECKIN[f].scale ? CHECKIN[f].scale![+x - 1] : undefined}>{x == null ? "·" : answerText(f, +x)}</td>; })}<td><b>{avg[f] == null ? "—" : averageText(f, avg[f]!)}</b></td></tr>)}
      </tbody></table></div>}
      {told.length > 0 && <div className="cn-supp"><b className="cn-k">In {first}'s own words</b>{told.map((t) => <p key={t.d + t.f} className="cn-say"><span className="cn-unit">{day(t.d, { weekday: "short" })}, {(CHECKIN[t.f].short ?? CHECKIN[t.f].name).toLowerCase()} {t.f === "sleep_hours" ? `${fineText(t.x)} h` : `${t.x}/5`}</span> {t.text}</p>)}</div>}
      {missed.length > 0 && <div className="cn-supp"><b className="cn-k">About supplements</b>{missed.map((d) => <p key={d} className="cn-say"><span className="cn-unit">{day(d, { weekday: "short" })}</span> {of(d).supp_note}</p>)}</div>}

      {runs.length > 0 && <div className="cn-checks"><b className="cn-k">Endurance training</b><div className="cn-scroll"><table className="cn-table n-num"><thead><tr><th>Session</th><th>Duration</th><th>Speed</th><th>Heart rate</th><th>Energy, est.</th></tr></thead><tbody>
        {runs.map((r) => <tr key={r.id}><td>{activityName(r.activity)}<span className="cc-cell-s">{day(r.date, { weekday: "short", day: "numeric", month: "short" })}</span></td><td><b>{fineText(+r.minutes)} min</b></td><td>{r.speed_kmh == null ? "—" : `${fineText(+r.speed_kmh)} km/h`}</td><td>{r.heart_rate == null ? "—" : `${Math.round(+r.heart_rate)} bpm`}</td><td>{r.kcal == null ? "—" : `${kcalText(+r.kcal)} kcal`}</td></tr>)}</tbody></table></div></div>}

      {tests.length > 0 && <div className="cn-checks"><b className="cn-k">Sweat tests</b><span className="cc-cell-s"> All tests, newest first. Estimates: food and toilet visits count along on the scale.</span><div className="cn-scroll"><table className="cn-table n-num"><thead><tr><th>Training</th><th>Before</th><th>After</th><th>Fluid</th><th>Change</th><th>% weight</th><th>Est. sweat loss</th></tr></thead><tbody>
        {(all ? tests : tests.slice(0, 5)).map((t) => { const r = sweat(+t.kg_before, +t.kg_after, +t.fluid_ml)!; return <tr key={t.id}><td>{t.training === "strength" ? "Strength" : "Endurance"}<span className="cc-cell-s">{day(t.date, { weekday: "short", day: "numeric", month: "short" })}</span></td><td>{kgText(+t.kg_before)}</td><td>{kgText(+t.kg_after)}</td><td>{kcalText(+t.fluid_ml)} ml</td><td>{r.change > 0 ? "−" : r.change < 0 ? "+" : ""}{kgText(Math.abs(r.change), 2)} kg</td><td>{r.pct > 0 ? "−" : r.pct < 0 ? "+" : ""}{kgText(Math.abs(r.pct))}%</td><td><b>{r.loss < 0 ? "−" : ""}{kgText(Math.abs(r.loss), 2)} L</b>{oddSweat(r) && <span className="cc-cell-s">unusual, check it</span>}</td></tr>; })}</tbody></table></div>{tests.length > 5 && <button className="cn-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${tests.length}`}</button>}</div>}
    </section>
  );
}

/** The weekly check-in: which weekday, and whether it came in. */
function WeeklyDay({ v }: { v: View }) {
  const c = useCoach(), today = now(), g = v.person.guide.checkin, w = weeklyOf(v.live.guide.checkin, v.person.settings.weeks, today), [busy, setBusy] = useState(false), tone = w?.state === "overdue" ? " mid" : w?.state === "done" ? " fine" : "";
  const pick = async (x: string) => { const day = x === "" ? null : +x; setBusy(true); const bad = await c.saveGuide(v.userId, { checkin: { ...g, day, since: today } }); setBusy(false); showToast(bad ?? `${day == null ? "No nutrition check-in" : `Nutrition check-in on ${WEEKDAYS[day]}`}, not published yet`); };
  const sent = Object.entries(v.person.settings.weeks ?? {}).filter(([, s]) => s.note || s.topics?.length).sort(([a], [b]) => b.localeCompare(a)).slice(0, 4);
  return <div className="cn-weekly"><div className="cn-between"><label className="cn-day"><span>Nutrition check-in day</span><select className="cc-sel" disabled={busy || !!v.by || v.person.checkinOn == null} value={g?.day ?? ""} onChange={(e) => void pick(e.target.value)}><option value="">None</option>{MONDAY_FIRST.map((d) => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}</select></label>
    {w && <span className={`cn-flag${tone}`}>{WEEKLY_TEXT[w.state]}{w.state === "done" ? `, next ${day(w.next, { weekday: "short", day: "numeric", month: "short" })}` : `, ${day(w.due, { weekday: "short", day: "numeric", month: "short" })}`}</span>}</div>
    {w && <p className="cc-cell-s">Looks back on {day(w.from, { weekday: "short", day: "numeric", month: "short" })} to {day(w.to, { weekday: "short", day: "numeric", month: "short" })}. Apart from the weekly check-in of Training.</p>}
    {sent.map(([d, s]) => <p key={d} className="cn-say"><span className="cn-unit">{day(d)}</span> {weekText(s)}</p>)}</div>;
}

/** What the athlete wrote about a week: the one coming up first. */
export function WeekNotes({ v }: { v: View }) {
  const today = now(), week = weekStart(today, v.side.startsOn), [all, setAll] = useState(false), first = v.client.name.split(" ")[0];
  const list = v.person.notes.filter((n) => n.week).sort((a, b) => b.week!.localeCompare(a.week!)), live = list.filter((n) => n.week! >= week), old = list.filter((n) => n.week! < week);
  const One = ({ n }: { n: (typeof list)[number] }) => <div className="cn-plan"><b>{n.week === week ? "This week" : n.week === addDays(week, 7) ? "Next week" : "Week"}, from {day(n.week!, { weekday: "short", day: "numeric", month: "short" })}</b><p className="cn-say">{n.text}</p><p className="cc-cell-s">Sent {day(n.created_at.slice(0, 10))}</p></div>;
  return (
    <section className="cc-panel">
      <div className="cn-h"><h2>Notes for the week</h2><From who="athlete" /></div>
      {live.map((n) => <One key={n.id} n={n} />)}
      {!live.length && <p className="cn-say">{first} hasn't written anything about this week or the next.</p>}
      {old.length > 0 && <><button className="cn-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide earlier weeks" : `Earlier weeks (${old.length})`}</button>{all && old.map((n) => <One key={n.id} n={n} />)}</>}
    </section>
  );
}

/** Which questions this athlete gets. The status on the phone counts over these. */
function Questions({ v, off, onClose }: { v: View; off: CheckinField[]; onClose: (msg?: string) => void }) {
  const c = useCoach(), [no, setNo] = useState<CheckinField[]>(off), [busy, setBusy] = useState(false), [err, setErr] = useState(""), first = v.client.name.split(" ")[0];
  const save = async () => { setBusy(true); const bad = await c.saveGuide(v.userId, { checkin: { ...v.person.guide.checkin, off: no.filter((f) => ASKED.includes(f)) } }); setBusy(false); if (bad) setErr(bad); else onClose("Questions saved, not published yet"); };
  return (
    <Modal title="Check-in questions" sub={`What ${v.client.name} is asked every day. Answers given before stay.`} onClose={() => onClose()}>
      <div className="cn-form cn-ask">{GROUPS.map((g) => <fieldset key={g.title}><legend>{g.title}</legend>{g.fields.map((f) => <label key={f} className="cn-check"><input type="checkbox" checked={!no.includes(f)} onChange={(e) => setNo(e.target.checked ? no.filter((x) => x !== f) : [...no, f])} />{CHECKIN[f].name}</label>)}</fieldset>)}</div>
      {no.length >= ASKED.length && <p className="cn-info">With no questions left, {first} sees the check-in as unavailable.</p>}{err && <p className="cn-warn bad" role="alert">{err}</p>}
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={() => onClose()}>Cancel</button><button className="cc-mini cc-mini-solid" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></div>
    </Modal>
  );
}
