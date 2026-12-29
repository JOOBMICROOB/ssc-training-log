import { useEffect, useState } from "react";
import { viewDashboard, markExternalsSeen, subscribeDashboard } from "../../lib/data/athleteData";
import { externalsText, isNew, newWeeks, recoveryOf, weekWith, type Averages, type Externals, type Recovery } from "../../lib/program/externals";
import { coachSupabase } from "../../lib/supabase";
import { getTrackedUserId } from "./coachData";
import { fmtRange, localIso } from "./programView";

/** What the athlete says plays outside training: above the week, and week by week on their page. */

const plus = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return localIso(d); };
const useDash = (athleteId: string) => { const [, draw] = useState(0); useEffect(() => subscribeDashboard(() => draw((n) => n + 1)), []); return viewDashboard(athleteId); };

const asked = new Map<string, { at: number; got: Promise<Recovery | null> }>();
/** Sleep, stress and recovery from the daily check-in (0027). Null: nothing filled in, no Nutrition, or not reachable. */
function readRecovery(userId: string, from: string): Promise<Recovery | null> {
  const key = `${userId} ${from}`, had = asked.get(key);
  if (had && Date.now() - had.at < 600_000) return had.got;
  const rpc = coachSupabase as unknown as { rpc: (f: string, a: object) => PromiseLike<{ data: Averages[] | null; error: unknown }> };
  const got = Promise.resolve(rpc.rpc("nutri_recovery", { p_user: userId, p_from: from })).then(
    ({ data, error }) => { if (error) { asked.delete(key); return null; } return recoveryOf(data?.[0]); },
    () => { asked.delete(key); return null; },
  );
  asked.set(key, { at: Date.now(), got });
  return got;
}
function RecoveryLine({ athleteId, from, when }: { athleteId: string; from: string; when: string }) {
  const userId = getTrackedUserId(athleteId), [r, set] = useState<Recovery | null>(null);
  useEffect(() => {
    let on = true;
    set(null);
    if (userId) void readRecovery(userId, from).then((x) => { if (on) set(x); });
    return () => { on = false; };
  }, [userId, from]);
  return r && <div className="cc-ext-line cc-ext-rec"><span className="t">{r.items.map((i) => <b key={i.text} className={i.low ? "low" : undefined}>{i.text}</b>)}</span><small>Daily check-in, {when}, {r.days} day{r.days === 1 ? "" : "s"} filled in</small></div>;
}

function Report({ r, when, onSeen }: { r: Externals; when?: string; onSeen?: () => void }) {
  return (
    <div className="cc-ext-line" data-kind={r.topics.length ? "some" : "ok"}>
      <span className="t"><b>{r.topics.length ? externalsText(r) : "All normal outside training"}</b>{when && <small> {when}</small>}{r.note && <q>{r.note}</q>}</span>
      {onSeen && <button className="cc-mini" title="The athlete sees that you read it" onClick={onSeen}>Seen</button>}
    </div>
  );
}

/** Above the week in the program: that week's report, and what is new for another week. */
export function ExternalsStrip({ athleteId, weekStart, current, readOnly }: { athleteId: string; weekStart?: string; current: boolean; readOnly: boolean }) {
  const d = useDash(athleteId), m = d.externals, today = localIso(new Date()), date = current ? today : weekStart;
  const here = date ? weekWith(m, date) : null, others = newWeeks(m, d.externalsSeen, today).filter((w) => w !== here);
  const seen = (w: string) => (!readOnly && isNew(m, d.externalsSeen, w) ? () => markExternalsSeen(athleteId, [w]) : undefined);
  return (
    <div className="cc-ext" aria-label="Outside training">
      {here && <Report r={m![here]} onSeen={seen(here)} />}
      {others.map((w) => <Report key={w} r={m![w]} when={`For ${fmtRange(w)}`} onSeen={seen(w)} />)}
      {date && date <= today && <RecoveryLine athleteId={athleteId} from={current ? plus(today, -6) : date} when={current ? "last 7 days" : "this week"} />}
    </div>
  );
}

/** On the athlete's page: every week that was reported, newest first. */
export function ExternalsHistory({ athleteId, readOnly }: { athleteId: string; readOnly: boolean }) {
  const d = useDash(athleteId), m = d.externals ?? {}, [all, setAll] = useState(false), weeks = Object.keys(m).sort().reverse(), shown = all ? weeks : weeks.slice(0, 6);
  const c = d.checkin, old = c.scoresWeek ?? (c.submitted && !d.externals ? c.weekStart : null);
  return <>
    <RecoveryLine athleteId={athleteId} from={plus(localIso(new Date()), -6)} when="last 7 days" />
    {!weeks.length && <div className="cc-cell-s" style={{ marginTop: 8 }}>Nothing reported yet.</div>}
    {shown.map((w) => <Report key={w} r={m[w]} when={fmtRange(w)} onSeen={!readOnly && isNew(m, d.externalsSeen, w) ? () => markExternalsSeen(athleteId, [w]) : undefined} />)}
    {weeks.length > shown.length && <button className="cc-xbtn" style={{ marginTop: 8 }} onClick={() => setAll(true)}>All {weeks.length} weeks</button>}
    {old && <p className="cc-cell-s" style={{ marginTop: 12 }}>Last scores of the old check-in, {fmtRange(old)}: sleep {c.scores.sleep}, nutrition {c.scores.nutrition}, stress {c.scores.stress}, motivation {c.scores.motivation}, pain {c.scores.pain}, training {c.scores.training}, overall {c.scores.overall} of 10.{c.note && <> “{c.note}”</>}</p>}
  </>;
}
