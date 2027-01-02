import { T } from "../../../lib/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { localIso } from "../../../lib/nutrition/calc";
import { openOwn } from "../../../lib/nutrition/own";
import { hydrateFromServer } from "../../../lib/data/athleteData";
import { pageOut, screenIn } from "../motion";
import { NavBar, type NavItem } from "../NavBar";
import { wirePullToRefresh } from "../pullToRefresh";
import { AddFood } from "./AddFood";
import { Checkin } from "./CheckinPage";
import { Mealplan } from "./MealPlan";
import { Welcome } from "./More";
import { Recipes } from "./Recipes";
import { NutriProvider, useNutriState } from "./state";
import { Today } from "./Today";
import { I, UndoBar } from "./ui";
import { WeightTrends } from "./Weight";
import "./nutrition.css";

type Page = "today" | "checkin" | "plan" | "weight" | "recipes";
const NAV: (NavItem & { key: Page | "add" })[] = [{ key: "today", icon: "food", label: T("Diary"), tone: "green" }, { key: "checkin", icon: "care", label: "Check-in", tone: "coral" }, { key: "add", icon: "plus", label: "", name: T("Log food"), tone: "green", act: true }, { key: "plan", icon: "note", label: T("Mealplan"), tone: "blue" }, { key: "weight", icon: "chart", label: T("Trends"), tone: "violet" }];
/** Recipes is a page behind the diary: found under the meals, not in the menu. */
const place = (p: Page) => (p === "recipes" ? 0.5 : NAV.findIndex((n) => n.key === p));
const KEY = "ssc.nutrition.page";
const restore = (): Page => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as { page: Page; date: string } | null; if (s?.date === localIso() && NAV.some((n) => n.key === s.page)) return s.page; } catch { /* first time */ } return "today"; };

/** The Nutrition module: its own pages and menu inside the same phone frame as Training. */
export default function NutritionApp({ athleteId, userId, onSwitch }: { athleteId: string; userId: string; onSwitch?: () => void }) {
  const own = openOwn(userId), { nutri, undo, clearUndo } = useNutriState(own, athleteId, userId), { store } = own;
  const [page, setPage] = useState<Page>(restore), [date, setDate] = useState(nutri.today), [adding, setAdding] = useState(false), view = useRef<HTMLDivElement>(null), lastToday = useRef(nutri.today);
  useEffect(() => { void store.sync(); void own.foods.sync(); void own.library.sync(); }, [store]); // coming back to the module
  // What a coach changed is there without refreshing: looked at when the app opens again and when another page is opened (never by asking all the time).
  useEffect(() => { store.fresh(); void own.foods.sync(); void own.library.sync(); }, [page]);
  useEffect(() => { const on = () => { if (document.visibilityState === "visible") { store.fresh(); void own.foods.sync(); void own.library.sync(); } }; document.addEventListener("visibilitychange", on); return () => document.removeEventListener("visibilitychange", on); }, [store]);
  useEffect(() => { if (lastToday.current !== nutri.today) { if (date === lastToday.current) setDate(nutri.today); lastToday.current = nutri.today; } }, [nutri.today]);
  const show = (p: Page) => { if (p !== page) pageOut(view.current?.closest(".n-stage"), place(p) - place(page)); setPage(p); };
  useLayoutEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ page, date: localIso() })); } catch { /* fine */ } if (view.current) { view.current.scrollTop = 0; screenIn(view.current); } }, [page]);
  const started = !!nutri.settings.startedAt, ready = store.loaded && (store.synced || store.state === "offline" || started);
  useEffect(() => (view.current ? wirePullToRefresh(view.current, async () => { await Promise.allSettled([store.sync(), own.foods.sync(true), own.library.sync(true), hydrateFromServer(athleteId)]); }) : undefined), [ready && started, store]);
  return (
    <NutriProvider value={nutri}>
      <div className="n-stage"><div className="n-host"><div className="n">
        <div className="n-bar"><div className="n-bar-l">{onSwitch
          ? <button type="button" className="n-flip green" aria-label={T("Open Training")} onClick={onSwitch}><i className="em" /><I n="swap" /></button>
          : <button type="button" className="n-flip green" aria-label={T("Diary")} onClick={() => { show("today"); setDate(nutri.today); }}><i className="em" /></button>}</div>
          {store.state === "offline" && <span className="n-s" role="status">{T`Offline${store.waiting ? T`, ${store.waiting} to send` : ""}`}</span>}</div>
        {!ready ? <div className="n-view" />
          : !started ? <Welcome onStart={() => store.setSettings({ startedAt: new Date().toISOString() })} />
          : <div className="n-view" ref={view} data-scroll="">
            {page === "today" && <Today date={date} setDate={setDate} onlyModule={!onSwitch} onRecipes={() => show("recipes")} />}
            {page === "checkin" && <Checkin date={date} setDate={setDate} />}
            {page === "plan" && <Mealplan date={date} />}
            {page === "weight" && <WeightTrends onDay={(d) => { setDate(d); show("today"); }} />}
            {page === "recipes" && <Recipes date={date} onBack={() => show("today")} />}
          </div>}
      </div></div>
        <div className={`n-skel${ready ? " gone" : ""}`} aria-hidden={ready} role="status" aria-label={T("Loading your diary")}><i style={{ height: 48 }} /><i style={{ height: 30, width: "50%" }} /><i style={{ height: 140, borderRadius: 30 }} />{[0, 1, 2].map((k) => <i key={k} style={{ height: 58 }} />)}</div>
      </div>
      <NavBar label={T("Nutrition menu")} items={NAV} active={page === "recipes" ? "today" : page} onPick={(k) => { if (k === "add") { if (ready && started) setAdding(true); return; } if (k === "today" && page === "today") setDate(nutri.today); show(k as Page); }} />
      {/* From the diary for the day that is open there, from anywhere else for today. */}
      {adding && <AddFood date={page === "today" ? date : nutri.today} onClose={() => setAdding(false)} />}
      <UndoBar u={undo} onGone={clearUndo} />
    </NutriProvider>
  );
}
