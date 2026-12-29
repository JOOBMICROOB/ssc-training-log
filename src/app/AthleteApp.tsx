import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./athlete/design.css";
import "./athlete/look.css";
import "./athlete/color.css";
import "./athlete/athlete-shell.css";
import { AthleteLogin } from "./athlete/LoginScreen";
import { wireDashboard } from "./athlete/wireDashboard";
import { wireBodyweight } from "./athlete/wireBodyweight";
import { wireTraining } from "./athlete/wireTraining";
import { wireProgress } from "./athlete/wireProgress";
import { wireShop } from "./athlete/wireShop";
import { wireCompetitions } from "./athlete/wireCompetitions";
import type { MainLift } from "../lib/program/program";
import { getSession, signOut, subscribe, type AthleteSession } from "../lib/auth/authClient";
import { finalizeWeeklyAdherence, hydrateFromServer, autoLockStaleSessions, isBlankDashboard } from "../lib/data/athleteData";
import { wirePullToRefresh } from "./athlete/pullToRefresh";
import { pushSupported, pushPermission, enablePush } from "../lib/push/push";
import { getTheme } from "./athlete/theme";
import { openBlockNotes } from "./athlete/blockNotesSheet";
import { showToast } from "./athlete/toast";
import { icon, type IconName } from "./athlete/icons";
import { enablePressFeedback, screenIn } from "./athlete/motion";
import { keepUpright } from "./athlete/upright";
import { cachedModules, loadModules, type Modules } from "../lib/nutrition/access";

// The screens' static markup; the wire* modules fill them with the athlete's data.
import frame2a from "./athlete/frames/2a.html?raw";
import frame1a from "./athlete/frames/1a.html?raw";
import frame6a from "./athlete/frames/6a.html?raw";
import frame6e from "./athlete/frames/6e.html?raw";
import frame5b from "./athlete/frames/5b.html?raw";
import frame5a from "./athlete/frames/5a.html?raw";

// Nutrition is a download of its own: an athlete with only Training never fetches it.
const loadNutrition = () => import("./athlete/nutrition/NutritionApp");
const NutritionApp = lazy(loadNutrition);
type Module = "training" | "nutrition";
const MODULE_KEY = "ssc.athlete.module";
const SWITCHED_KEY = "ssc.module.switched";

