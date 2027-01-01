import { staffPhoto } from "../../../lib/data/staffPhotos";
import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { CoachSession } from "../../../lib/auth/coachAuth";
import type { StaffRights } from "../../../lib/nutrition/access";
import { CoachNutri } from "../../../lib/nutrition/coach";
import { idbKv } from "../../../lib/nutrition/kv";
import type { Sb } from "../../../lib/nutrition/store";
import { coachSupabase } from "../../../lib/supabase";
import { Avatar } from "../Avatar";
import type { ClientRow } from "../coachData";
import { Icon } from "../Icon";
import { Menu, MenuItem } from "../Menu";
import { InstallSheet, MoreItem, MoreWho, NetBar, PhoneNav, canInstall } from "../PhoneNav";
import { Access } from "./Access";
import { AthleteNutrition } from "./AthleteNutrition";
import { FoodDatabase } from "./FoodDatabase";
import { Overview } from "./Overview";
import { Recap } from "./RecapPage";
import { RecipeLibrary } from "./RecipeLibrary";
import { CoachCtx, Tabs } from "./shared";
import { ProgramPage } from "../ProgramPage";
import { AthletePanels } from "../AthleteProfileView";
import { openAppearance } from "../../athlete/appearance";
import "../../athlete/color.css";
import "../../athlete/nutrition/nutrition.css";
import "./nutrition-coach.css";

const Manual = lazy(() => import("./ManualPage"));
type Page = "overview" | "athlete" | "recap" | "foods" | "recipes" | "access" | "manual";
let kept: { userId: string; it: CoachNutri } | null = null; // switching modules keeps what was read
type Side = "food" | "program" | "progress"; // what the nutritionist looks at of an athlete
const KEY = "ssc.coach.nutriPage";

