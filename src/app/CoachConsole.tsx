import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import "./athlete/look.css";
import "./athlete/accents.css";
import "./coach/coach.css";
import "./coach/coach-phone.css";
import "./coach/coach-motion.css";
import "./coach/social-coach.css";
import { useCoachMotion } from "./coach/coachMotion";
import { ProgramPage } from "./coach/ProgramPage";
import { CompetingView } from "./coach/CompetingView";
import { BlockPlanView } from "./coach/BlockPlanView";
import { AthleteProfileView, AthletePanels } from "./coach/AthleteProfileView";
import { ExercisesView } from "./coach/ExercisesView";
import { ShopView } from "./coach/ShopView";
import { LiveNotes } from "./coach/LiveNotes";
import { notesOn, setNotesOn } from "./coach/news";
import { TodayView } from "./coach/TodayView";
import { AttemptsView } from "./coach/AttemptsView";
import { WeeksGridView } from "./coach/WeeksGridView";
import { ArchiveList, MoveModal, RosterButtons, archive, archived } from "./coach/roster";
import { Menu, MenuItem } from "./coach/Menu";
import { PhotoAsk } from "./coach/PhotoAsk";
import { pickSquare, setStaffPhoto, staffPhoto } from "../lib/data/staffPhotos";
import { NotesPopup } from "./coach/NotesPopup";
import { Avatar } from "./coach/Avatar";
import { Icon } from "./coach/Icon";
import { Mark } from "./athlete/NavBar";
import { coachHasSocial, keepNews, newsMark, tidy, type News } from "../lib/social/social";
import { keepLook, openAppearance } from "./athlete/appearance";
import { downloadBackup } from "./coach/downloadBackup";
import { soft } from "./athlete/softText";
import {
  COACHES,
  NUTRITIONISTS,
  getAthleteUserId,
  getClients,
  setCoachNote,
  setHideMaxes,
  toggleOpt,
  subscribeCoach,
  setRealAthletes,
  setCoaches,
  setNutritionists,
  type ClientRow,
  type Coach,
  isMine,
} from "./coach/coachData";
import { showToast } from "./athlete/toast";
import { openStaffSession, signInCoach, signOutCoach, startCoachSync, startNutritionCoachSync, listCoaches, listNutritionists, sendBroadcastsOnce, type CoachSession, type CoachAthlete } from "../lib/auth/coachAuth";
import { NutritionConsole } from "./NutritionConsole";
import { openRows, wipeRows } from "../lib/data/rowCache";
import { loadStaffRights, type StaffRights } from "../lib/nutrition/access";
import { ModuleSwitch, useModule } from "./coach/ModuleSwitch";
import { freshenPrivate, startPrivate, syncPrivate } from "./coach/coachPrivate";
import { InstallHint, InstallSheet, MoreItem, MoreWho, NetBar, PhoneFold, PhoneNav, PhoneNote, canInstall } from "./coach/PhoneNav";
import { useKeyboardRoom, useLeaveFields, usePhone } from "./coach/phone";
import { coachSupabase } from "../lib/supabase";
import { hydrateAthletesReadonly, isLoaded, setAthleteCoachLabel } from "../lib/data/athleteData";
import { enableCoachProgramSync, repairProgramsFromPublished, pullCoachPrograms, disableCoachProgramSync } from "./coach/coachProgramSync";

/**
 * Apply a freshly-synced roster: register the live rows (the whole team, tagged by
 * owner) and stamp each OWNED athlete with this coach's real name for their phone's
 * "Your coach" card. Shared/other athletes keep their owner's label.
 */
function applyRoster(list: CoachAthlete[], coach: { code: string; name: string }) {
  setRealAthletes(list);
  for (const a of list) if (a.owned && isLoaded(a.athleteId)) setAthleteCoachLabel(a.athleteId, coach.name);
}

/** Pull the real coach list + the full roster together, then apply both. */
async function syncRoster(session: CoachSession): Promise<CoachAthlete[]> {
  const [coaches, list] = await Promise.all([listCoaches(), startCoachSync(session.userId)]);
  setCoaches(coaches);
  applyRoster(list, session);
  void listNutritionists().then(setNutritionists).catch(() => {});
  // One-off pushes (release notes etc.): tell the coach how it went.
  void sendBroadcastsOnce(list.filter((a) => a.owned).map((a) => a.athleteId)).then((results) => {
    const lines = results.map((r) => {
      const parts = [`${r.sent} ontvangen`, r.off ? `${r.off} zonder meldingen aan` : "", r.failed ? `${r.failed} mislukt` : ""].filter(Boolean);
      return `Pushmelding “${r.title}” verstuurd: ${parts.join(" · ")}`;
    });
    if (lines.length) showToast(lines.join("  |  "), 9000);
  });
  return list;
}

/**
 * Coach console (/coach), in the shared app look (athlete/look.css tokens + coach.css).
 * Athletes are wired to the live athlete data service, so what the coach sees and edits
 * here is the same data the phone app reads.
 */

type Heading = "dashboard" | "program" | "competing";
const HEADINGS: [Heading, string][] = [
  ["dashboard", "Dashboard"],
  ["program", "Program & planner"],
  ["competing", "Competing"],
];
const SUBNAV: Record<Heading, [string, string][]> = {
  dashboard: [["today", "Today"], ["clients", "Clients"], ["weeks", "Weeks"], ["socials", "Socials"], ["shop", "Shop"]],
  program: [["athlete", "Athlete"], ["calendar", "Calendar & block plan"], ["program", "Program"]],
  competing: [["calendar", "Calendar"], ["attempts", "Attempts"]],
};

