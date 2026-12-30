import { useEffect, useState } from "react";
import { isLoaded, teamRead } from "../../lib/data/athleteData";
import { staffPhoto } from "../../lib/data/staffPhotos";
import { Avatar } from "./Avatar";
import { refreshTeam, teamSummary, type ClientRow } from "./coachData";
import { Icon } from "./Icon";

/** Says it when the other coaches' athletes are not (all) here: without this it looks as if they did nothing. */
const noneGiven = () => teamRead.asked > 0 && !teamRead.got && !teamRead.failed;
export const teamMissing = () => teamRead.failed || noneGiven();
export function TeamWarn() {
  const [busy, setBusy] = useState(false), none = noneGiven();
  return teamMissing() ? <p className="cc-td-warn" role="status">{none ? "The database doesn't give the other coaches' athletes yet." : "The other coaches' athletes couldn't all be read."}
    <button type="button" className="cc-xbtn" disabled={busy} onClick={() => { setBusy(true); void refreshTeam(true).finally(() => setBusy(false)); }}>{busy ? "Reading…" : "Try again"}</button></p> : null;
}
/** Every group at a glance on Today: who coaches it, how it follows the program, and on a tap everyone in it. */
const FACES = 9;
const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
export function TeamBoard({ onOpen, onSeeCoach }: { onOpen: (c: ClientRow) => void; onSeeCoach: (id: string) => void }) {
  const [open, setOpen] = useState("");
  useEffect(() => { void refreshTeam(); }, []);
  const teams = teamSummary().filter((t) => t.count), shown = teams.find((t) => t.coach.id === open);
  if (!teams.length) return null;
  return (
    <section className="cc-tm" aria-label="Team">
      <h2>Team<small>Average adherence</small></h2>
      <TeamWarn />
      <div className="cc-tm-cards">
        {teams.map((t) => (
          <button type="button" key={t.coach.id} className="cc-tm-card" aria-expanded={open === t.coach.id} onClick={() => setOpen(open === t.coach.id ? "" : t.coach.id)}>
            <Avatar src={t.photo ?? staffPhoto({ code: t.coach.id, name: t.coach.name })} name={t.coach.name} size={52} />
            <span className="nm"><b>{t.coach.name.split(" ")[0]}</b><small>{t.nutrition ? "Nutrition, " : ""}{s(t.count, "athlete")}</small></span>
            <strong>{t.avgAdherence == null ? "–" : `${t.avgAdherence}%`}</strong>
            <span className="cc-bar-track"><span className="cc-bar-fill" style={{ display: "block", width: `${t.avgAdherence ?? 0}%` }} /></span>
            <span className="f">{t.members.slice(0, FACES).map((c) => <Avatar key={c.athleteId} src={c.avatar} name={c.name} size={30} />)}{t.count > FACES && <small>+{t.count - FACES}</small>}</span>
          </button>
        ))}
      </div>
      {shown && (
        <div className="cc-tm-all">
          <div className="cc-tm-top"><p><b>{shown.coach.name}</b>{[`${shown.competing} competing`, `${s(shown.dueSoon, "week")} due in 3 days`, `${shown.flagged} overdue`].join(", ")}</p><button type="button" className="cc-mini" onClick={() => onSeeCoach(shown.coach.id)}>Open in Clients</button></div>
          <div className="cc-tm-list">
            {[...shown.members].sort((a, b) => a.adherence - b.adherence || a.name.localeCompare(b.name)).map((c) => (
              <button type="button" key={c.athleteId} onClick={() => onOpen(c)}>
                <Avatar src={c.avatar} name={c.name} size={40} />
                <span className="nm"><b>{c.name}</b><small>{!isLoaded(c.athleteId) ? "Not read yet" : c.lastLogged.when ? `Last session ${c.lastLogged.when.replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase())}` : "Nothing logged yet"}</small></span>
                <strong className={isLoaded(c.athleteId) && c.adherence < 60 ? "low" : undefined}>{isLoaded(c.athleteId) ? `${c.adherence}%` : "–"}</strong>
              </button>
            ))}
          </div>
          <button type="button" className="cc-xbtn" onClick={() => setOpen("")}><Icon name="x" className="sm" />Close</button>
        </div>
      )}
    </section>
  );
}
