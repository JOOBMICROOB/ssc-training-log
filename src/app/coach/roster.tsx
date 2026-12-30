import { useState } from "react";
import { flushPendingSync, hasPendingSync, hydrateAthletes, hydrateAthletesReadonly, isLoaded, releaseAthlete } from "../../lib/data/athleteData";
import { lookBeforeMove, moveAthlete, type ProgramSum } from "../../lib/auth/coachAuth";
import { staffPhoto } from "../../lib/data/staffPhotos";
import { showToast } from "../athlete/toast";
import { Avatar } from "./Avatar";
import { COACHES, forgetCoach, getAthleteUserId, getClients, getCoachUserId, setAthleteDisabled, type ClientRow } from "./coachData";
import { saveProgramsNow } from "./coachProgramSync";
import { Modal } from "./ProgramModals";

/**
 * Who is on a coach's list. Archive = off this coach's list only: the athlete notices nothing, nothing is removed, and the
 * console stops reading them. Move = another coach's athlete from now on (0028).
 */
const first = (c: ClientRow) => c.name.split(" ")[0];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function archive(c: ClientRow) {
  setAthleteDisabled(c.athleteId, true);
  releaseAthlete(c.athleteId);
  showToast(`${first(c)} is archived. You find them under Clients, Archive.`, 5000);
}
/** Read first, then back on the list: nobody appears as an empty profile. */
export async function restore(c: ClientRow): Promise<void> {
  const userId = getAthleteUserId(c.athleteId);
  if (userId) await (c.owned || c.shared ? hydrateAthletes([{ athleteId: c.athleteId, userId }]) : hydrateAthletesReadonly([{ athleteId: c.athleteId, userId, aside: true }]));
  if (!isLoaded(c.athleteId)) { releaseAthlete(c.athleteId); showToast(`${first(c)} couldn't be read. Try again in a moment.`, 5000); return; }
  setAthleteDisabled(c.athleteId, false);
  showToast(`${first(c)} is active again`);
}

/** What was typed goes to the cloud first: after the move this account may not write there any more. */
async function allSaved(): Promise<boolean> {
  if (!(await saveProgramsNow())) return false;
  flushPendingSync();
  for (let i = 0; i < 30 && hasPendingSync(); i++) await wait(200);
  return !hasPendingSync();
}