function useForceRender() {
  const [, set] = useState(0);
  useEffect(() => {
    // Reading all athletes again brings them in one by one: the console follows a few times a second, not at each of them.
    let last = 0, timer = 0;
    const draw = () => { timer = 0; last = performance.now(); set((n) => n + 1); };
    const off = subscribeCoach(() => { if (timer) return; const early = 250 - (performance.now() - last); if (early > 0) timer = window.setTimeout(draw, early); else draw(); });
    return () => { off(); clearTimeout(timer); };
  }, []);
}

// Its own chunk: a coach without Nutrition never downloads it.
type SocialPage = typeof import("./coach/SocialView"); // its own chunk, fetched once the console stands
const NutritionModule = lazy(() => import("./coach/nutrition/NutritionModule"));

/** Auth gate: the console only renders once a coach is signed into Supabase. */
export function CoachConsole() {
  const [session, setSession] = useState<CoachSession | null | "loading" | "unreachable">("loading");
  useKeyboardRoom();
  useLeaveFields();
  useCoachMotion();
  useLayoutEffect(() => keepLook(true), []);
  // Null = this database has no Nutrition: everything works exactly as before.
  const [rights, setRights] = useState<StaffRights | null>(null);

  const load = async () => {
    setSession("loading"); // straight to the loading screen after signing in
    const early = coachSupabase.auth.getSession().then(async ({ data }) => { const id = data.session?.user.id; return id ? { id, rights: await loadStaffRights(id) } : null; }).catch(() => null);
    const answer = await withTimeout(openStaffSession(), SESSION_TIMEOUT_MS), s = answer === undefined ? "unreachable" : answer;
    if (s === "unreachable") { setSession(s); return; }
    if (s) await openRows(s.userId); // what this computer read last time: only what changed is read again
    let repair: (() => void) | null = null;
    const may = s ? (await withTimeout(early.then((e) => (e?.id === s.userId && e.rights ? e.rights : loadStaffRights(s.userId))), LOAD_TIMEOUT_MS)) ?? null : null;
    setRights(may);
    if (s && s.role === "coach" && may && !may.training) {
      // Nutrition only: no programs, nothing of Training is written.
      if (may.nutrition) await withTimeout(Promise.all([syncNutritionRoster(s), startPrivate(s.userId)]), LOAD_TIMEOUT_MS);
    } else if (s && s.role === "coach") {
      // Pull the coach's cloud programs into memory BEFORE the console renders, so
      // the builder/calendar show the same on every device.
      enableCoachProgramSync(s.userId);
      const programs = withTimeout(Promise.all([pullCoachPrograms(), startPrivate(s.userId)]), LOAD_TIMEOUT_MS);
      // Athlete dashboards live in memory only (not localStorage), so load them
      // before the console renders — otherwise it would flash blank profiles. A slow
      // database must never lock the coach out, so both steps are time-capped.
      const [roster] = await Promise.all([withTimeout(syncRoster(s), LOAD_TIMEOUT_MS), programs]), list = roster ?? [];
      // Make sure every builder program still holds the athlete's latest published
      // week (restores it from the backups if a stale version won somewhere) — in the
      // background, so it never delays opening the console.
      const ids = list.filter((a) => a.owned || a.shared).map((a) => a.athleteId);
      repair = () => void repairProgramsFromPublished(ids).catch(() => {});
    }
    setSession(s);
    repair?.();
  };
  useEffect(() => { void load(); }, []);
  // Back online: carry on by itself. Signed out elsewhere, or a session that ran out: the sign-in page.
  useEffect(() => {
    if (session !== "unreachable") return;
    const again = () => void load();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const { data } = coachSupabase.auth.onAuthStateChange((event) => { if (event !== "SIGNED_OUT") return; void wipeRows(); setSession((s) => (s && typeof s === "object" ? null : s)); });
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === "loading") {
    return (
      <div className="cc cc-loading" role="status" aria-label="Loading your athletes">
        <i style={{ height: 40, width: 260 }} />
        <i style={{ height: 34, width: "42%", marginTop: 36 }} />
        {[0, 1, 2, 3, 4, 5].map((k) => <i key={k} style={{ height: 64 }} />)}
      </div>
    );
  }
  if (session === "unreachable") {
    return (
      <div className="cc cc-login"><div className="cc-login-card">
        <img className="cc-emblem" src="/assets/logo-emblem-white.png" alt="" />
        <h1>No connection</h1>
        <p className="cc-sub">Your athletes can't be loaded right now. You're still signed in, and this page carries on as soon as there is internet.</p>
        <button className="cc-primary" style={{ marginTop: 22 }} onClick={() => void load()}>Try again</button>
      </div></div>
    );
  }
  if (!session) return <CoachLogin onSignedIn={load} />;
  if (session.role === "nutritionist") {
    return <NutritionConsole session={session} rights={rights} onSignOut={async () => { await signOutCoach(); setSession(null); }} />;
  }
  if (rights && !rights.training) return <NutritionOnly session={session} rights={rights} onSignOut={async () => { await signOutCoach(); setSession(null); }} />;
  return <ConsoleShell session={session} rights={rights} onSignOut={async () => { disableCoachProgramSync(); await signOutCoach(); setSession(null); }} />;
}

async function syncNutritionRoster(session: CoachSession) {
  const [coaches, list] = await Promise.all([listCoaches(), startNutritionCoachSync(session.userId)]);
  setCoaches(coaches);
  setRealAthletes(list);
}
/** A coach with only Nutrition never sees the training console. */
function NutritionOnly({ session, rights, onSignOut }: { session: CoachSession; rights: StaffRights; onSignOut: () => void }) {
  useForceRender();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  if (!rights.nutrition) return <div className="cc"><div className="cc-page"><h1>Nothing is switched on for you yet</h1><p className="cc-sub">Ask the head coach to give your account Training or Nutrition.</p><button className="cc-mini" style={{ marginTop: 18 }} onClick={onSignOut}>Sign out</button></div></div>;
  return <Suspense fallback={<div className="cc" />}><NutritionModule session={session} rights={rights} clients={getClients()} selectedId={selectedId} onSelect={setSelectedId} onSync={() => syncNutritionRoster(session)} onSignOut={onSignOut} /></Suspense>;
}

function CoachLogin({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await signInCoach(email, password);
    setBusy(false);
    if (res.ok) onSignedIn();
    else setError(res.error ?? "Sign-in failed.");
  };

  return (
    <div className="cc cc-login">
      <form onSubmit={submit} className="cc-login-card">
        <img className="cc-emblem" src="/assets/logo-emblem-white.png" alt="" />
        <h1>Coach console</h1>
        <p className="cc-sub">Sign in to manage your athletes.</p>
        <label>Email<input className="cc-db-search" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="noa@ssc.app" /></label>
        <label>Password<input className="cc-db-search" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <div role="alert" style={{ marginTop: 14, color: "var(--bad)", fontWeight: 500 }}>{error}</div>}
        <button className="cc-primary" style={{ marginTop: 22, width: "100%" }} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div>
  );
}