/** The coach's Nutrition environment: own pages, same account, same athletes. */
export default function NutritionModule({ session, rights, clients, selectedId, onSelect, onSync, onSignOut, switcher, onTraining, onPhoto, photo: ownPhoto, children }: { /** the nutritionist: also the athletes without the module, and their training to read */ onPhoto?: () => void; photo?: string | null; children?: ReactNode; onTraining?: () => void; session: CoachSession; rights: StaffRights; clients: ClientRow[]; selectedId: string | null; onSelect: (athleteId: string) => void; onSync: () => Promise<unknown>; onSignOut: () => void; switcher?: ReactNode }) {
  const c = useMemo(() => { if (kept?.userId !== session.userId) kept = { userId: session.userId, it: new CoachNutri(coachSupabase as unknown as Sb, idbKv("ssc-foods-coach"), { userId: session.userId, name: session.name, nutritionist: session.role === "nutritionist" }) }; return kept!.it; }, [session.userId]);
  useSyncExternalStore(c.subscribe, c.snapshot); const waits = c.reports.length;
  const [page, setPage] = useState<Page>(() => { try { const p = sessionStorage.getItem(KEY) as Page | null; return p === "athlete" || p === "recap" || p === "foods" || p === "recipes" ? p : "overview"; } catch { return "overview"; } }), [busy, setBusy] = useState(false), [q, setQ] = useState("");
  useEffect(() => { try { sessionStorage.setItem(KEY, page); } catch { /* fine */ } window.scrollTo(0, 0); }, [page]);
  useEffect(() => { void (c.foods.loaded ? Promise.resolve() : c.foods.open()).then(() => c.foods.sync()); if (!c.library.loaded) void c.library.open(); void c.load(); const on = () => { if (document.visibilityState === "visible") void c.load(); }; document.addEventListener("visibilitychange", on); return () => document.removeEventListener("visibilitychange", on); }, [c]);
  const reads = session.role === "nutritionist", mine = useMemo(() => clients.filter((x) => x.tracking || reads).sort((a, b) => a.name.localeCompare(b.name)), [clients, reads]), eats = useMemo(() => mine.filter((x) => x.tracking), [mine]), selected = mine.find((x) => x.athleteId === selectedId) ?? mine[0];
  const [installing, setInstalling] = useState(false);
  const [side, setSide] = useState<Side>("food"), shown: Side = !reads ? "food" : selected?.tracking || side !== "food" ? side : "program";
  const photo = ownPhoto ?? staffPhoto({ code: session.code, name: session.name }), signOut = () => { kept = null; onSignOut(); };
  const refresh = async () => { setBusy(true); await Promise.all([onSync(), c.load(true)]); setBusy(false); };
  const pages: [Page, string][] = [["overview", "Overview"], ["athlete", "Athlete"], ["recap", "Recap"], ["foods", "Food database"], ["recipes", "Recipes"], ...(rights.admin ? [["access", "Access"] as [Page, string]] : [])];
  return (
    <CoachCtx.Provider value={c}><div className="cc cn">
      <header className="cc-bar">
        {switcher ?? <img className="cc-emblem cn-emblem" src="/assets/logo-emblem-white.png" alt="Specific Strength Coaching" />}
        <nav className="cc-seg cc-center">{pages.map(([p, t]) => <button key={p} className="cc-tab" aria-current={page === p} onClick={() => setPage(p)}>{t}{p === "foods" && waits > 0 && <span className="cn-count" title={`${waits} reported`}>{waits}</span>}</button>)}</nav>
        {selected && <Menu className="cc-athlete-chip" title="Switch athlete" button={<><Avatar src={selected.avatar} name={selected.name} size={34} /><span className="cc-chip-name">{selected.name}</span><Icon name="down" className="sm" /></>}>{(close) => <>{mine.length > 8 && <input className="cc-db-search" placeholder="Search athletes…" value={q} onChange={(e) => setQ(e.target.value)} />}<div className="cc-athlete-menu-list">{mine.filter((x) => x.name.toLowerCase().includes(q.toLowerCase())).map((x) => <button key={x.athleteId} className={`cc-athlete-menu-item${x.athleteId === selected.athleteId ? " cc-current" : ""}`} onClick={() => { onSelect(x.athleteId); setQ(""); close(); if (page === "overview" || page === "access" || page === "recipes") setPage("athlete"); }}><Avatar src={x.avatar} name={x.name} size={26} /><span>{x.name}</span></button>)}</div></>}</Menu>}
        <button className={`cc-round cc-refresh${busy ? " cc-refreshing" : ""}`} aria-label={busy ? "Refreshing" : "Refresh"} title="Read the latest from the cloud" disabled={busy} onClick={() => void refresh()}><Icon name="redo" /></button>
        <Menu className="cc-athlete-chip cc-account" title={`${session.name}, account`} button={<Avatar src={photo} name={session.name} size={44} />}>{(close) => <><div className="cc-menu-who">{session.name}</div>{onPhoto && <MenuItem icon="brush" onClick={() => { close(); onPhoto(); }}>Change my photo</MenuItem>}<MenuItem icon="book" onClick={() => { close(); setPage("manual"); }}>User manual (Dutch)</MenuItem><MenuItem icon="moon" onClick={() => { close(); openAppearance(); }}>Appearance</MenuItem><MenuItem icon="out" onClick={() => { close(); signOut(); }}>Sign out</MenuItem></>}</Menu>
      </header>
      <NetBar />
      {page === "overview" && <Overview clients={eats} others={mine.filter((x) => !x.tracking)} onOpen={(id) => { onSelect(id); setPage("athlete"); }} />}
      {page === "athlete" && reads && selected && <div className="cn-views"><Tabs label={`What to see of ${selected.name}`} value={shown} options={[...(selected.tracking ? [["food", "Nutrition"] as [Side, string]] : []), ["program", "Training"], ["progress", "Progress"]]} onPick={setSide} />{!selected.tracking && <span className="cc-cell-s">Doesn't log food in the app yet. The head coach turns that on.</span>}</div>}
      {page === "athlete" && (selected ? shown === "program" ? <ProgramPage key={selected.athleteId} athleteId={selected.athleteId} athleteName={selected.name} avatar={selected.avatar} live readOnly /> : shown === "progress" ? <div className="cc-page"><AthletePanels key={selected.athleteId} client={selected} interactiveBw readOnly /></div> : <AthleteNutrition key={selected.athleteId} client={selected} onChanged={onSync} /> : <div className="cc-page"><h1>No athletes with Nutrition yet</h1><p className="cc-sub">{reads ? "A coach gives an athlete to you, from the athlete's page or under Access." : "The head coach turns it on under Access."}</p></div>)}
      {page === "recap" && (selected?.tracking ? <Recap key={selected.athleteId} client={selected} onPlanPage={() => { setSide("food"); setPage("athlete"); }} /> : <div className="cc-page"><h1>{selected ? selected.name : "No athletes with Nutrition yet"}</h1><p className="cc-sub">{selected ? "Doesn't log food in the app yet, so there is nothing to look back on. The head coach turns that on." : "The head coach turns it on under Access."}</p></div>)}
      {page === "foods" && <FoodDatabase clients={eats} />}
      {page === "recipes" && <RecipeLibrary />}
      {page === "access" && rights.admin && <Access me={session.userId} onChanged={() => void onSync()} />}
      {page === "manual" && <Suspense fallback={<div className="cc-page"><p className="cc-cell-s">Loading…</p></div>}><Manual /></Suspense>}
      <PhoneNav
        items={[
          { label: "Overview", icon: "list", on: page === "overview", go: () => setPage("overview") },
          { label: "Athlete", icon: "food", on: page === "athlete", go: () => setPage("athlete") },
          { label: "Recap", icon: "cal", on: page === "recap", go: () => setPage("recap") },
          { label: "Foods", icon: "scan", n: waits, on: page === "foods", go: () => setPage("foods") },
        ]}
        moreOn={page === "recipes" || page === "access" || page === "manual"}
        more={(close) => <>
          <MoreWho name={session.name} photo={photo} />
          <MoreItem icon="book" on={page === "recipes"} hint="The recipes every athlete with Nutrition sees" onClick={() => { close(); setPage("recipes"); }}>Recipes</MoreItem>
          {rights.admin && <MoreItem icon="lock" on={page === "access"} hint="Who has Training, Nutrition or both" onClick={() => { close(); setPage("access"); }}>Access</MoreItem>}
          {onTraining && <MoreItem icon="bar" onClick={() => { close(); onTraining(); window.scrollTo(0, 0); }}>Open Training</MoreItem>}
          <hr />
          {onPhoto && <MoreItem icon="brush" onClick={() => { close(); onPhoto(); }}>Change my photo</MoreItem>}
          {canInstall() && <MoreItem icon="home" onClick={() => { close(); setInstalling(true); }}>Put this on my home screen</MoreItem>}
          <MoreItem icon="book" on={page === "manual"} hint="With a PDF to download" onClick={() => { close(); setPage("manual"); }}>User manual (Dutch)</MoreItem>
          <MoreItem icon="moon" onClick={() => { close(); openAppearance(); }} hint="Light, dark or along with your phone">Appearance</MoreItem>
          <MoreItem icon="out" onClick={() => { close(); signOut(); }}>Sign out</MoreItem>
        </>}
      />
      {installing && <InstallSheet onClose={() => setInstalling(false)} />}
      {children}
    </div></CoachCtx.Provider>
  );
}
