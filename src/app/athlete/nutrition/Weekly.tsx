import { useMemo, useState } from "react";
import { kgText, range, signed } from "../../../lib/nutrition/calc";
import { logState, report } from "../../../lib/nutrition/insights";
import { NOTE_MAX, sendWeek, WEEKDAYS, WEEKLY_TEXT, weeklyOf, type Weekly } from "../../../lib/nutrition/weekly";
import { checkinStatus } from "./checkin";
import { dayFacts, dayName, shortDate, useNutri } from "./state";
import { Sheet, SheetHead, Tile, Topics } from "./ui";
import { TOPICS, type Topic } from "../../../lib/program/externals";

/** The weekly check-in of Nutrition (weekly.ts). Nothing shows until the coach chose a day. */
const useWeekly = () => { const n = useNutri(); return n.checkinOn ? weeklyOf(n.guide.checkin, n.settings.weeks, n.today) : null; };
const line = (w: Weekly, today: string) => (w.state === "done" ? `Next: ${shortDate(w.next)}` : w.state === "today" ? "Look back on 7 days" : w.state === "overdue" ? `Since ${dayName(w.due, today) === "Yesterday" ? "yesterday" : shortDate(w.due)}` : `Next: ${shortDate(w.due)}`);
const Row = ({ w, today, onOpen, box }: { w: Weekly; today: string; onOpen: () => void; box?: boolean }) => <button className={`n-row${box ? " box nu-check" : ""} nu-weekly ${w.state}`} style={box ? undefined : { padding: "4px 0" }} onClick={onOpen}><Tile n={w.state === "done" ? "check" : "cal"} tone={w.state === "done" ? "green" : w.state === "overdue" ? "coral" : "violet"} /><span className="t"><b>Nutrition check-in</b><span className="n-s">{line(w, today)}</span></span><span className="nu-state">{WEEKLY_TEXT[w.state]}</span></button>;

/** In the diary only on the days it asks something. */
export function WeeklyRow() {
  const n = useNutri(), w = useWeekly(), [open, setOpen] = useState(false);
  if (!w || (w.state !== "today" && w.state !== "overdue" && !open)) return null;
  return <><Row box w={w} today={n.today} onOpen={() => setOpen(true)} />{open && <WeeklySheet w={w} onClose={() => setOpen(false)} />}</>;
}
export function WeeklyCard() {
  const n = useNutri(), w = useWeekly(), [open, setOpen] = useState(false);
  return w && <section className="nu-meal c-violet" aria-label="Nutrition check-in"><Row w={w} today={n.today} onOpen={() => setOpen(true)} />{open && <WeeklySheet w={w} onClose={() => setOpen(false)} />}</section>;
}

function WeeklySheet({ w: now, onClose }: { w: Weekly; onClose: () => void }) {
  const n = useNutri(), [w] = useState(now), [note, setNote] = useState(w.note ?? ""), [topics, setTopics] = useState<Topic[]>(w.topics ?? []), open = w.state === "today" || w.state === "overdue", had = w.state === "done";
  const days = range(w.from, w.to), r = useMemo(() => report(n.data, w.from, w.to, n.today), [n.data, w.from]);
  const daily = days.filter((d) => checkinStatus(true, n.data.days.get(d)?.checkin ?? {}, n.guide.checkin?.off).state !== "none").length, food = days.filter((d) => logState(n.data.totals.get(d), dayFacts(n, d).target) === "full").length, weighs = n.data.weights.filter((x) => x.date >= w.from && x.date <= w.to).length;
  const facts: [string, string, string][] = [["Daily check-ins", `${daily} of 7`, "care"], ["Days logged", `${food} of 7`, "food"], ["Weigh-ins", String(weighs), "scale"], ["Average weight", r.weight == null ? "—" : `${kgText(r.weight)} kg${r.weightChange == null ? "" : `, ${signed(r.weightChange)}`}`, "chart"]];
  return (
    <Sheet label="Nutrition check-in" onClose={onClose}>{(close) => <>
      <SheetHead title="Nutrition check-in" sub={`${shortDate(w.from)} to ${shortDate(w.to)}`} onClose={() => close()} />
      {!open && !had ? <p className="n-lead">Your coach expects this check-in on {shortDate(w.due)}. Until then you only fill in your daily check-ins.</p> : <>
        <div className="nu-week4 n-num">{facts.map(([k, v]) => <div key={k}><span className="n-s">{k}</span><b>{v}</b></div>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); close(() => { n.store.setSettings({ weeks: sendWeek(n.settings.weeks, w.due, { topics, note }, had ? w.at : undefined) }); n.say(had ? "Check-in updated" : "Sent to your coach"); }); }}>
          <span className="n-label">Did anything get in the way?</span>
          <Topics names={TOPICS.map((t) => t.name)} picked={TOPICS.filter((t) => topics.includes(t.key)).map((t) => t.name)} onPick={(l) => setTopics(TOPICS.filter((t) => l.includes(t.name)).map((t) => t.key))} label="Did anything get in the way?" />
          <input className="n-field" maxLength={NOTE_MAX} autoComplete="off" aria-label="Want to say more?" placeholder="Want to say more?" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="n-btn" style={{ marginTop: 14 }} disabled={had && note.trim() === (w.note ?? "") && topics.join() === (w.topics ?? []).join()}>{had ? "Save changes" : topics.length || note.trim() ? "Send to my coach" : "It went as planned"}</button>
        </form>
      </>}
      <p className="n-s" style={{ marginTop: 12, textAlign: "center" }}>Your coach set {WEEKDAYS[w.day]} as your check-in day.</p>
    </>}</Sheet>
  );
}