const RESYNC_MIN_MS = 3 * 60 * 1000;
const LOAD_TIMEOUT_MS = 20000;
const SESSION_TIMEOUT_MS = 12000; // an answer that never comes: say so, with a button, instead of loading forever
/** Resolve with the result, or undefined once `ms` passes (the work keeps running). */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
}
const NAV_KEY = "ssc.coach.nav";
const navToday = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
/** Resume the coach's last page on reopen, unless a new day has begun. */
function restoreNav(): { heading: Heading; sub: string } {
  try {
    const raw = localStorage.getItem(NAV_KEY);
    if (raw) {
      const s = JSON.parse(raw) as { heading?: Heading; sub?: string; date?: string };
      if (s.date === navToday() && s.heading && s.sub && SUBNAV[s.heading]?.some(([k]) => k === s.sub)) {
        return { heading: s.heading, sub: s.sub };
      }
    }
  } catch {
    /* ignore */
  }
  return { heading: "dashboard", sub: "today" }; // every day starts with what asks for attention
}

function ConsoleShell({ session, rights, onSignOut }: { session: CoachSession; rights: StaffRights | null; onSignOut: () => void }) {
  useForceRender();
  const [coachId, setCoachId] = useState<Coach["id"]>(session.code);
  const [heading, setHeading] = useState<Heading>(() => restoreNav().heading);
  const [sub, setSub] = useState<string>(() => restoreNav().sub);
  // Reopen the last athlete the coach was on (per device), so it's easy to pick
  // up where they left off instead of always jumping back to the first athlete.
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    try { return localStorage.getItem("ssc.coach.lastAthlete"); } catch { return null; }
  });
  useEffect(() => {
    try { if (selectedId) localStorage.setItem("ssc.coach.lastAthlete", selectedId); else localStorage.removeItem("ssc.coach.lastAthlete"); } catch { /* ignore */ }
  }, [selectedId]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQ, setPickerQ] = useState("");
  const [newAthleteSignal, setNewAthleteSignal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [module, setModule] = useModule(!!rights?.nutrition);

  // Re-pull every athlete's latest cloud data (logs, bodyweight, notes) + the
  // coach's own programs. Same thing that happens on load, on demand.
  const refreshAll = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([pullCoachPrograms(), syncPrivate()]);
      await syncRoster(session);
    } finally {
      setRefreshing(false);
    }
  };

  // Keep the console current with the cloud on its own: re-pull the roster +
  // programs whenever it's reopened or refocused. New athletes and programs
  // then appear without any manual refresh or cache clearing.
  // Throttled: focus + visibilitychange both fire on every window switch, and a full
  // resync reads every athlete + the coach's whole program row — doing that on each
  // click back into the window overloaded the (small) database.
  useEffect(() => {
    let last = Date.now();
    const resync = () => {
      freshenPrivate();
      if (Date.now() - last < RESYNC_MIN_MS) return;
      last = Date.now();
      void pullCoachPrograms();
      void syncPrivate();
      void syncRoster(session);
    };
    const onVis = () => { if (document.visibilityState === "visible") resync(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", resync);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", resync); };
  }, [session.userId, session.code]);

  // Remember the current page + day so a reopen resumes it (fresh each new day).
  useEffect(() => {
    try {
      localStorage.setItem(NAV_KEY, JSON.stringify({ heading, sub, date: navToday() }));
    } catch {
      /* storage may be unavailable */
    }
  }, [heading, sub]);

  const allClients = getClients();
  // The logged-in coach's OWN athletes drive the program pages + switcher; the
  // client board can still filter to other coaches for the head-coach overview.
  const myCoach = session.code;
  const isHead = rights ? rights.admin : /^noa/i.test(session.name);
  // Program work (build/edit) is limited to athletes this coach OWNS or was SHARED.
  // The Team + Clients boards, by contrast, use allClients (the whole team).
  const myAthletes = allClients.filter((c) => isMine(c, myCoach));
  // Archived: only under Clients, Archive (and in a backup).
  const everyone = getClients(undefined, { includeDisabled: true }), inBackup = everyone.filter((c) => c.owned || c.shared);
  const selected =
    allClients.find((c) => c.athleteId === selectedId) ??
    myAthletes[0] ??
    allClients[0];
  // The program section (program/calendar/profile) is private to the
  // athlete's own + shared coaches. Others still see all board/Team info, just not
  // the program itself.
  const canEditSelected = !!selected && (selected.owned || selected.shared);

  // Socials (0036): only when the database has it. null = not known yet, or not to be asked now.
  const [social, setSocial] = useState<boolean | null>(null), [news, setNews] = useState<News | null>(null);
  useEffect(() => { let gone = false; void coachHasSocial().then((on) => { if (!gone) setSocial(on); }).catch(() => {}); return () => { gone = true; }; }, [session.userId]);
  const [room, setRoom] = useState<SocialPage | null>(null);
  useEffect(() => {
    if (!social) return;
    const page = import("./coach/SocialView"); void page.then((m) => setRoom(m)).catch(() => {});
    return keepNews((n) => { setNews(n); void page.then((m) => m.warmRoom(session.userId)).catch(() => {}); });
  }, [social, session.userId]);
  useEffect(() => { if (!social) return; const t = setTimeout(() => void tidy().catch(() => {}), 15_000); return () => clearTimeout(t); }, [social]); // what is older than 20 days goes, for everyone
  useEffect(() => { if (social === false && sub === "socials") setSub("today"); }, [social, sub]);
  const onSocials = heading === "dashboard" && sub === "socials", fresh = social && !onSocials ? newsMark(news) : undefined;

  const phone = usePhone();
  const [installing, setInstalling] = useState(false), [notes, setNotes] = useState(notesOn);
  const live = <LiveNotes mine={myAthletes} everyone={everyone} head={isHead} myCoach={myCoach} userId={session.userId} on={notes} onOpen={() => { setModule("training"); show("dashboard", "today"); }} />;
  const show = (h: Heading, s: string) => { setHeading(h); setSub(s); window.scrollTo(0, 0); };
  // Picking an athlete on a page about everyone would change nothing on a phone, so it opens their program.
  const pickAthlete = (id: string) => {
    setSelectedId(id); setPickerOpen(false); setPickerQ("");
    if (phone && (heading === "dashboard" || (heading === "competing" && sub === "calendar"))) show("program", "program");
  };
  const backup = async () => {
    const all = inBackup, away = all.filter((c) => c.disabled && !isLoaded(c.athleteId)); // archived: not read until now
    if (away.length) await hydrateAthletesReadonly(away.map((c) => ({ athleteId: c.athleteId, userId: getAthleteUserId(c.athleteId)!, aside: true })));
    const list = all.filter((c) => isLoaded(c.athleteId)), missing = all.length - list.length;
    downloadBackup(list.map((c) => ({ athleteId: c.athleteId, name: c.name })));
    showToast(`Backup saved: ${list.length} athletes${missing ? `. ${missing} couldn't be read and are not in it.` : ""}`, missing ? 7000 : undefined);
  };
  const myPhoto = staffPhoto({ code: session.code, name: session.name });
  const changePhoto = () => void pickSquare().then((p) => setStaffPhoto(session.code, session.name, p)).then((ok) => showToast(ok ? "Your photo is changed" : "Not saved, there is no connection. Try again in a moment.", 4000));
  const moved = async (id: string) => { if (selectedId === id) setSelectedId(null); await syncRoster(session); };

  const go = (h: Heading) => {
    setHeading(h);
    setSub(SUBNAV[h][0][0]);
  };
  const openProgram = (athleteId: string) => {
    setSelectedId(athleteId);
    setHeading("program");
    setSub("program");
  };
  const openAthlete = (athleteId: string) => {
    setSelectedId(athleteId);
    setHeading("program");
    setSub("athlete");
  };

  const switcher = rights?.nutrition ? <ModuleSwitch value={module} onPick={setModule} /> : null;
  if (module === "nutrition") {
    return <Suspense fallback={<div className="cc" />}><NutritionModule onTraining={() => setModule("training")} session={session} rights={rights!} clients={myAthletes} selectedId={selected?.athleteId ?? null} onSelect={setSelectedId} onSync={() => syncRoster(session)} onSignOut={onSignOut} switcher={switcher} />{live}</Suspense>;
  }

  return (
    <div className="cc">
      <header className="cc-bar">
        {switcher ?? <img className="cc-emblem" src="/assets/logo-emblem-white.png" alt="Specific Strength Coaching" />}
        <nav className="cc-seg cc-center">
          {HEADINGS.map(([h, label]) => (
            <button key={h} className="cc-tab" aria-current={heading === h} onClick={() => go(h)}>
              {label}{h === "dashboard" && heading !== h && fresh && <Mark n="dot" className="cc-new" />}
            </button>
          ))}
        </nav>
        <div className="cc-athlete-switch">
          <button className="cc-athlete-chip" onClick={() => setPickerOpen((o) => !o)} title="Switch athlete">
            <Avatar src={selected?.avatar} name={selected?.name ?? "?"} size={34} />
            <span className="cc-chip-name">{selected?.name ?? "No athlete"}</span>
            <Icon name="down" className="sm" />
          </button>
          {pickerOpen && (
            <>
              <div className="cc-picker-backdrop" onClick={() => setPickerOpen(false)} />
              <div className="cc-athlete-menu">
                <input className="cc-db-search" autoFocus={!phone} placeholder="Search athletes…" value={pickerQ} onChange={(e) => setPickerQ(e.target.value)} />
                <div className="cc-athlete-menu-list">
                  {myAthletes
                    .filter((c) => c.name.toLowerCase().includes(pickerQ.toLowerCase()))
                    .map((c) => (
                      <div key={c.athleteId} className="cc-athlete-menu-row">
                        <button
                          className={`cc-athlete-menu-item${c.athleteId === selected?.athleteId ? " cc-current" : ""}`}
                          style={{ flex: 1 }}
                          onClick={() => pickAthlete(c.athleteId)}
                        >
                          <Avatar src={c.avatar} name={c.name} size={26} />
                          <span>{c.name}</span>
                        </button>
                      </div>
                    ))}
                </div>
                <button className="cc-athlete-menu-new" onClick={() => { setPickerOpen(false); setHeading("program"); setSub("athlete"); setNewAthleteSignal((n) => n + 1); }}>+ New athlete</button>
              </div>
            </>
          )}
        </div>
        <button
          className={`cc-round cc-refresh${refreshing ? " cc-refreshing" : ""}`}
          title="Refresh: pull every athlete's latest logs from the cloud"
          aria-label={refreshing ? "Refreshing" : "Refresh"}
          onClick={() => void refreshAll()}
          disabled={refreshing}
        >
          <Icon name="redo" />
        </button>
        <div className="cc-athlete-switch cc-account">
          <button className="cc-athlete-chip" aria-label={`${session.name}, account`} aria-expanded={accountOpen} onClick={() => setAccountOpen((o) => !o)}>
            <Avatar src={myPhoto} name={session.name} size={44} />
          </button>
          {accountOpen && (
            <>
              <div className="cc-picker-backdrop" onClick={() => setAccountOpen(false)} />
              <div className="cc-athlete-menu">
                <div className="cc-menu-who">{session.name}</div>
                <button
                  className="cc-athlete-menu-item"
                  title="Saves every athlete's logs and your programs as one file on this computer"
                  onClick={() => { void backup(); setAccountOpen(false); }}
                >
                  <Icon name="bag" className="sm" />Download a backup
                </button>
                <button className="cc-athlete-menu-item" onClick={() => { setAccountOpen(false); changePhoto(); }}><Icon name="brush" className="sm" />Change my photo</button>
                <button className="cc-athlete-menu-item" onClick={() => { setAccountOpen(false); show("dashboard", "exercises"); }}><Icon name="book" className="sm" />Exercise list</button>
                <button className="cc-athlete-menu-item" onClick={() => { setAccountOpen(false); openAppearance(); }}><Icon name="moon" className="sm" />Appearance</button>
                {!phone && <button className="cc-athlete-menu-item" role="switch" aria-checked={notes} title="A small card in the corner when something new comes in on Today" onClick={() => { setNotesOn(!notes); setNotes(!notes); }}><Icon name="bell" className="sm" />Live notes<small className="cc-onoff">{notes ? "On" : "Off"}</small></button>}
                <button className="cc-athlete-menu-item" onClick={onSignOut}><Icon name="out" className="sm" />Sign out</button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* On a phone the Dashboard pages are in the bottom bar and under More. */}
      {!(phone && (heading === "dashboard" || (sub === "program" && selected && canEditSelected))) && (
        <div className="cc-subnav">
          {SUBNAV[heading].filter(([s]) => s !== "socials" || social).map(([s, label]) => (
            <button key={s} className="cc-subtab" aria-current={sub === s} onClick={() => setSub(s)}>
              {phone && s === "calendar" ? "Calendar" : label}{s === "socials" && fresh && <Mark n={fresh} className="cc-new" />}
            </button>
          ))}
        </div>
      )}
      <NetBar />

      {heading === "dashboard" && sub === "today" && (
        <TodayView mine={myAthletes} head={isHead} myCoach={myCoach} onOpenProgram={openProgram} onOpenAthlete={openAthlete} onSeeCoach={(id) => { setCoachId(id); show("dashboard", "clients"); }} />
      )}
      {heading === "dashboard" && sub === "clients" && (
        <ClientsView coachId={coachId} setCoachId={setCoachId} onOpenProgram={openProgram} onOpenAthlete={openAthlete} onSelect={setSelectedId} head={isHead} onMoved={moved} />
      )}
      {heading === "dashboard" && sub === "weeks" && (
        <WeeksGridView roster={myAthletes} onOpenProgram={openProgram} onSelect={setSelectedId} />
      )}
      {heading === "dashboard" && sub === "exercises" && <ExercisesView />}
      {onSocials && social && room && <room.SocialView userId={session.userId} onSeen={() => setNews(null)} />}
      {heading === "dashboard" && sub === "shop" && <ShopView coachId={myCoach} head={isHead} />}
      {heading === "program" && sub !== "athlete" && selected && !canEditSelected && (
        <div className="cc-page">
          <div className="cc-panel cc-corner" style={{ position: "relative", padding: 28, maxWidth: 520 }}>
            <i />
            <div className="cc-side-k">Program is private</div>
            <p style={{ font: "400 14px/1.6 var(--font-body)", color: "var(--muted)", margin: "10px 0 0" }}>
              {selected.name} is another coach's athlete. You can see all their scores and info under Clients, but their program, weeks and planner stay with their coach. Ask that coach to <strong>share</strong> them with you if you need to help.
            </p>
          </div>
        </div>
      )}
      {heading === "program" && sub === "program" && selected && canEditSelected && (
        <ProgramPage
          key={selected.athleteId}
          athleteId={selected.athleteId}
          athleteName={selected.name}
          avatar={selected.avatar}
          live={selected.live}
          coachName={session.name}
          pages={[{ label: "Athlete", open: () => setSub("athlete") }, { label: "Calendar", open: () => setSub("calendar") }]}
        />
      )}
      {heading === "program" && sub === "calendar" && selected && canEditSelected && (
        <BlockPlanView
          key={selected.athleteId}
          athleteId={selected.athleteId}
          athleteName={selected.name}
          avatar={selected.avatar}
          onOpenBuilder={() => setSub("program")}
        />
      )}
      {heading === "program" && sub === "athlete" && selected && (
        <AthleteProfileView
          client={selected}
          canEdit={canEditSelected}
          coachUserId={session.userId}
          newSignal={newAthleteSignal}
          roster={myAthletes}
          onSelect={setSelectedId}
          onRosterChange={() => void syncRoster(session)}
          head={isHead}
          onMoved={moved}
        />
      )}
      {heading === "competing" && sub === "calendar" && <CompetingView coachId={myCoach} />}
      {heading === "competing" && sub === "attempts" && selected && (
        <AttemptsView key={selected.athleteId} athleteId={selected.athleteId} athleteName={selected.name} avatar={selected.avatar} />
      )}

      <PhoneNav
        items={[
          { label: "Today", icon: "home", on: heading === "dashboard" && sub === "today", go: () => show("dashboard", "today") },
          { label: "Clients", icon: "list", on: heading === "dashboard" && sub === "clients", go: () => show("dashboard", "clients") },
          { label: "Weeks", icon: "cal", on: heading === "dashboard" && sub === "weeks", go: () => show("dashboard", "weeks") },
          { label: "Program", icon: "bar", on: heading === "program", go: () => show("program", "program") },
        ]}
        moreOn={heading === "competing" || (heading === "dashboard" && ["exercises", "shop", "socials"].includes(sub))}
        moreNew={fresh}
        more={(close) => {
          const to = (s: string) => () => { close(); show("dashboard", s); };
          return <>
            <MoreWho name={session.name} photo={myPhoto} />
            {social && <MoreItem icon="team" on={onSocials} n={fresh} onClick={to("socials")} hint="The sets athletes share, and what you post for them">Socials</MoreItem>}
            <MoreItem icon="cup" on={heading === "competing"} onClick={() => { close(); show("competing", "calendar"); }} hint="Meets, and the attempts for them">Competing</MoreItem>
            <MoreItem icon="bag" on={heading === "dashboard" && sub === "shop"} onClick={to("shop")}>Shop</MoreItem>
            {rights?.nutrition && <MoreItem icon="food" onClick={() => { close(); setModule("nutrition"); window.scrollTo(0, 0); }}>Open Nutrition</MoreItem>}
            <hr />
            {canInstall() && <MoreItem icon="home" onClick={() => { close(); setInstalling(true); }}>Put this on my home screen</MoreItem>}
            <MoreItem icon="down" onClick={() => { close(); void backup(); }} hint="Every athlete's logs and your programs, as one file">Download a backup</MoreItem>
            <MoreItem icon="brush" onClick={() => { close(); changePhoto(); }} hint="For your athletes and the other coaches">Change my photo</MoreItem>
            <MoreItem icon="book" on={heading === "dashboard" && sub === "exercises"} onClick={to("exercises")} hint="Fills itself while you write programs">Exercise list</MoreItem>
            <MoreItem icon="moon" onClick={() => { close(); openAppearance(); }} hint="Light, dark or along with your phone">Appearance</MoreItem>
            <MoreItem icon="out" onClick={() => { close(); onSignOut(); }}>Sign out</MoreItem>
          </>;
        }}
      />
      {live}
      <PhotoAsk have={!!myPhoto} id={session.code} onAdd={changePhoto} />
      {installing && <InstallSheet onClose={() => setInstalling(false)} />}
    </div>
  );
}

/* --------------------------------------------------------------- Clients --- */
type DueFilter = "all" | "due" | "overdue";
type SortMode = "urgent" | "name" | "adherence";
const needsWeek = (r: ClientRow) => !r.checked && (r.due.flagged || (r.due.days !== null && r.due.days <= 7));
function ClientsView({
  coachId,
  setCoachId,
  onOpenProgram,
  onOpenAthlete,
  onSelect,
  head,
  onMoved,
}: {
  coachId: string;
  setCoachId: (id: string) => void;
  onOpenProgram: (athleteId: string) => void;
  onOpenAthlete: (athleteId: string) => void;
  onSelect: (athleteId: string) => void;
  head: boolean;
  onMoved: (athleteId: string) => Promise<unknown>;
}) {
  const [scope, setScope] = useState<string>(coachId); // "all", "archive" or a coachId
  const [moving, setMoving] = useState<ClientRow | null>(null), away = archived().length, wrong = getClients().filter((c) => c.onlyHere && (c.owned || head));
  const [dueFilter, setDueFilter] = useState<DueFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("urgent");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [notesFor, setNotesFor] = useState<{ athleteId: string; name: string } | null>(null);

  useEffect(() => setScope(coachId), [coachId]);

  // Not memoised: a sync, a note or a published week must show up here right away.
  let clients = scope === "archive" ? [] : getClients(scope === "all" ? undefined : scope);
  if (dueFilter === "due") clients = clients.filter(needsWeek);
  if (dueFilter === "overdue") clients = clients.filter((r) => r.due.flagged);
  if (sortMode === "urgent") clients.sort((a, b) => a.rank - b.rank);
  else if (sortMode === "name") clients.sort((a, b) => a.name.localeCompare(b.name));
  else clients.sort((a, b) => a.adherence - b.adherence);

  const weeksToWrite = clients.filter(needsWeek).length;
  const flagged = clients.filter((r) => r.due.flagged).length;

  const toggle = (id: string) => { onSelect(id); setExpanded(expanded === id ? null : id); };
  const phone = usePhone();
  const row = (c: ClientRow) => (
    <div key={c.athleteId} className="cc-client">
      <div className="cc-client-row" onClick={() => (phone ? onOpenProgram(c.athleteId) : toggle(c.athleteId))}>
        <div className="cc-person">
          <button className="cc-plain" title="Open athlete profile" onClick={(e) => { e.stopPropagation(); onOpenAthlete(c.athleteId); }}>
            <Avatar src={c.avatar} name={c.name} size={44} />
          </button>
          <div>
            <b>{c.name}</b>
            <span className="cc-cell-s">{[c.streak > 0 ? `🔥 ${c.streak} day${c.streak === 1 ? "" : "s"}` : "No streak", c.competing ? "competing" : ""].filter(Boolean).join(", ")}</span>
            {c.externals && <span className="cc-ext-new" title={`Outside training, new: ${c.externals}`}>{c.externals}</span>}
          </div>
        </div>
        <div className="cc-q cc-c-today"><div className="cc-cell-k">{soft(c.session.title)}</div><div className="cc-cell-s">{c.session.detail}</div></div>
        <div className="cc-q cc-c-last"><div className="cc-cell-k">{c.lastLogged.what}</div><div className="cc-cell-s">{c.lastLogged.when}</div></div>
        <div className="cc-q cc-adh">
          <span className="cc-cell-k">{c.adherence}%</span>
          <div className="cc-bar-track"><div className="cc-bar-fill" style={{ width: `${c.adherence}%`, background: c.adherence < 60 ? "var(--warn)" : undefined }} /></div>
        </div>
        <div className="cc-due">
          <div className={`cc-cell-k ${c.due.flagged ? "cc-hot" : c.checked ? "cc-ok" : "cc-soon"}`}>{soft(c.due.label)}</div>
          <div className="cc-cell-s">{c.due.sub}</div>
        </div>
        <div className="cc-q cc-cn" onClick={(e) => e.stopPropagation()}>
          <input
            key={c.note}
            className="cc-note-input"
            defaultValue={c.note}
            placeholder="Private note"
            aria-label={`Private note for ${c.name}, only you see this`}
            onBlur={(e) => { if (e.target.value !== c.note) setCoachNote(c.athleteId, e.target.value); }}
          />
        </div>
        <div className="cc-row-actions" onClick={(e) => e.stopPropagation()}>
          <button className="cc-open" onClick={() => onOpenProgram(c.athleteId)}>Open</button>
          <button className={`cc-ico${c.ping ? " cc-unread" : ""}`} title={c.ping ? "Notes, unread message" : "Notes"} aria-label={`Notes for ${c.name}${c.ping ? ", unread message" : ""}`} onClick={() => setNotesFor({ athleteId: c.athleteId, name: c.name })}><Icon name="list" /></button>
          <button className={`cc-ico${expanded === c.athleteId ? " cc-up" : ""}`} title="Athlete input" aria-label={`Athlete input for ${c.name}`} aria-expanded={expanded === c.athleteId} onClick={() => toggle(c.athleteId)}><Icon name="down" /></button>
          {!phone && <Menu button={<Icon name="more" className="sm" />} title={`More for ${c.name}`}>{(close) => <>
            {(c.owned || head) && <MenuItem icon="swap" hint="They write the program from then on" onClick={() => { close(); setMoving(c); }}>Move to another coach</MenuItem>}
            <MenuItem icon="hide" hint="Off your list, nothing is removed" onClick={() => { close(); archive(c); }}>Archive</MenuItem>
          </>}</Menu>}
        </div>
      </div>
      {expanded === c.athleteId && <ClientDetail c={c} head={head} onMoved={onMoved} />}
    </div>
  );
  const group = (title: string, rows: ClientRow[]) => rows.length > 0 && (
    <section><h2 className="cc-grp">{title}<span>{rows.length}</span></h2>{rows.map(row)}</section>
  );

  return (
    <div className="cc-page">
      <InstallHint />
      <div className="cc-head-row">
        <div>
          <h1>Clients</h1>
          <p className="cc-sub">Who trained, and whose program is running out.</p>
        </div>
        {scope !== "archive" && <div className="cc-stats">
          <Stat k="Athletes" v={clients.length} />
          <Stat k="Weeks to write" v={weeksToWrite} />
          <Stat k="Overdue" v={flagged} hot={flagged > 0} />
        </div>}
      </div>

      <PhoneFold title={scope === "archive" ? "Archive" : `${scope === "all" ? "All coaches" : [...COACHES, ...NUTRITIONISTS.map((n) => ({ id: n.code, name: n.name }))].find((c) => c.id === scope)?.name.split(" ")[0] ?? "Coach"}, ${{ all: "everyone", due: "needs a week", overdue: "overdue" }[dueFilter]}`}><div className="cc-filters">
        <div className="cc-chips">
          <button className="cc-chip" aria-current={scope === "all"} onClick={() => setScope("all")}>All coaches</button>
          {COACHES.map((c) => (
            <button key={c.id} className="cc-chip" aria-current={scope === c.id} onClick={() => { setScope(c.id); setCoachId(c.id); }}>
              {c.name.split(" ")[0]}
            </button>
          ))}
          {NUTRITIONISTS.map((n) => <button key={n.code} className="cc-chip" aria-current={scope === n.code} onClick={() => setScope(n.code)}>{n.name.split(" ")[0]}</button>)}
          <button className="cc-chip" aria-current={scope === "archive"} onClick={() => setScope("archive")}>Archive{away > 0 && ` ${away}`}</button>
        </div>
        {scope !== "archive" && <div className="cc-chips">
          <select className="cc-sel" aria-label="Show" value={dueFilter} onChange={(e) => setDueFilter(e.target.value as DueFilter)}>
            <option value="all">Everyone</option><option value="due">Needs a week</option><option value="overdue">Overdue</option>
          </select>
          <select className="cc-sel" aria-label="Order" value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)}>
            <option value="urgent">Needs program first</option><option value="name">By name</option><option value="adherence">By adherence</option>
          </select>
        </div>}
      </div></PhoneFold>

      {wrong.length > 0 && scope !== "archive" && <div className="cc-wrong"><p>These were put with another coach in your own list only. Move them, and that coach really gets them.</p>
        {wrong.map((c) => <button key={c.athleteId} type="button" className="cc-mini" onClick={() => setMoving(c)}>{c.name} to {COACHES.find((x) => x.id === c.coachId)?.name.split(" ")[0]}</button>)}</div>}

      {scope === "archive" ? <ArchiveList /> : <>
      <div className="cc-board-head">
        <span>Athlete</span><span>Session</span><span>Last logged</span><span>Adherence</span><span>Program</span><span className="cc-cn">Note</span><span />
      </div>
      {sortMode === "urgent" ? <>{group("Needs a week", clients.filter(needsWeek))}{group("On track", clients.filter((r) => !needsWeek(r)))}</> : clients.map(row)}
      {clients.length === 0 && <p className="cc-placeholder">Nobody here right now.</p>}
      {away > 0 && <button type="button" className="cc-xbtn cc-td-all" onClick={() => { setScope("archive"); window.scrollTo(0, 0); }}>Archive, {away} athlete{away === 1 ? "" : "s"}</button>}
      </>}
      {moving && <MoveModal c={moving} onDone={onMoved} onClose={() => setMoving(null)} />}

      {notesFor && (
        <NotesPopup athleteId={notesFor.athleteId} athleteName={notesFor.name} onClose={() => setNotesFor(null)} />
      )}
    </div>
  );
}

