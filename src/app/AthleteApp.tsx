import { page, T } from "../lib/i18n";
import { Component, lazy, Suspense, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./athlete/design.css";
import "./athlete/look.css";
import "./athlete/color.css";
import "./athlete/accents.css";
import "./athlete/train.css";
import "./athlete/rhythm.css";
import "./athlete/athlete-shell.css";
import { AthleteLogin } from "./athlete/LoginScreen";
import { wireDashboard } from "./athlete/wireDashboard";
import { SocialsPage, warmSocials } from "./athlete/social/SocialsPage";
import { keepNews, loadSocial, newsMark, socialKnown, type News } from "../lib/social/social";
import { WeightPage } from "./athlete/weight/WeightPage";
import { wireTraining } from "./athlete/wireTraining";
import { wireProgress } from "./athlete/wireProgress";
import { wireShop } from "./athlete/wireShop";
import { wireCompetitions } from "./athlete/wireCompetitions";
import type { MainLift } from "../lib/program/program";
import { keepBadge } from "../lib/push/badge";
import { getSession, signOut, subscribe, type AthleteSession } from "../lib/auth/authClient";
import { finalizeWeeklyAdherence, hasPendingSync, hydrateFromServer, autoLockStaleSessions, isBlankDashboard } from "../lib/data/athleteData";
import { syncNote } from "./athlete/syncNote";
import { wirePullToRefresh } from "./athlete/pullToRefresh";
import { pushSupported, pushPermission, enablePush } from "../lib/push/push";
import { keepLook } from "./athlete/appearance";
import { showToast } from "./athlete/toast";
import { icon } from "./athlete/icons";
import { enablePressFeedback, pageOut, screenIn } from "./athlete/motion";
import { NavBar, type NavItem } from "./athlete/NavBar";
import { watchSeenHeight } from "./athlete/seenHeight";
import { keepUpright } from "./athlete/upright";
import { Opening, type Module } from "./athlete/Opening";
import { cachedModules, loadModules, type Modules } from "../lib/nutrition/access";

// The screens' static markup; the wire* modules fill them with the athlete's data.
import frame2a from "./athlete/frames/2a.html?raw";
import frame1a from "./athlete/frames/1a.html?raw";
import frame6a from "./athlete/frames/6a.html?raw";
import frame5b from "./athlete/frames/5b.html?raw";
import frame5a from "./athlete/frames/5a.html?raw";

// train.css and rhythm.css are only for the athlete app: the console shares look.css with it.
if (typeof document !== "undefined" && !location.pathname.startsWith("/coach")) document.documentElement.classList.add("athlete");

// Nutrition is a download of its own: an athlete with only Training never fetches it.
const loadNutrition = () => import("./athlete/nutrition/NutritionApp");
const NutritionApp = lazy(loadNutrition);
const MODULE_KEY = "ssc.athlete.module";
const SWITCHED_KEY = "ssc.module.switched";

type Screen = "login" | "dashboard" | "training" | "lift" | "bodyweight" | "shop" | "competitions" | "socials";
const FRAME: Record<Exclude<Screen, "login" | "bodyweight" | "socials">, string> = {
  dashboard: frame2a,
  training: frame1a,
  lift: frame6a,
  shop: frame5b,
  competitions: frame5a,
};

const SCREEN_KEY = "ssc.athlete.screen";
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
/**
 * Resume the last screen when the athlete reopens the app — unless a new day has
 * started, in which case they land on the dashboard for a fresh start.
 */
function restoreScreen(hasSession: boolean): Screen {
  if (!hasSession) return "login";
  try {
    const raw = localStorage.getItem(SCREEN_KEY);
    if (raw) {
      const s = JSON.parse(raw) as { screen?: Screen; date?: string };
      if (s.date === todayStr() && s.screen && s.screen !== "login") return s.screen;
    }
  } catch {
    /* ignore malformed */
  }
  return "dashboard"; // new day / first open → dashboard
}

const NAV: NavItem[] = [
  { key: "dashboard", icon: "home", label: T("Home"), tone: "green" },
  { key: "training", icon: "bar", label: T("Training"), tone: "blue" },
  { key: "lift", icon: "up", label: T("Progress"), tone: "violet" },
  { key: "bodyweight", icon: "scale", label: T("Weight"), name: T("Bodyweight"), tone: "gold" },
];
const SOCIALS: NavItem = { key: "socials", icon: "team", label: T("Socials"), tone: "coral" };
/** Which way a page lies from another: the pages of the menu from left to right, what opens from Home behind them. */
const PLACE: Record<Screen, number> = { login: 0, dashboard: 0, training: 1, lift: 2, bodyweight: 3, socials: 4, shop: 5, competitions: 5 };
const HYDRATE_WAIT_MS = 6000; // offline / slow: show what we have after this

/** Nutrition is a download of its own. Right after an update without internet it isn't here yet: then training has to stay within reach. */
class NeedsNet extends Component<{ onTraining?: () => void; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    if (!/import|module|fetch|load|preload/i.test(e.message)) throw e;
    return <div className="n-stage n"><div className="n-lost" role="alert"><h2>{T("Nutrition needs internet once")}</h2><p className="n-s">{T("The app was just updated. After this it works without internet again.")}</p><button className="n-btn" onClick={() => window.location.reload()}>{T("Try Again")}</button>{this.props.onTraining && <button className="n-btn q" onClick={this.props.onTraining}>{T("Go to Training")}</button>}</div></div>;
  }
}