type Screen = "login" | "dashboard" | "training" | "lift" | "bodyweight" | "shop" | "competitions";
const FRAME: Record<Exclude<Screen, "login">, string> = {
  dashboard: frame2a,
  training: frame1a,
  lift: frame6a,
  bodyweight: frame6e,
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

const NAV: { icon: IconName; label: string; screen?: Screen }[] = [
  { icon: "home", label: "Home", screen: "dashboard" },
  { icon: "bar", label: "Training", screen: "training" },
  { icon: "up", label: "Progress", screen: "lift" },
  { icon: "book", label: "Block notes" },
];
const OPEN_MS = 760, COVERED_MS = 190; // the same times as .n-open in color.css
const HYDRATE_WAIT_MS = 6000; // offline / slow: show what we have after this

export function AthleteApp() {
  const [session, setSession] = useState<AthleteSession | null>(() => getSession());
  const [screen, setScreen] = useState<Screen>(() => restoreScreen(!!getSession()));
  const [selectedLift, setSelectedLift] = useState<MainLift>("squat");
  const shellRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  // A fresh device has nothing to show until the first sync → pulse a skeleton
  // instead of an empty profile. With data on the phone this is never shown.
  const [waiting, setWaiting] = useState(() => { const s = getSession(); return !!s && isBlankDashboard(s.athleteId); });

  // Which modules this athlete has. Unknown (offline, or a database without Nutrition) = Training.
  const [modules, setModules] = useState<Modules | null>(() => { const s = getSession(); return s ? cachedModules(s.athleteId) : null; });
  const [picked, setPicked] = useState<Module>(() => { try { return localStorage.getItem(MODULE_KEY) === "nutrition" ? "nutrition" : "training"; } catch { return "training"; } });
  const module: Module = !modules?.nutrition ? "training" : !modules.training ? "nutrition" : picked;
  const both = !!modules?.nutrition && modules.training;
  // Opening the other half: the page fades to its own colour, the emblem shows, and only then the
  // page underneath changes. Never a coloured sheet here: Safari paints its bars in that colour and
  // lets go of it too late.
  const [opening, setOpening] = useState<Module | null>(null);
  useEffect(() => {
    if (!opening) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const swap = window.setTimeout(() => { setScreen("dashboard"); setPicked(opening); }, still ? 0 : COVERED_MS);
    const done = window.setTimeout(() => setOpening(null), OPEN_MS);
    return () => { window.clearTimeout(swap); window.clearTimeout(done); };
  }, [opening]);
  const pickModule = (m: Module) => { setOpening(m); try { localStorage.setItem(SWITCHED_KEY, "1"); } catch { /* the word stays */ } try { localStorage.setItem(MODULE_KEY, m); } catch { /* for this visit then */ } };
  useEffect(() => {
    if (!session) { setModules((m) => { if (m?.nutrition) void import("../lib/nutrition/own").then((o) => o.forgetOwn()); return null; }); return; }
    let gone = false;
    setModules(cachedModules(session.athleteId));
    const read = () => void loadModules(session.athleteId).then((m) => { if (!gone) { setModules(m); if (m?.nutrition) void loadNutrition(); } }).catch(() => {});
    read();
    return () => { gone = true; };
  }, [session?.athleteId]);

  useEffect(enablePressFeedback, []);

  // Apply the saved theme before paint — on <html> (so body-appended popups
  // inherit it) and on the shell. The dashboard widget drives it thereafter.
  useLayoutEffect(() => {
    const t = getTheme();
    document.documentElement.setAttribute("data-theme", t);
    shellRef.current?.setAttribute("data-theme", t);
  }, [session, screen]);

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

  useLayoutEffect(() => keepUpright(), []);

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
    if (!showFrame || inNutrition) return;
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = FRAME[screen as Exclude<Screen, "login">];
    const view = host.querySelector<HTMLElement>("[data-scroll]");
    if (view) screenIn(view);

    const go = (s: Screen) => (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      setScreen(s);
    };

    // Emblem (top-left) -> dashboard.
    host.querySelector(".n-logo")?.addEventListener("click", go("dashboard"));

    let cleanup: (() => void) | undefined;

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
      b.type = "button"; b.className = "n-flip"; b.setAttribute("aria-label", "Open Nutrition");
      b.innerHTML = `<i class="em"></i>${used ? "" : "<span>Nutrition</span>"}${icon("swap")}`;
      b.addEventListener("click", () => pickModule("nutrition"));
      host.querySelector(".n-logo")?.replaceWith(b);
    }
    if (screen === "dashboard") {
      // Data-driven adherence + interactive weekly check-in, bodyweight log
      // (tap chart → 6e), next-session card → training, and each PR → progress.
      if (session)
        cleanup = wireDashboard(
          host,
          session.athleteId,
          () => setScreen("bodyweight"),
          () => setScreen("training"),
          (lift) => {
            setSelectedLift(lift as MainLift);
            setScreen("lift");
          },
        );
      host.querySelector<HTMLElement>("#teamShopBtn")?.addEventListener("click", go("shop"));
      host.querySelector<HTMLElement>("#competitionsBtn")?.addEventListener("click", go("competitions"));

      // Notifications + log out, below the theme row the dashboard wiring adds.
      const rows = host.querySelector<HTMLElement>("#settingsRows");
      if (rows && session && pushSupported() && pushPermission() !== "granted") {
        const nb = document.createElement("button");
        nb.className = "n-row";
        const label = (state: string) => { nb.innerHTML = `${icon("bell")}<span class="t">Notifications</span><span class="n-s">${state}</span>`; };
        label("Turn on");
        nb.addEventListener("click", async () => {
          nb.disabled = true; label("One moment…");
          const r = await enablePush(session.athleteId);
          if (r.ok) label("On");
          else { label("Turn on"); nb.disabled = false; showToast(r.error ?? "Could not turn on notifications.", 5000); }
        });
        rows.appendChild(nb);
      }
      if (rows && session) {
        const btn = document.createElement("button");
        btn.className = "n-row";
        btn.innerHTML = `${icon("out")}<span class="t">Log out</span>`;
        const id = document.createElement("span");
        id.className = "n-s";
        id.textContent = session.athleteId;
        btn.appendChild(id);
        btn.addEventListener("click", () => { if (confirm("Log out of the app?")) void signOut(); });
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

    if (screen === "bodyweight" && session) {
      cleanup = wireBodyweight(host, session.athleteId, () => setScreen("dashboard"));
    }

    if (screen === "training" || screen === "lift" || screen === "shop" || screen === "competitions") {
      // Back to the dashboard, left of the emblem.
      const back = document.createElement("button");
      back.className = "n-round";
      back.setAttribute("aria-label", "Back to dashboard");
      back.innerHTML = icon("back");
      back.addEventListener("click", go("dashboard"));
      host.querySelector(".n-bar-l")?.prepend(back);
    }

    if (screen === "training" && session) {
      cleanup = wireTraining(host, session.athleteId);
    }

    return () => { cleanup?.(); ptrCleanup?.(); };
  }, [screen, showFrame, inNutrition, both, session, selectedLift]);

  return (
    <div
      className={`athlete-shell${showFrame ? " has-frame" : ""}`}
      ref={shellRef}
      data-theme={getTheme()}
    >
      {opening && <div key={opening} className={`n-open ${opening}`} aria-hidden="true"><i /></div>}
      {!showFrame ? (
        <AthleteLogin
          session={session}
          onSignedIn={setSession}
          onEnter={() => setScreen("dashboard")}
          onSignOut={() => void signOut()}
        />
      ) : inNutrition ? (
        <div className="n-phone">
          <Suspense fallback={<div className="n-stage" />}>
            <NutritionApp key={modules.userId} athleteId={session.athleteId} userId={modules.userId} onSwitch={both ? () => pickModule("training") : undefined} />
          </Suspense>
        </div>
      ) : (
        <div className="n-phone">
          <div className="n-stage">
            <div ref={hostRef} className="n-host" />
            {(screen === "dashboard" || screen === "training") && (
              <div className={`n-skel${waiting ? "" : " gone"}`} aria-hidden={!waiting} role="status" aria-label="Loading your training">
                <i style={{ height: 30, width: "58%" }} />
                <i style={{ height: 16, width: "38%" }} />
                <i style={{ height: 220, borderRadius: 30 }} />
                {[0, 1, 2].map((k) => <i key={k} style={{ height: 58 }} />)}
              </div>
            )}
          </div>
          <nav className="n-nav" aria-label="Main menu">
            {NAV.map((n) => (
              <button
                key={n.label}
                type="button"
                className={n.screen === screen ? "on" : ""}
                aria-label={n.label}
                aria-current={n.screen === screen ? "page" : undefined}
                onClick={() => (n.screen ? setScreen(n.screen) : session && openBlockNotes(session.athleteId))}
                dangerouslySetInnerHTML={{ __html: icon(n.icon) }}
              />
            ))}
          </nav>
        </div>
      )}
    </div>
  );
}