function ClientDetail({ c, head, onMoved }: { c: ClientRow; head: boolean; onMoved: (athleteId: string) => Promise<unknown> }) {
  const phone = usePhone();
  const today = new Date().toLocaleDateString("sv-SE");
  const upcoming = c.opts.filter((o) => o.date >= today).slice(0, 8); // past meets can't be entered any more
  return (
    <div className="cc-detail-full">
      {phone && (
        <div className="cc-c-more">
          <div className="cc-cell-s">Today</div>
          <div className="cc-cell-k">{soft(c.session.title)}{c.session.detail ? `, ${c.session.detail}` : ""}</div>
          <label className="cc-cell-s" htmlFor={`note-${c.athleteId}`}>Private note, only you see this</label>
          <PhoneNote id={`note-${c.athleteId}`} value={c.note} onSave={(v) => setCoachNote(c.athleteId, v)} />
        </div>
      )}
      {/* Same profile panels as Program & Planner → Athlete. */}
      <AthletePanels client={c} />

      {/* Coach-only controls that don't live on the profile page. */}
      <div className="cc-profile-grid" style={{ marginTop: 14 }}>
        <div className="cc-panel cc-corner" style={{ position: "relative" }}>
          <i />
          <div className="cc-side-k">Coach controls</div>
          <button className="cc-switch" style={{ marginTop: 12 }} aria-pressed={c.hideMaxes} onClick={() => setHideMaxes(c.athleteId, !c.hideMaxes)}>
            <span className="cc-knob"><i /></span>
            <span className="cc-sw-txt">
              1RM and e1RM {c.hideMaxes ? "hidden" : "visible"}
              <span className="cc-sw-sub">Their app hides estimated maxes — logging and tonnage stay.</span>
            </span>
          </button>
          <RosterButtons c={c} head={head} onMoved={onMoved} />
        </div>

        <div className="cc-panel cc-corner" style={{ position: "relative" }}>
          <i />
          <div className="cc-side-k">Meets, opt in for them</div>
          <div className="cc-opt-list" style={{ marginTop: 10 }}>
            {upcoming.length ? (
              upcoming.map((o) => (
                <button
                  key={o.id}
                  className="cc-switch"
                  aria-pressed={o.opted}
                  onClick={() => toggleOpt(c.athleteId, o.id, !o.opted)}
                  title={o.opted ? "Only the coach can withdraw an entry" : "Opt this athlete in"}
                >
                  <span className="cc-knob"><i /></span>
                  <span className="cc-sw-txt">
                    {o.name}
                    <span className="cc-sw-sub">{fmtDate(o.date)}, {o.level === "international" ? "international" : "national"}</span>
                  </span>
                </button>
              ))
            ) : (
              <div className="cc-cell-s">No upcoming meets on the calendar.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ bits --- */
function Stat({ k, v, hot = false }: { k: string; v: number | string; hot?: boolean }) {
  return (
    <div className={`cc-stat${hot ? " cc-hot" : ""}`}>
      <div className="cc-stat-v">{v}</div>
      <div className="cc-stat-k">{k}</div>
    </div>
  );
}
function fmtDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}`;
}