export function AthleteApp() {
  const [session, setSession] = useState<AthleteSession | null>(() => getSession());
  const [screen, setScreen] = useState<Screen>(() => restoreScreen(!!getSession()));
  const [selectedLift, setSelectedLift] = useState<MainLift>("squat");
  const shellRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const at = useRef(screen);
  at.current = screen;
  const show = (s: Screen) => {
    if (s !== at.current) pageOut(shellRef.current?.querySelector(".n-stage"), PLACE[s] - PLACE[at.current]);
    setScreen(s);
  };
  // A fresh device has nothing to show until the first sync → pulse a skeleton
  // instead of an empty profile. With data on the phone this is never shown.
  const [waiting, setWaiting] = useState(() => { const s = getSession(); return !!s && isBlankDashboard(s.athleteId); });

  // Which modules this athlete has. Unknown (offline, or a database without Nutrition) = Training.
  const [modules, setModules] = useState<Modules | null>(() => { const s = getSession(); return s ? cachedModules(s.athleteId) : null; });
  const [picked, setPicked] = useState<Module>(() => { try { return localStorage.getItem(MODULE_KEY) === "nutrition" ? "nutrition" : "training"; } catch { return "training"; } });
  const module: Module = !modules?.nutrition ? "training" : !modules.training ? "nutrition" : picked;
  const both = !!modules?.nutrition && modules.training;
  const [opening, setOpening] = useState<Module | null>(null); // on its way to the other half, see Opening.tsx
  const pickModule = (m: Module) => { setOpening(m); try { localStorage.setItem(SWITCHED_KEY, "1"); } catch { /* the word stays */ } try { localStorage.setItem(MODULE_KEY, m); } catch { /* for this visit then */ } };
  useEffect(() => {
    if (!session) { setModules((m) => { if (m?.nutrition) void import("../lib/nutrition/own").then((o) => o.forgetOwn()); return null; }); return; }
    let gone = false;
    setModules(cachedModules(session.athleteId));
    const read = () => void loadModules(session.athleteId).then((m) => { if (!gone) { setModules(m); if (m?.nutrition) void loadNutrition(); } }).catch(() => {});
    read();
    return () => { gone = true; };
  }, [session?.athleteId]);

  // Socials: only with 0036 in the database, for who trains with a strength coach.
  const [social, setSocial] = useState(() => { const s = getSession(); return !!s && socialKnown(s.athleteId); });
  useEffect(() => {
    if (!session) { setSocial(false); return; }
    let gone = false;
    setSocial(socialKnown(session.athleteId));
    void loadSocial(session.athleteId).then((on) => { if (!gone) setSocial(on); }).catch(() => {});
    return () => { gone = true; };
  }, [session?.athleteId]);
  useEffect(() => { if (screen === "socials" && !social) setScreen("dashboard"); }, [screen, social]);
  const [news, setNews] = useState<News | null>(null); // the number at Socials in the menu
  useEffect(() => { setNews(null); return social && session ? keepNews((n) => { setNews(n); void warmSocials(session.athleteId); }) : undefined; }, [social, session?.athleteId]);

  useEffect(enablePressFeedback, []);
  const trains = !!session && modules?.training !== false;
  useEffect(() => keepBadge(trains ? session!.athleteId : null), [trains, session?.athleteId]);

  // Light or dark, and the accent colour: on <html>, before the first paint.
  useLayoutEffect(() => keepLook(), []);

  // Keep session in sync with sign-in / sign-out (incl. other tabs).
  useEffect(() => subscribe(setSession), []);

  // On open/resume: reconnect cloud sync (persisted Supabase session), then
  // snapshot last week's final adherence if a new week has begun.
  useEffect(() => {
    if (!session) return;
    setWaiting(isBlankDashboard(session.athleteId));
    const giveUp = window.setTimeout(() => setWaiting(false), HYDRATE_WAIT_MS);
    void hydrateFromServer(session.athleteId).finally(() => {
      window.clearTimeout(giveUp);
      setWaiting(false);
      finalizeWeeklyAdherence(session.athleteId);
      autoLockStaleSessions(session.athleteId); // confirm sessions left untouched ≥2h
    });
    return () => window.clearTimeout(giveUp);
  }, [session?.athleteId]);

  // Remember the current screen + day so a background reload resumes it.
  useEffect(() => {
    try {
      if (session && screen !== "login") localStorage.setItem(SCREEN_KEY, JSON.stringify({ screen, date: todayStr() }));
    } catch {
      /* storage may be unavailable */
    }
  }, [screen, session]);

  // Sign-out → login; coming back online (session restored) → resume last screen.
  useEffect(() => {
    if (!session) setScreen("login");
    else setScreen((cur) => (cur === "login" ? restoreScreen(true) : cur));
  }, [session]);

  // The login page (3a) and its signed-in state are real React (see below).
  // Every other screen is the captured design frame, injected as-is and wired.
  const showFrame = !!session && screen !== "login";
  const inNutrition = showFrame && module === "nutrition" && !!modules;

  // Staying upright is being tested together with Nutrition; everyone else keeps the prompt below.
  const upright = !!modules?.nutrition;
  useLayoutEffect(watchSeenHeight, []);
  useLayoutEffect(() => (upright ? keepUpright() : undefined), [upright]);

  // While a full-bleed frame is showing, lock the document (html/body) so the page
  // itself can't scroll — the shell is pinned with position:fixed and only the
  // inner content card scrolls. Login (no frame) stays unlocked so its taller form
  // scrolls normally.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("app-locked", showFrame);
    return () => root.classList.remove("app-locked");
  }, [showFrame]);

  useEffect(() => {
    if (!showFrame || inNutrition || screen === "bodyweight" || screen === "socials") return; // these pages are real React
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = page(FRAME[screen as keyof typeof FRAME]);
    const view = host.querySelector<HTMLElement>("[data-scroll]");
    if (view) screenIn(view);

    const go = (s: Screen) => (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      show(s);
    };

    // Emblem (top-left) -> dashboard.
    host.querySelector(".n-logo")?.addEventListener("click", go("dashboard"));

    let cleanup: (() => void) | undefined;
    const quiet = session ? syncNote(host, session.athleteId, () => void signOut()) : undefined;

    // Pull-to-refresh → a real cloud resync (and it retries any logs that failed to
    // upload earlier). Deliberately NOT on the training screen: logging a session
    // means a lot of scrolling up and down through exercises, and any pull-to-refresh
    // there kept fighting the scroll. Athletes refresh from the dashboard / other
    // screens instead; the training screen is left to scroll cleanly, untouched.
    let ptrCleanup: (() => void) | undefined;
    if (session && screen !== "training" && view) ptrCleanup = wirePullToRefresh(view, () => hydrateFromServer(session.athleteId));

    if (screen === "dashboard" && both && view) {
      // The emblem opens Nutrition. Until it has been used once, a word next to it says so.
      const b = document.createElement("button");
      let used = false; try { used = !!localStorage.getItem(SWITCHED_KEY); } catch { /* show the word */ }
      b.type = "button"; b.className = "n-flip"; b.setAttribute("aria-label", T("Open Nutrition"));
      b.innerHTML = `<i class="em"></i>${used ? "" : `<span>${T("Nutrition")}</span>`}${icon("swap")}`;
      b.addEventListener("click", () => pickModule("nutrition"));
      host.querySelector(".n-logo")?.replaceWith(b);
    }
    if (screen === "dashboard") {
      // Data-driven adherence + interactive weekly check-in, bodyweight log
      // (tap chart → weight page), next-session card → training, and each PR → progress.
      if (session)
        cleanup = wireDashboard(
          host,
          session.athleteId,
          () => show("bodyweight"),
          () => show("training"),
          (lift) => {
            setSelectedLift(lift as MainLift);
            show("lift");
          },
        );
      host.querySelector<HTMLElement>("#teamShopBtn")?.addEventListener("click", go("shop"));
      host.querySelector<HTMLElement>("#competitionsBtn")?.addEventListener("click", go("competitions"));

      // Notifications + log out, below the theme row the dashboard wiring adds.
      const rows = host.querySelector<HTMLElement>("#settingsRows");
      if (rows && session && pushSupported() && pushPermission() !== "granted") {
        const nb = document.createElement("button");
        nb.className = "n-row";
        nb.id = "pushRow";
        const label = (state: string) => { nb.innerHTML = `${icon("bell")}<span class="t">${T("Notifications")}</span><span class="n-s">${state}</span>`; };
        label(T("Turn on"));
        nb.addEventListener("click", async () => {
          nb.disabled = true; label(T("One moment…"));
          const r = await enablePush(session.athleteId);
          if (r.ok) label(T("On"));
          else { label(T("Turn on")); nb.disabled = false; showToast(r.error ?? T("Could not turn on notifications."), 5000); }
        });
        rows.appendChild(nb);
      }
      if (rows && session) {
        const btn = document.createElement("button");
        btn.className = "n-row";
        btn.innerHTML = `${icon("out")}<span class="t">${T("Log out")}</span>`;
        const id = document.createElement("span");
        id.className = "n-s";
        id.textContent = session.athleteId;
        btn.appendChild(id);
        btn.addEventListener("click", () => { if (confirm(hasPendingSync() ? T("Not everything has reached your coach yet. It stays on this phone and is sent the next time you log in here.\n\nLog out anyway?") : T("Log out of the app?"))) void signOut(); });
        rows.appendChild(btn);
      }
    }

    if (screen === "competitions" && session) {
      cleanup = wireCompetitions(host, session.athleteId);
    }

    if (screen === "lift" && session) {
      cleanup = wireProgress(host, session.athleteId, selectedLift);
    }

    if (screen === "shop" && session) {
      cleanup = wireShop(host, session.athleteId);
    }

    if (screen === "training" || screen === "lift" || screen === "shop" || screen === "competitions") {
      // Back to the dashboard, left of the emblem.
      const back = document.createElement("button");
      back.className = "n-round";
      back.setAttribute("aria-label", T("Back to dashboard"));
      back.innerHTML = icon("back");
      back.addEventListener("click", go("dashboard"));
      host.querySelector(".n-bar-l")?.prepend(back);
    }

    if (screen === "training" && session) {
      cleanup = wireTraining(host, session.athleteId);
    }

    return () => { cleanup?.(); ptrCleanup?.(); quiet?.(); };
  }, [screen, showFrame, inNutrition, both, session, selectedLift]);

  return (
    <div
      className={`athlete-shell${showFrame ? " has-frame" : ""}`}
      ref={shellRef}
    >
      {opening && <Opening key={opening} to={opening} onCovered={() => { setScreen("dashboard"); setPicked(opening); }} onDone={() => setOpening(null)} />}
      {!showFrame ? (
        <AthleteLogin
          session={session}
          onSignedIn={setSession}
          onEnter={() => setScreen("dashboard")}
          onSignOut={() => void signOut()}
        />
      ) : inNutrition ? (
        <div className="n-phone">
          <NeedsNet onTraining={both ? () => pickModule("training") : undefined}>
            <Suspense fallback={<div className="n-stage" />}>
              <NutritionApp key={modules.userId} athleteId={session.athleteId} userId={modules.userId} onSwitch={both ? () => pickModule("training") : undefined} />
            </Suspense>
          </NeedsNet>
        </div>
      ) : (
        <div className="n-phone">
          <div className="n-stage">
            {screen === "bodyweight" ? <div className="n-host"><WeightPage athleteId={session.athleteId} onClose={() => show("dashboard")} /></div> : screen === "socials" ? <div key="socials" className="n-host"><SocialsPage athleteId={session.athleteId} onClose={() => show("dashboard")} onTrain={() => show("training")} onSeen={() => setNews(null)} /></div> : <div key="host" ref={hostRef} className="n-host" />}
            {(screen === "dashboard" || screen === "training") && (
              <div className={`n-skel${waiting ? "" : " gone"}`} aria-hidden={!waiting} role="status" aria-label={T("Loading your training")}>
                <i style={{ height: 30, width: "58%" }} />
                <i style={{ height: 16, width: "38%" }} />
                <i style={{ height: 220, borderRadius: 30 }} />
                {[0, 1, 2].map((k) => <i key={k} style={{ height: 58 }} />)}
              </div>
            )}
          </div>
          <NavBar label={T("Main menu")} items={social ? [...NAV, { ...SOCIALS, n: screen === "socials" ? undefined : newsMark(news) }] : NAV} active={screen} onPick={(k) => show(k as Screen)} />
        </div>
      )}
      {/* Portrait-only app: on a phone held sideways, cover the tacky stretched
          layout with a clean "rotate back" prompt (the manifest already locks the
          installed PWA to portrait; this covers the plain browser tab). */}
      {!upright && <div className="rotate-guard" aria-hidden="true">
        <div className="rotate-guard-inner">
          <span className="rotate-guard-icon">↻</span>
          <span className="rotate-guard-text">{T("Rotate your phone to portrait")}</span>
        </div>
      </div>}
    </div>
  );
}