export function MoveModal({ c, onDone, onClose }: { c: ClientRow; onDone: (athleteId: string) => Promise<unknown> | void; onClose: () => void }) {
  const others = COACHES.filter((x) => c.onlyHere || x.id !== c.coachId);
  const [to, setTo] = useState(c.onlyHere ? c.coachId : others.length === 1 ? others[0].id : ""), [busy, setBusy] = useState(false), [bad, setBad] = useState("");
  const [both, setBoth] = useState<{ old: ProgramSum; new: ProgramSum } | null>(null), [keep, setKeep] = useState(true);
  const coach = COACHES.find((x) => x.id === to);
  const from = c.onlyHere ? c.realCoach : c.coachId;
  const go = async () => {
    const athlete = getAthleteUserId(c.athleteId), target = getCoachUserId(to);
    if (!coach || !athlete || !target) return;
    setBusy(true); setBad("");
    const stop = (why: string) => { setBusy(false); setBad(why); };
    if (!(await allSaved())) return stop("Not everything is saved yet. Try again in a moment.");
    // Both write a program for this athlete: the coach sees them and chooses, the console never guesses.
    const now = await lookBeforeMove(athlete, target).catch(() => "There is no connection. Try again in a moment.");
    if (typeof now === "string") return stop(now);
    if (!both && now.old.weeks && now.new.weeks) { setBoth(now); setKeep(true); setBusy(false); return; }
    const r = await moveAthlete(athlete, target, both ? keep : now.new.weeks > 0).catch(() => ({ ok: false, error: "There is no connection. Try again in a moment." }));
    if (!r.ok) { setBusy(false); setBad(r.error ?? "That didn't work."); return; }
    forgetCoach(c.athleteId);
    releaseAthlete(c.athleteId);
    onClose();
    showToast(`${c.name} is with ${coach.name.split(" ")[0]} now`, 5000);
    await onDone(c.athleteId);
  };
  return (
    <Modal title={`Move ${c.name}`} sub={`The new coach writes the program and gets the messages. Logs, PRs, program and login stay exactly as they are.`} onClose={onClose}>
      <div className="cc-move" role="radiogroup" aria-label="New coach">
        {others.map((x) => <button key={x.id} type="button" role="radio" aria-checked={to === x.id} onClick={() => { setTo(x.id); setBoth(null); }}><Avatar src={staffPhoto({ code: x.id, name: x.name })} name={x.name} size={40} /><b>{x.name}</b></button>)}
      </div>
      {both && coach && <div className="cc-move cc-move-which" role="radiogroup" aria-label="Which program">
        <p>Both coaches have a program for {first(c)}. Which one goes on? The other one is kept.</p>
        {([[true, `${coach.name.split(" ")[0]}'s program`, both.new], [false, `The program of ${COACHES.find((x) => x.id === from)?.name.split(" ")[0] ?? "the coach until now"}`, both.old]] as const).map(([k, name, p]) => (
          <button key={name} type="button" role="radio" aria-checked={keep === k} onClick={() => setKeep(k)}><b>{name}<small>{[`${p.weeks} ${p.weeks === 1 ? "week" : "weeks"} with training`, p.last && `last one from ${day(Date.parse(p.last))}`, p.at && `changed ${day(Date.parse(p.at))}`].filter(Boolean).join(", ")}</small></b></button>))}
      </div>}
      {bad && <p className="cc-move-bad" role="alert">{bad}</p>}
      <div className="cc-modal-foot">
        <button type="button" className="cc-xbtn" onClick={onClose}>Cancel</button>
        <button type="button" className="cc-mini cc-mini-solid" disabled={!coach || busy} onClick={() => void go()}>{busy ? "Moving…" : coach ? `Move to ${coach.name.split(" ")[0]}` : "Choose a coach"}</button>
      </div>
    </Modal>
  );
}

/** Both, as plain buttons: under an athlete in Clients and on their profile. */
export function RosterButtons({ c, head, onMoved }: { c: ClientRow; head: boolean; onMoved: (athleteId: string) => Promise<unknown> | void }) {
  const [moving, setMoving] = useState(false);
  return <>
    <div className="cc-roster-btns">
      {(c.owned || head) && <button type="button" className="cc-mini" onClick={() => setMoving(true)}>Move to another coach</button>}
      <button type="button" className="cc-mini" onClick={() => archive(c)}>Archive</button>
    </div>
    {moving && <MoveModal c={c} onDone={onMoved} onClose={() => setMoving(false)} />}
  </>;
}

export const archived = () => getClients(undefined, { includeDisabled: true }).filter((c) => c.disabled).sort((a, b) => a.name.localeCompare(b.name));
const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export function ArchiveList() {
  const [busy, setBusy] = useState(""), list = archived();
  if (!list.length) return <p className="cc-placeholder">Nobody is archived.</p>;
  return <>
    <p className="cc-arch-why">They keep their account, logs and program. They are only gone from your Today, Clients, Weeks and search, and they are no longer loaded.</p>
    {list.map((c) => (
      <div key={c.athleteId} className="cc-arch-row">
        <Avatar src={c.avatar} name={c.name} size={44} />
        <span><b>{c.name}</b><small>{[c.disabledAt ? `Archived ${day(c.disabledAt)}` : "Archived", !c.owned && !c.shared && `coach ${COACHES.find((x) => x.id === c.coachId)?.name.split(" ")[0] ?? ""}`, isLoaded(c.athleteId) && c.lastLogged.when && `last session ${c.lastLogged.when.replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase())}`].filter(Boolean).join(", ")}</small></span>
        <button type="button" className="cc-mini" disabled={!!busy} onClick={() => { setBusy(c.athleteId); void restore(c).finally(() => setBusy("")); }}>{busy === c.athleteId ? "Reading…" : "Make active"}</button>
      </div>
    ))}
  </>;
}
