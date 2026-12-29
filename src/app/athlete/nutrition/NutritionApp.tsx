import { useEffect, useRef, useState } from "react";
import { localIso } from "../../../lib/nutrition/calc";
import { openOwn } from "../../../lib/nutrition/own";
import { hydrateFromServer } from "../../../lib/data/athleteData";
import { icon, type IconName } from "../icons";
import { screenIn } from "../motion";
import { wirePullToRefresh } from "../pullToRefresh";
import { Meals } from "./Meals";
import { CoachSheet, SettingsSheet, Welcome } from "./More";
import { NutriProvider, useNutriState } from "./state";
import { Today } from "./Today";
import { Trends } from "./Trends";
import { I, UndoBar } from "./ui";
import { Weight } from "./Weight";
import "./nutrition.css";

type Page = "today" | "weight" | "trends" | "meals";
const NAV: [Page, IconName, string][] = [["today", "food", "Diary"], ["weight", "scale", "Weight"], ["trends", "chart", "Trends"], ["meals", "book", "Meals"]];
const KEY = "ssc.nutrition.page";
const restore = (): Page => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as { page: Page; date: string } | null; if (s?.date === localIso() && NAV.some(([p]) => p === s.page)) return s.page; } catch { /* first time */ } return "today"; };

/** The Nutrition module: its own pages and menu inside the same phone frame as Training. */
export default function NutritionApp({ athleteId, userId, onSwitch }: { athleteId: string; userId: string; onSwitch?: () => void }) {
  const own = openOwn(userId), { nutri, undo, clearUndo } = useNutriState(own, athleteId, userId), { store } = own;
  const [page, setPage] = useState<Page>(restore), [date, setDate] = useState(nutri.today), [coach, setCoach] = useState(false), [settings, setSettings] = useState(false), view = useRef<HTMLDivElement>(null), lastToday = useRef(nutri.today);
  useEffect(() => { void store.sync(); void own.foods.sync(); }, [store]); // coming back to the module
  useEffect(() => { if (lastToday.current !== nutri.today) { if (date === lastToday.current) setDate(nutri.today); lastToday.current = nutri.today; } }, [nutri.today]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ page, date: localIso() })); } catch { /* fine */ } if (view.current) { view.current.scrollTop = 0; screenIn(view.current); } }, [page]);
  const started = !!nutri.settings.startedAt, ready = store.loaded && (store.synced || store.state === "offline" || started);
  useEffect(() => (view.current ? wirePullToRefresh(view.current, async () => { await Promise.allSettled([store.sync(), own.foods.sync(true), hydrateFromServer(athleteId)]); }) : undefined), [ready && started, store]);
  const unread = store.all("nutri_notes").some((m) => !m.deleted && !m.from_athlete && !m.seen_at);
  return (
    <NutriProvider value={nutri}>
      <div className="n-stage"><div className="n-host"><div className="n">
        <div className="n-bar"><div className="n-bar-l">{onSwitch
          ? <button type="button" className="n-flip green" aria-label="Open Training" onClick={onSwitch}><i className="em" /><I n="swap" /></button>
          : <button type="button" className="n-flip green" aria-label="Diary" onClick={() => { setPage("today"); setDate(nutri.today); }}><i className="em" /></button>}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>{store.state === "offline" && <span className="n-s" role="status">Offline{store.waiting ? `, ${store.waiting} to send` : ""}</span>}
            {started && <button className="n-round" style={{ position: "relative" }} aria-label={unread ? "Plan and coach, new message" : "Plan and coach"} onClick={() => setCoach(true)}><I n="note" />{unread && <span className="n-dot" style={{ position: "absolute", top: 9, right: 9, background: "var(--n-accent)" }} />}</button>}
            <button className="n-round" aria-label="Settings" onClick={() => setSettings(true)}><I n="gear" /></button></div></div>
        {!ready ? <div className="n-view" />
          : !started ? <Welcome onStart={() => store.setSettings({ startedAt: new Date().toISOString() })} />
          : <div className="n-view" ref={view} data-scroll="">
            {page === "today" && <Today date={date} setDate={setDate} onCoach={() => setCoach(true)} onWeight={() => setPage("weight")} />}
            {page === "weight" && <Weight />}
            {page === "trends" && <Trends onDay={(d) => { setDate(d); setPage("today"); }} />}
            {page === "meals" && <Meals date={date} />}
          </div>}
      </div></div>
        <div className={`n-skel${ready ? " gone" : ""}`} aria-hidden={ready} role="status" aria-label="Loading your diary"><i style={{ height: 48 }} /><i style={{ height: 30, width: "50%" }} /><i style={{ height: 140, borderRadius: 30 }} />{[0, 1, 2].map((k) => <i key={k} style={{ height: 58 }} />)}</div>
      </div>
      <nav className="n-nav" aria-label="Nutrition menu">{NAV.map(([p, ic, label]) => <button key={p} type="button" className={p === page ? "on" : ""} aria-label={label} aria-current={p === page ? "page" : undefined} onClick={() => { if (p === "today" && page === "today") setDate(nutri.today); setPage(p); }} dangerouslySetInnerHTML={{ __html: icon(ic) }} />)}</nav>
      {coach && <CoachSheet onClose={() => setCoach(false)} />}
      {settings && <SettingsSheet onlyModule={!onSwitch} onClose={() => setSettings(false)} />}
      <UndoBar u={undo} onGone={clearUndo} />
    </NutriProvider>
  );
}
