import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isLoaded } from "../../lib/data/athleteData";
import { Avatar } from "./Avatar";
import { refreshTeam, type ClientRow } from "./coachData";
import { Icon } from "./Icon";
import { News, type Note } from "./news";
import { usePhone } from "./phone";
import { KINDS, todayItems, type Item } from "./todayItems";

/**
 * While a coach works at a computer: what just came in on Today, as a small card in the corner. It asks for nothing and goes away by
 * itself; the thing itself stays on Today. Not on a phone (push does that there) and to be switched off in the account menu.
 */
const STAYS_MS = 9000, MOST = 3, TEAM_MS = 10 * 60_000;
const news = new News<Item>(); // outside the component: changing between Training and Nutrition starts nothing over

export function LiveNotes({ mine, everyone, head, myCoach, userId, on, onOpen }: { mine: ClientRow[]; everyone: ClientRow[]; head: boolean; myCoach: string; userId: string; on: boolean; onOpen: () => void }) {
  const phone = usePhone(), [cards, setCards] = useState<Note<Item>[]>([]), [, look] = useState(0), hold = useRef(false);
  const active = on && !phone;
  const items = active ? todayItems(mine, head, myCoach, everyone) : [];
  // After every redraw of the console: is there something that wasn't there before?
  useEffect(() => {
    if (!active) { news.forget(); return; }
    const { fresh, again } = news.take(items, [...mine, ...everyone].map((c) => c.athleteId).filter(isLoaded), userId, Date.now());
    if (fresh.length) setCards((c) => [...c, ...fresh]);
    if (again) { const t = setTimeout(() => look((n) => n + 1), again); return () => clearTimeout(t); }
  });
  // Away one by one, only while the page is looked at and the mouse is not on them.
  const first = cards[0]?.id;
  useEffect(() => {
    if (!first) return;
    let left = cards.length > MOST ? STAYS_MS + 3000 : STAYS_MS;
    const t = setInterval(() => { if (hold.current || document.visibilityState !== "visible") return; left -= 500; if (left <= 0) { clearInterval(t); setCards((c) => (c.length > MOST ? [] : c.slice(1))); } }, 500);
    return () => clearInterval(t);
  }, [first, cards.length > MOST]); // eslint-disable-line react-hooks/exhaustive-deps
  // The head coach also hears of the other coaches' athletes. Those are not followed live: looked up while someone is really working here.
  useEffect(() => {
    if (!active || !head) return;
    let last = Date.now();
    const busy = () => { if (Date.now() - last < TEAM_MS) return; last = Date.now(); void refreshTeam(); };
    window.addEventListener("pointerdown", busy); window.addEventListener("keydown", busy);
    return () => { window.removeEventListener("pointerdown", busy); window.removeEventListener("keydown", busy); };
  }, [active, head]);

  if (!active || !cards.length) return null;
  const drop = (id: string) => setCards((c) => c.filter((x) => x.id !== id)), open = () => { setCards([]); onOpen(); };
  const many = cards.length > MOST, count = (k: string) => cards.filter((x) => x.item.kind === k).length;
  return createPortal(
    <div className="cc-ln" role="status" aria-label="New on Today" onPointerEnter={() => { hold.current = true; }} onPointerLeave={() => { hold.current = false; }}>
      {many
        ? <div className="cc-ln-card"><button type="button" className="go" onClick={open}><span className="ic"><Icon name="bell" /></span><span className="t"><b>{cards.length} new on Today</b><small>{KINDS.filter((k) => count(k.kind)).map((k) => `${k.short} ${count(k.kind)}`).join(", ")}</small></span></button><button type="button" className="x" aria-label="Close" onClick={() => setCards([])}><Icon name="x" /></button></div>
        : cards.map(({ id, item }) => (
          <div key={id} className="cc-ln-card"><button type="button" className="go" onClick={open}><Avatar src={item.c.avatar} name={item.c.name} size={40} /><span className="t"><b>{item.c.name}</b><small>{KINDS.find((k) => k.kind === item.kind)!.one}</small><span>{item.text}</span></span></button><button type="button" className="x" aria-label={`Close: ${item.c.name}`} onClick={() => drop(id)}><Icon name="x" /></button></div>))}
    </div>, document.querySelector(".cc") ?? document.body);
}
