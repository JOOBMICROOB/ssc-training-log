import { LOCALE, T } from "../i18n";
import { nameKey, sameExercise } from "../program/exerciseNames";
import { NOTE_MAX, reportedDuring, type Externals, type ExternalsMap } from "../program/externals";
import seed from "./athleteSeed.json";
import { supabase, coachSupabase } from "../supabase";
import { computeAdherence, currentWeekWindow, type AdherenceView, type Weekday } from "../calc/adherence";
import { bwChart, type BwEntry, type BwModel, type BwRange } from "../calc/bwChart";
import { fmtKg } from "../calc/records";
import { DEFAULT_WEEK } from "../program/seedProgram";
import { deriveRecords, type Baseline } from "../program/deriveRecords";
import {
  getSession,
  getWeek,
  getMonth,
  dueSoFarAdherence,
  fullWeekCounts,
  addDays,
  type ProgramLogs,
  type Session,
  type WeekDay,
  type MonthCell,
  type SetLog,
  type DayLog,
  type CardioLog,
  type WeekTemplate,
  type DayTemplate,
  type MainLift,
  fmtLastSet,
  summarizeLastSets,
  openRpes,
  openWork,
  partLogged,
  type SessionOption,
  type ExerciseTemplate,
  prescribedKg,
  setLogged,
  setNotDone,
} from "../program/program";
import { addSeason, CALENDAR_2027, meetAhead, meetIsOver, type Meet, officialNames } from "./meets";
import { epleyE1rm } from "../calc/epley";
import { DONE_FROM, walkStreak, type Streak, type StreakDay } from "../calc/streak";
import { mergeBlockNotes, type BlockNote } from "../program/blockNotes";
import { readRows, type ReadRows } from "./rowCache";
import { before, rebase, same } from "./unsent";
import { mergeGyms, liveGyms, mainGymId, isGymSpecific, type Gym, type GymState, type GymType } from "../program/gyms";

/**
 * Athlete dashboard data.
 *
 * This is the single source the dashboard renders from. Today it's stored per
 * athlete in localStorage (seeded blank). When the coach
 * dashboard exists it writes the same shape into Supabase — profile, program,
 * PRs, totals, coach note — and the athlete sees it here. Athlete-side inputs
 * (bodyweight logs, the weekly check-in) are written back the same way.
 */

export type CheckinScores = {
  training: number; sleep: number; nutrition: number;
  stress: number; overall: number; motivation: number; pain: number;
};

/** A week's pain alternative: one extra session, not tied to a day, that the athlete
 *  may swap in for ONE training day of that week when pain is too high. */
export type PainAlt = { exercises: ExerciseTemplate[]; note?: string };

export type DashboardData = {
  weekStartsOn: Weekday;
  blockStart: string | null;
  program: { blockName: string; weekName?: string };
  // Best competition lifts (kg strings) — coach-entered on the profile.
  compPr?: { squat: string; bench: string; deadlift: string };
  athlete: {
    firstName: string;
    welcomeSub: string;
    sex: "male" | "female";
    age: string;
    goalClass: string;
    bodyweightTile: string;
    trainingAge: string;
    avatar?: string; // data URL of the profile picture
    freeTeeUsed?: boolean; // coach-set: has the athlete already claimed their free tee
  };
  nextSession: { status: string; title: string };
  metrics: { setsDone: number; setsTotal: number; rpeDone: number; rpeTotal: number };
  totals: { gym: string; gymDelta: string; comp: string; compNote: string };
  prs: { lift: string; key?: string; value: string; date: string; delta: string }[];
  gl: { current: string; best: string; goal?: string; note: string };
  bodyweight: { value: string; classLabel: string; note: string; tooltip: string; inputValue: string };
  bwRange: BwRange;
  bwEntries: BwEntry[];
  // Weigh-ins taken out again (date → ms). Without it the union-merge would bring them back.
  bwRemoved?: Record<string, number>;
  coach: { name: string; role: string };
  // Stamped onto the athlete by their nutritionist's console when they're a
  // nutrition client — drives the dashboard "Nutritionist" card (name + photo).
  nutritionist?: { name: string; role: string; photo?: string };
  shop: { sub: string };
  // Coach-managed catalogue + the athlete's request (they collect kit at the gym).
  shopProducts: {
    id: string;
    name: string;
    desc: string;
    price: number; // €, paid price
    sized: boolean; // apparel needs a size; a bottle does not
    freeEligible?: boolean; // first one free while the athlete still has their free tee
    images: string[]; // 1–3 product photos
  }[];
  shopOrder: { size: string; cart: Record<string, number>; note: string };
  // The order the athlete last sent to the coach (so the coach sees it).
  shopSubmitted?: ShopOrder;
  /** Every order that was sent (the last 20), so a second one never pushes away one that is still open. `shopSubmitted` = the last. */
  shopOrders?: ShopOrder[];
  // Coach-managed competition calendar + the athlete's opt-ins (coach follows up).
  competitions: Meet[];
  optedInComps: string[];
  checkin: { weekStart: string | null; submitted: boolean; scores: CheckinScores; note: string; /** the week the old scores belong to */ scoresWeek?: string | null };
  // What plays outside training, one report per week (lib/program/externals.ts); it took the place of
  // the scores in `checkin`, which stay as they were. `externalsSeen`: week → when the coach saw it.
  externals?: ExternalsMap;
  externalsSeen?: Record<string, number>;
  programLogs: ProgramLogs;
  // The template each logged date was recorded against, snapshotted the first time
  // the athlete logs that day. Logs are keyed by exercise position, so reading them
  // against a later coach-edited week misaligns them (sessions read blank/unlogged).
  // Rendering a logged date against its frozen day keeps every session intact for
  // good; unlogged dates still follow the live published week. Unioned on sync.
  loggedDays?: Record<string, DayTemplate>;
  // Per-date "clear" tombstones (date → ms when the coach wiped that day's logs).
  // On sync the higher clear wins for that date: any log/frozen snapshot older than
  // it is dropped, so a "clear this week" can't be resurrected by a stale device.
  // A fresh log written after the clear still survives (it carries the same clear).
  logClears?: Record<string, number>;
  // Weekly template published by the coach. Absent → the built-in DEFAULT_WEEK.
  // Legacy single week — kept as a fallback; publishedWeeks (dated) is preferred.
  programWeek?: WeekTemplate;
  // Dated weeks the coach published, keyed by each week's start date. The app
  // resolves the week whose start is on/before a given date, so making weeks in
  // advance never changes what's "current" — the date does.
  publishedWeeks?: Record<string, { week: WeekTemplate; blockName?: string; weekName?: string; pain?: PainAlt }>;
  // The coach's notes per block (e.g. a Loom summary), split per lift. Keyed by the
  // coach's block id; merged per block by updatedAt so no device can drop a newer one.
  blockNotes?: Record<string, BlockNote>;
  // Bumped whenever the coach clears the program. On sync, the side with the
  // higher epoch wins publishedWeeks outright (no union), so a "clear" can't be
  // resurrected by stale weeks still sitting on the server.
  programEpoch?: number;
  // Weekly adherence snapshots — the score the coach tracks over time.
  adherenceHistory: { weekStart: string; percent: number }[];
  lastSnapshotWeek: string | null;
  // Notes the athlete sends the coach. `checkedAt` is set when the coach marks it
  // read — that starts the 4-week window before it drops off the athlete's screen
  // (the coach keeps it forever).
  // `deleted` = tombstone keys for single removed notes; `wipe` = a timestamp
  // that clears every note sent before it. Both survive the union-merge so a
  // cached copy on any device can't resurrect a delete. `sentAt` (ms) lets a
  // note outlive a wipe only if it was sent afterwards.
  notes: { tags: string[]; sent: { id?: string; date: string; text: string; checkedAt?: string; sentAt?: number }[]; deleted?: string[]; wipe?: number };
  // Week-lock: future weeks blur until the athlete keeps ≥50% logging in the
  // week before them. Coach-controlled — off for good (weekLockOff) or unlocked
  // for specific week-starts (weekLockBypass), so the coach can grant access.
  weekLockOff?: boolean;
  weekLockBypass?: string[];
  // Streak only counts training days on/after this date — so backfilled history
  // (weeks logged in retrospect) never inflates the streak.
  streakStart?: string;
  // Days the coach froze (a missed day that must not break the streak). Keyed by
  // date; newest `at` wins on sync so an un-freeze survives a stale device too.
  streakFreezes?: Record<string, { on: boolean; at: number }>;
  // Where the athlete trains (athlete-owned, see lib/program/gyms).
  gyms?: GymState;
  // Web-push subscription (PushSubscription JSON) so the coach's publish can send
  // this athlete a notification. Written by their device when they opt in.
  pushSub?: unknown;
  // Attempt plans per meet (coach-authored). Stored on the athlete so the athlete
  // sees their attempts + the coach's live meet-day ticks. Keyed by competition id.
  attemptPlans?: Record<string, unknown>;
  // The athlete's A/B session pick per date, when a day has an Option B.
  sessionChoice?: Record<string, SessionOption>;
  // Coach-set time off + events for this athlete — shown on the coach calendar
  // and on the athlete's own calendar + dashboard. `endDate` (inclusive) makes a
  // multi-day span like a holiday; omit it for a single-day event.
  events?: AthleteEvent[];
};

export type ShopOrder = { at: string; size: string; cart: Record<string, number>; note: string };
export type AthleteEvent = { id: string; date: string; endDate?: string; type: "vacation" | "event"; title: string };

/** The flat view the UI renders: raw data plus computed adherence + bw chart. */
export type DashboardModel = DashboardData & {
  adherence: AdherenceView;
  checkinStatus: string;
  weeklySubmitted: boolean;
  bw: BwModel;
  bwLoggedToday: boolean;
  todayCard: { label: string; title: string; sub: string; done: boolean; rest: boolean; part: string }; // part: "12 of 16 sets"
  blockLabel: string;
  compCountdown: string; // "<meet> in 3 weeks" if opted in, else "" (blank)
  bodyweightAvg4w: string;
  streak: number; // training days done in a row (lib/calc/streak.ts)
  streakOpen: string | null; // a session of the last two days that can still be logged for it
};

export type LogResult =
  | { status: "added" | "overwritten" }
  | { status: "exists"; existingKg: number }
  | { status: "invalid" };

const SEED = seed as unknown as DashboardData;
const DEFAULT_MEETS: Meet[] = [...SEED.competitions, ...CALENDAR_2027];

// The per-athlete DEFAULT: the generic structure (shop, coach, check-in defaults) with
// everything athlete-specific empty. The seed JSON holds no real person's numbers, so
// nothing can leak into an athlete whose own data hasn't loaded yet.
const BLANK: DashboardData = {
  ...SEED,
  program: { blockName: "" },
  athlete: { ...SEED.athlete, firstName: "ATHLETE", welcomeSub: "" },
  blockStart: null,
  bwEntries: [],
  prs: [],
  compPr: { squat: "", bench: "", deadlift: "" },
  totals: { gym: "—", gymDelta: "", comp: "—", compNote: "First competition still to come" },
  gl: { current: "—", best: "—", note: "" },
  adherenceHistory: [],
  lastSnapshotWeek: null,
  optedInComps: [],
  programLogs: {},
  loggedDays: {},
  publishedWeeks: {},
  programWeek: undefined,
  notes: { ...SEED.notes, sent: [] },
};

const key = (athleteId: string) => `ssc.dashboard.${athleteId}`;
const listeners = new Set<() => void>();

// Where dashboards live. On an athlete's phone: localStorage (their own one, works
// offline). On a coach / nutritionist device the console holds EVERY athlete, and
// ~30 full dashboards blew the ~5 MB localStorage quota — after which nothing could
// be saved (vanishing weeks, blanked profiles). So in staff mode those copies live
// in memory only; Supabase is the truth and is re-pulled on every console open.
// The device's own signed-in athlete (if any) always stays in localStorage.
let staffMode = false;
let ownAthleteId: string | null = null;
const memDash = new Map<string, string>();
const inMemory = (athleteId: string) => staffMode && athleteId !== ownAthleteId;
function readDash(athleteId: string): string | null {
  return inMemory(athleteId) ? memDash.get(athleteId) ?? null : spill.get(athleteId) ?? localStorage.getItem(key(athleteId));
}
// A phone without room left: what is logged stays here while the app is open, and still goes to the cloud.
const spill = new Map<string, string>();
// Which version of the cloud a copy in memory is, to the letter. Any change here, an own edit too, makes it unknown again.
const heldAt = new Map<string, string>();
function writeDash(athleteId: string, data: unknown) { writeDashText(athleteId, JSON.stringify(data)); }
function writeDashText(athleteId: string, json: string) {
  heldAt.delete(athleteId);
  if (inMemory(athleteId)) memDash.set(athleteId, json);
  else try { localStorage.setItem(key(athleteId), json); spill.delete(athleteId); } catch { spill.set(athleteId, json); }
}
// What an athlete's row was before the first change that didn't reach the cloud yet. There is one = something still has to be
// sent. On a phone it is stored, so closing the app in a gym without signal loses nothing; on a coach's computer in memory.
const baseKey = (athleteId: string) => `ssc.base.${athleteId}`;
const baseMem = new Map<string, string>();
const baseOf = (athleteId: string): string | null => baseMem.get(athleteId) ?? (inMemory(athleteId) ? null : localStorage.getItem(baseKey(athleteId)));
function setBase(athleteId: string, json: string | null) {
  baseMem.delete(athleteId);
  if (json != null && inMemory(athleteId)) { baseMem.set(athleteId, json); return; }
  try { if (json == null) localStorage.removeItem(baseKey(athleteId)); else localStorage.setItem(baseKey(athleteId), json); }
  catch { if (json != null) { try { localStorage.removeItem(baseKey(athleteId)); } catch { /* nothing there */ } baseMem.set(athleteId, json); } }
}
const unsent = (athleteId: string): boolean => baseOf(athleteId) != null;
const edits: Record<string, number> = {}; // changes on this device since the page opened
/** Switch to staff mode: move every other athlete's cached dashboard out of
 *  localStorage into memory, freeing the quota for good. */
function enterStaffMode() {
  staffMode = true;
  try {
    ownAthleteId = (JSON.parse(localStorage.getItem("ssc.athlete.session") || "null") as { athleteId?: string } | null)?.athleteId ?? null;
  } catch {
    ownAthleteId = null;
  }
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("ssc.dashboard.")) keys.push(k);
    }
    for (const k of keys) {
      const id = k.slice("ssc.dashboard.".length);
      if (id === ownAthleteId) continue;
      const v = localStorage.getItem(k);
      if (v && !memDash.has(id)) memDash.set(id, v);
      localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable — memory mode still works */
  }
}
/** Back to athlete mode (the athlete app signing in on this device). */
function leaveStaffMode(athleteId: string) {
  if (!staffMode) return;
  const v = memDash.get(athleteId);
  staffMode = false;
  if (v) { try { localStorage.setItem(key(athleteId), v); } catch { /* ignore */ } }
}
// Local-date string (toISOString is UTC and shifts the day in +TZ).
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayLabel = (d: Date) =>
  d.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" }).toUpperCase();

function isoWeekStart(data: DashboardData, today = new Date()): string {
  return iso(currentWeekWindow(data.weekStartsOn, today).start);
}

const baselineFor = (prs: DashboardData["prs"], name: string): Baseline => {
  const p = prs.find((x) => new RegExp(name, "i").test(x.lift));
  return p
    ? { value: parseFloat(p.value.replace(",", ".")), date: p.date, delta: parseFloat(p.delta.replace(",", ".").replace("+", "")) }
    : { value: 0, date: "", delta: 0 };
};

/** Distinct days with a bodyweight entry inside the current training week. */
function bwDaysThisWeek(data: DashboardData, today = new Date()): number {
  const { start, end } = currentWeekWindow(data.weekStartsOn, today);
  const s = iso(start);
  const e = iso(end);
  const days = new Set(data.bwEntries.filter((x) => x.date >= s && x.date < e).map((x) => x.date));
  return days.size;
}

export function getDashboard(athleteId: string): DashboardData {
  try {
    const raw = readDash(athleteId);
    if (raw) {
      const s = JSON.parse(raw) as Partial<DashboardData>;
      // Deep-merge nested objects onto the BLANK default so missing fields fill
      // with generic values, keeping every account private.
      return {
        ...BLANK,
        ...s,
        program: { ...BLANK.program, ...s.program },
        athlete: { ...BLANK.athlete, ...s.athlete },
        nextSession: { ...BLANK.nextSession, ...s.nextSession },
        metrics: { ...BLANK.metrics, ...s.metrics },
        totals: { ...BLANK.totals, ...s.totals },
        gl: { ...BLANK.gl, ...s.gl },
        bodyweight: { ...BLANK.bodyweight, ...s.bodyweight },
        coach: { ...BLANK.coach, ...s.coach },
        shop: { ...BLANK.shop, ...s.shop },
        // Coach-editable shared catalogues (shop + competitions) — every athlete
        // reads them; only coaches write, synced via app_shared.
        shopProducts: getSharedData("shopProducts", SEED.shopProducts),
        shopOrder: { ...BLANK.shopOrder, ...s.shopOrder },
        competitions: getSharedCompetitions(), // coach-managed shared catalogue
        optedInComps: s.optedInComps ?? BLANK.optedInComps,
        checkin: { ...BLANK.checkin, ...s.checkin },
        notes: { ...BLANK.notes, ...s.notes },
      };
    }
  } catch {
    /* fall through to blank */
  }
  return BLANK;
}

/** While developing and in the tests whatever is shared can't be changed: a mistake shows at once. */
export function sealed<T>(x: T): T {
  if (!import.meta.env.DEV) return x;
  const seal = (v: unknown) => { if (v && typeof v === "object" && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(seal); } };
  const copy = structuredClone(x);
  seal(copy);
  return copy;
}
type Held = { raw: string; meets: string | null; shop: string | null; data: DashboardData; at?: string; model?: DashboardModel };
const held = new Map<string, Held>();
function hold(athleteId: string): Held | null {
  const raw = inMemory(athleteId) ? readDash(athleteId) : null;
  if (!raw) return null;
  const text = (k: string) => { try { return localStorage.getItem(sharedKey(k)); } catch { return null; } };
  const meets = text("competitions"), shop = text("shopProducts"), h = held.get(athleteId);
  if (h && h.raw === raw && h.meets === meets && h.shop === shop) return h;
  const fresh: Held = { raw, meets, shop, data: sealed(getDashboard(athleteId)) };
  held.set(athleteId, fresh);
  return fresh;
}
/**
 * The dashboard to LOOK at, never to change or save. The console holds every athlete (some 300 kB each) and asks
 * for them at every tap: here they are only unpacked again when something changed, and the object stays the same
 * one until then. For a change: getDashboard, that always gives a copy of its own.
 */
export const viewDashboard = (athleteId: string): DashboardData => hold(athleteId)?.data ?? getDashboard(athleteId);

function save(athleteId: string, data: DashboardData) {
  if (!unsent(athleteId)) { setBase(athleteId, JSON.stringify(getDashboard(athleteId))); dirtyAt[athleteId] = Date.now(); }
  edits[athleteId] = (edits[athleteId] ?? 0) + 1;
  writeDash(athleteId, data);
  pushToServer(athleteId);
  listeners.forEach((cb) => cb());
  tellSync();
}

/**
 * Countdown to the athlete's next opted-in competition — "3 WEEKS OUT · <meet>"
 * or "5 DAYS OUT · <meet>", blank when they're not opted into any upcoming meet.
 * The coach opting them in makes this appear (opt-ins are shared state).
 */
function compCountdown(data: DashboardData, todayISO: string): string {
  const next = (data.competitions ?? [])
    .filter((c) => data.optedInComps.includes(c.id) && !c.monthOnly && meetAhead(c, todayISO))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!next) return "";
  const days = Math.round((Date.parse(`${next.date}T00:00:00`) - Date.parse(`${todayISO}T00:00:00`)) / 86400000);
  const meet = next.name;
  if (days <= 0) return T`${meet} is today`;
  if (days < 14) return days === 1 ? T`${meet} in 1 day` : T`${meet} in ${days} days`;
  return T`${meet} in ${Math.round(days / 7)} weeks`;
}

/** Weight-class label from the athlete's selected goal class ("69 KG" → "−69 kg class"). */
function classLabelFor(goalClass: string | undefined): string {
  const g = (goalClass ?? "").trim();
  const m = g.match(/^(\d+)(\+?)/);
  if (!m) return "";
  return m[2] ? T`${m[1]}+ kg class` : T`−${m[1]} kg class`;
}
/** How far the athlete's current weight is from their class limit. */
function classNoteFor(goalClass: string | undefined, bwKg: number): string {
  const m = (goalClass ?? "").trim().match(/^(\d+)(\+?)/);
  if (!m || m[2] === "+") return ""; // open class or none set
  if (!isFinite(bwKg) || bwKg <= 0) return "";
  const d = Math.round((parseInt(m[1], 10) - bwKg) * 10) / 10;
  if (d === 0) return T("on the limit");
  return d > 0 ? T`${fmtKg(d)} kg under the limit` : T`${fmtKg(-d)} kg over the limit`;
}

/** Block · week label — blank until the athlete actually has a programmed block. */
function blockLabelOf(blockName: string | undefined, weekName: string | undefined, weekNum: number, tpl: WeekTemplate): string {
  const hasProgram = tpl.some((d) => !d.rest && d.exercises.length > 0);
  if (blockName) return `${blockName} · ${weekName ?? `WEEK ${weekNum}`}`.toUpperCase();
  if (weekName) return weekName.toUpperCase();
  return hasProgram ? `WEEK ${weekNum}` : "";
}

/** The day streak of this athlete; the rules are in lib/calc/streak.ts. */
function streakOf(data: DashboardData, today: Date): Streak {
  const logs = data.programLogs ?? {}, todayIso = iso(today);
  // The last published week repeats forward forever (templateForDate). Once an athlete outruns
  // their written program, those repeated sessions are "phantom": nothing was missed.
  const lastWeekStart = Object.keys(data.publishedWeeks ?? {}).sort().at(-1) ?? "";
  const beyondProgram = (d: string) => !!lastWeekStart && d > addDays(lastWeekStart, 6);
  const kindOf = (d: string): StreakDay => {
    if (data.streakFreezes?.[d]?.on) return "rest";
    // Each past day against the template it was LOGGED against (frozen), so re-publishing an
    // already-logged week can't make it look unlogged.
    const s = getSession(templateForDate(data, d), logs, d, data.sessionChoice?.[d] ?? "A", undefined, undefined, data.loggedDays, todayIso);
    if (s.rest || s.exercises.length === 0) return "rest";
    const todo = s.exercises.filter((ex) => !ex.skipped);
    const total = todo.reduce((n, ex) => n + ex.sets.filter((st) => !setNotDone(st)).length, 0), logged = todo.reduce((n, ex) => n + ex.loggedCount, 0);
    if (s.confirmed || (total > 0 && logged / total >= DONE_FROM)) return "done";
    // Anything logged that day counts as having been there, also under another option (A/B/pain).
    const any = Object.values(logs[d]?.sets ?? {}).some((x) => (x.weightKg != null && !x.prefill) || x.failed || x.done || x.repsDone != null);
    if (any || total === 0) return "started";
    return beyondProgram(d) ? "rest" : "missed";
  };
  // streakStart: history that was filled in afterwards never counts.
  return walkStreak(kindOf, todayIso, data.streakStart ?? "");
}

/** Coach view: the streak, the missed day that ended it, what was forgiven, and the frozen days. */
export function streakInfo(athleteId: string, today = new Date()): Streak & { frozen: string[] } {
  const d = getDashboard(athleteId);
  const frozen = Object.entries(d.streakFreezes ?? {}).filter(([, v]) => v?.on).map(([k]) => k).sort().reverse();
  return { ...streakOf(d, today), frozen };
}

/** Coach freezes (or un-freezes) a missed day so it doesn't break the streak. */
export function setStreakFreeze(athleteId: string, date: string, on: boolean) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, streakFreezes: { ...(d.streakFreezes ?? {}), [date]: { on, at: Date.now() } } });
}

/**
 * Average logged fraction across the week's DUE training sessions (0–100). Only
 * sessions on/before `todayISO` count, so a week is judged on what's elapsed. No
 * due sessions yet → 100 (nothing to hold against the athlete).
 */
export function weekCompletionPct(data: DashboardData, weekStartISO: string, todayISO: string): number {
  const logs = data.programLogs ?? {};
  let fracSum = 0;
  let sessions = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStartISO, i);
    if (date > todayISO) break;
    const s = getSession(templateForDate(data, date), logs, date, data.sessionChoice?.[date] ?? "A", undefined, undefined, data.loggedDays, todayISO);
    if (s.rest || s.exercises.length === 0) continue;
    let total = 0;
    let logged = 0;
    for (const ex of s.exercises) {
      for (const st of ex.sets) {
        total++;
        if (setLogged(st)) logged++;
      }
    }
    if (total === 0) continue;
    fracSum += logged / total;
    sessions++;
  }
  return sessions ? Math.round((fracSum / sessions) * 100) : 100;
}

function weekStartFor(data: DashboardData, dateISO: string): string {
  return iso(currentWeekWindow(data.weekStartsOn, new Date(`${dateISO}T00:00:00`)).start);
}

/**
 * Is a session on `date` locked behind the current week? Future weeks blur until
 * the athlete keeps ≥50% logging this week. Coach can switch it off entirely
 * (weekLockOff) or grant a specific week (weekLockBypass). Current and past
 * weeks are always open.
 */
export function isDateWeekLocked(athleteId: string, date: string, todayISO = iso(new Date())): boolean {
  const data = getDashboard(athleteId);
  if (data.weekLockOff) return false;
  const dw = weekStartFor(data, date);
  const cw = weekStartFor(data, todayISO);
  if (dw <= cw) return false;
  if ((data.weekLockBypass ?? []).includes(dw)) return false;
  return weekCompletionPct(data, cw, todayISO) < 50;
}

/** Build the render model: compute adherence, the bw chart, and weekly reset. */
export function buildDashboardModel(data: DashboardData, today = new Date()): DashboardModel {
  const thisWeek = isoWeekStart(data, today);
  const weeklySubmitted = weekReported(data, thisWeek);
  // The week whose start is on/before today drives the app — so publishing weeks
  // in advance never changes what's current; the date does.
  const tpl = templateForDate(data, iso(today));
  const curMeta = weekMetaForDate(data, iso(today));
  // Sets/RPE come from the real training log — only sessions due so far this week.
  const counts = dueSoFarAdherence(tpl, data.programLogs ?? {}, data.weekStartsOn, iso(today), data.loggedDays, (dt) => data.sessionChoice?.[dt] ?? "A");
  const adherence = computeAdherence({
    setsDone: counts.setsDone,
    setsTotal: counts.setsTotal,
    rpeDone: counts.rpeDone,
    rpeTotal: counts.rpeTotal,
    bwLogsThisWeek: bwDaysThisWeek(data, today),
    weeklyScoresEntered: weeklySubmitted,
  });
  const bw = bwChart(data.bwEntries, data.bwRange, {
    weekStartsOn: data.weekStartsOn,
    blockStart: data.blockStart,
    today,
  });
  const todaySession = getSession(tpl, data.programLogs ?? {}, iso(today), data.sessionChoice?.[iso(today)] ?? "A", undefined, undefined, data.loggedDays, iso(today));
  const dueLabel = dayLabel(new Date(`${addDays(thisWeek, 6)}T00:00:00`));
  // Bodyweight tile = average of the last 4 weeks of weigh-ins.
  const bwCutoff = addDays(iso(today), -28);
  const recentBw = (data.bwEntries ?? []).filter((e) => e.date >= bwCutoff);
  const bodyweightAvg4w = recentBw.length
    ? fmtKg(Math.round((recentBw.reduce((s, e) => s + e.kg, 0) / recentBw.length) * 10) / 10)
    : data.athlete.bodyweightTile;
  // Which week of the current block (block start day → now), block name coach-set.
  const blockWeekStart = data.blockStart
    ? iso(currentWeekWindow(data.weekStartsOn, new Date(`${data.blockStart}T00:00:00`)).start)
    : thisWeek;
  const weekNum = Math.max(
    1,
    Math.round((Date.parse(`${thisWeek}T00:00:00`) - Date.parse(`${blockWeekStart}T00:00:00`)) / (7 * 86400000)) + 1,
  );
  // PRs, best total and GL are derived live from the training log.
  const records = deriveRecords(
    tpl,
    data.programLogs ?? {},
    {
      squat: baselineFor(data.prs, "squat"),
      bench: baselineFor(data.prs, "bench"),
      deadlift: baselineFor(data.prs, "dead"),
    },
    data.bwEntries ?? [],
    data.athlete.sex,
    (d) => templateForDate(data, d), // resolve each logged date's own week template
    data.loggedDays, // …but a logged date wins with its frozen snapshot
  );
  const streak = streakOf(data, today);
  return {
    ...data,
    prs: records.prs,
    totals: { ...data.totals, gym: records.gym, gymDelta: records.gymDelta },
    gl: { ...data.gl, current: records.glCurrent, best: records.glBest, note: records.glNote },
    adherence,
    streak: streak.streak,
    streakOpen: streak.open[0] ?? null,
    weeklySubmitted,
    checkinStatus: weeklySubmitted ? T("Submitted ✓") : T`Due · ${dueLabel}`,
    bw,
    bwLoggedToday: bw.loggedToday,
    todayCard: (() => {
      const noProgToday = !hasProgramForDate(data, iso(today));
      // Only "done" when it is: every set and every RPE. Until then it says what is still open.
      const { setsLeft, rpeLeft } = openWork(todaySession), part = partLogged(todaySession), done = todaySession.finished && rpeLeft === 0;
      return {
        label: T`TODAY · ${dayLabel(today)}`,
        title: noProgToday ? T("No program") : todaySession.rest ? T("Rest day") : done ? T("Session done for the day") : todaySession.name,
        sub: noProgToday
          ? T("No training assigned this week")
          : todaySession.rest
            ? T("Nothing planned today")
            : done
              ? T("Everything logged, nice work")
              : part
                ? T`${part} logged, ${setsLeft} to go`
                : todaySession.setCount > 0 && setsLeft === 0 && rpeLeft > 0
                  ? T`All sets logged, ${rpeLeft} RPE${rpeLeft === 1 ? "" : "s"} to rate`
                  : T("Tap to open today's session"),
        done,
        part,
        rest: todaySession.rest || noProgToday,
      };
    })(),
    // The dated week's own labels win, then the coach-set names, then "WEEK n".
    // Blank until there's an actual block (a new athlete shows nothing here).
    blockLabel: blockLabelOf(curMeta.blockName ?? data.program.blockName, curMeta.weekName ?? data.program.weekName, weekNum, tpl),
    compCountdown: compCountdown(data, iso(today)),
    // Weight class follows the athlete's selected goal class — not a dummy label.
    bodyweight: {
      ...data.bodyweight,
      classLabel: classLabelFor(data.athlete.goalClass),
      note: classNoteFor(data.athlete.goalClass, data.bwEntries?.at(-1)?.kg ?? parseFloat((data.athlete.bodyweightTile ?? "").replace(",", "."))),
    },
    bodyweightAvg4w,
  };
}

export function getDashboardModel(athleteId: string, today?: Date): DashboardModel {
  const h = today ? null : hold(athleteId), now = today ?? new Date();
  if (!h) return buildDashboardModel(getDashboard(athleteId), now);
  const at = `${iso(now)} ${now.getHours()}`;
  if (!h.model || h.at !== at) { h.model = sealed(buildDashboardModel(h.data, now)); h.at = at; }
  return h.model;
}

// --- athlete-side writes -----------------------------------------------------

/** Told the coach how this week is going: counts for the adherence extra. */
const weekReported = (data: DashboardData, week: string) =>
  reportedDuring(data.externals, week) || (data.checkin.submitted && data.checkin.weekStart === week);

/** What can't wait until tomorrow, for the 1 on the app's icon: the weekly check-in on its last day, or the last
 *  evening a missed session can still be logged for the streak (the same moment as `streakPush` in pushes.ts). */
export function cantWait(athleteId: string, today = new Date()): "checkin" | "streak" | null {
  const data = getDashboard(athleteId), day = iso(today), week = isoWeekStart(data, today);
  if (isUntouchedBlank(data)) return null; // nothing loaded yet: say nothing
  if (addDays(week, 6) === day && !weekReported(data, week)) return "checkin";
  const { streak, open } = streakOf(data, today);
  return streak >= 3 && open.includes(addDays(day, -2)) ? "streak" : null;
}

/** This training week and the next, as the keys of `externals`. */
export function externalWeeks(athleteId: string, today = new Date()): { now: string; next: string } {
  const now = isoWeekStart(viewDashboard(athleteId), today);
  return { now, next: addDays(now, 7) };
}
/** The athlete tells what plays outside training. No topics = all normal. */
export function sendExternals(athleteId: string, week: string, r: Omit<Externals, "at">) {
  const data = getDashboard(athleteId), note = r.note?.trim().slice(0, NOTE_MAX), some = r.topics.length > 0;
  const report: Externals = { topics: r.topics, ...(some && r.lot ? { lot: true } : {}), ...(some && r.day ? { day: r.day } : {}), ...(some && note ? { note } : {}), at: Date.now() };
  save(athleteId, {
    ...data,
    externals: { ...data.externals, [week]: report },
    // The weekly reminder and older versions of the console look here.
    ...(week === isoWeekStart(data) ? { checkin: { ...data.checkin, scoresWeek: data.checkin.scoresWeek !== undefined ? data.checkin.scoresWeek : data.checkin.submitted ? data.checkin.weekStart : null, weekStart: week, submitted: true } } : {}),
  });
}
/** The coach has seen it; a later change by the athlete makes it new again. */
export function markExternalsSeen(athleteId: string, weeks: string[]) {
  const d = getDashboard(athleteId), now = Date.now();
  save(athleteId, { ...d, externalsSeen: { ...d.externalsSeen, ...Object.fromEntries(weeks.map((w) => [w, Math.max(now, d.externals?.[w]?.at ?? 0)])) } });
}

/**
 * Log bodyweight for today. First log of the day adds an entry; a second log the
 * same day returns { status: "exists" } so the UI can confirm an overwrite, then
 * call again with { overwrite: true }.
 */
export function logBodyweight(athleteId: string, value: string, opts?: { overwrite?: boolean }): LogResult {
  const kg = parseFloat(String(value).replace(",", "."));
  if (!isFinite(kg) || kg < 30 || kg > 300) return { status: "invalid" }; // plausible bodyweight range
  const data = getDashboard(athleteId);
  const today = iso(new Date());
  const entries = [...data.bwEntries];
  const idx = entries.findIndex((e) => e.date === today);
  if (idx >= 0 && !opts?.overwrite) return { status: "exists", existingKg: entries[idx].kg };
  const overwrote = idx >= 0;
  if (overwrote) entries[idx] = { date: today, kg, at: Date.now() };
  else entries.push({ date: today, kg, at: Date.now() });
  save(athleteId, {
    ...data,
    bwEntries: entries,
    bodyweight: { ...data.bodyweight, value: `${fmtKg(kg)} kg`, tooltip: `${fmtKg(kg)} kg`, inputValue: String(value) },
  });
  return { status: overwrote ? "overwritten" : "added" };
}

/**
 * A weigh-in on any day up to today, new or corrected (the Nutrition module). Same list
 * as logBodyweight, so Training and Nutrition always show the same weight.
 */
export function saveWeighIn(athleteId: string, date: string, kg: number, at = Date.now()): boolean {
  if (!isFinite(kg) || kg < 30 || kg > 300 || !/^\d{4}-\d\d-\d\d$/.test(date) || date > iso(new Date())) return false;
  const data = getDashboard(athleteId);
  const bwEntries = [...data.bwEntries.filter((e) => e.date !== date), { date, kg, at, saved: Date.now() }].sort((a, b) => a.date.localeCompare(b.date));
  const last = bwEntries[bwEntries.length - 1];
  save(athleteId, { ...data, bwEntries, bodyweight: { ...data.bodyweight, value: `${fmtKg(last.kg)} kg`, tooltip: `${fmtKg(last.kg)} kg`, inputValue: fmtKg(last.kg) } });
  return true;
}
export function removeWeighIn(athleteId: string, date: string) {
  const data = getDashboard(athleteId);
  save(athleteId, { ...data, bwEntries: data.bwEntries.filter((e) => e.date !== date), bwRemoved: { ...data.bwRemoved, [date]: Date.now() } });
}

/**
 * Snapshot the just-ended week's FINAL adherence into the athlete's history the
 * first time the app opens in a new week. This is the weekly score the coach
 * tracks (and averages) — stored locally now, synced to the coach via Supabase
 * later. A precise last-day server job replaces this lazy trigger with the
 * backend; the recorded number is the same.
 */
export function finalizeWeeklyAdherence(athleteId: string, today = new Date()) {
  const data = getDashboard(athleteId);
  const currentWeekStart = isoWeekStart(data, today);
  if (data.lastSnapshotWeek == null) {
    save(athleteId, { ...data, lastSnapshotWeek: currentWeekStart });
    return;
  }
  if (data.lastSnapshotWeek >= currentWeekStart) return; // still the same week

  // Snapshot EVERY ended week between the last snapshot and now — always
  // recomputed from the saved logs, so each week's final score is exact even if
  // the athlete skipped the app for a while. Idempotent + bounded.
  const history = [...(data.adherenceHistory ?? [])];
  let wk = data.lastSnapshotWeek;
  for (let guard = 0; wk < currentWeekStart && guard < 60; guard++) {
    if (!history.some((h) => h.weekStart === wk)) {
      const counts = fullWeekCounts(data.programWeek ?? DEFAULT_WEEK, data.programLogs ?? {}, wk, data.loggedDays, (dt) => data.sessionChoice?.[dt] ?? "A");
      const end = addDays(wk, 7);
      const bwDays = new Set(
        (data.bwEntries ?? []).filter((e) => e.date >= wk && e.date < end).map((e) => e.date),
      ).size;
      const view = computeAdherence({
        setsDone: counts.setsDone,
        setsTotal: counts.setsTotal,
        rpeDone: counts.rpeDone,
        rpeTotal: counts.rpeTotal,
        bwLogsThisWeek: bwDays,
        weeklyScoresEntered: weekReported(data, wk),
      });
      history.push({ weekStart: wk, percent: view.percentValue });
    }
    wk = addDays(wk, 7);
  }
  save(athleteId, { ...data, adherenceHistory: history, lastSnapshotWeek: currentWeekStart });
}

// --- training program --------------------------------------------------------

const todayISO = () => iso(new Date());

/**
 * The published week that actually COVERS `date`, i.e. the latest week whose start
 * is on/before the date AND whose 7-day window (start … start+6) still contains it.
 * A week no longer bleeds past its own dates: outside every week's window there is
 * simply no program (returns null), so the athlete never sees a session on a week
 * that wasn't assigned to them, and a finished block doesn't repeat forever.
 */
function weekKeyForDate(d: DashboardData, date: string): string | null {
  const keys = Object.keys(d.publishedWeeks ?? {}).sort();
  let chosen: string | null = null;
  for (const k of keys) {
    if (k <= date) chosen = k;
    else break;
  }
  if (chosen && date > addDays(chosen, 6)) return null; // past this week's 7 days → no program
  return chosen;
}

/** True if a dated program week actually covers this date (there IS training to show). */
export function hasProgramForDate(d: DashboardData, date: string): boolean {
  if (weekKeyForDate(d, date) != null) return true;
  // Legacy athletes with only a single `programWeek` (no dated weeks) always have it.
  return !(d.publishedWeeks && Object.keys(d.publishedWeeks).length > 0);
}

/** The template that drives this athlete's sessions on a given date. */
export function templateForDate(d: DashboardData, date: string): WeekTemplate {
  const k = weekKeyForDate(d, date);
  if (k && d.publishedWeeks?.[k]) {
    const e = d.publishedWeeks[k];
    // The week's pain alternative rides along on every training day of that week.
    if (!e.pain?.exercises?.length) return e.week;
    return e.week.map((day) => (day && !day.rest ? { ...day, pain: e.pain!.exercises, painNote: e.pain!.note } : day));
  }
  // No dated week covers this date. If the athlete has dated weeks at all, this date
  // is simply outside their program → an empty (all-rest) week. Only the legacy
  // single-week path falls back to `programWeek`.
  if (d.publishedWeeks && Object.keys(d.publishedWeeks).length > 0) return DEFAULT_WEEK;
  return d.programWeek ?? DEFAULT_WEEK;
}

/** A date's session as it really was: that week's program, the frozen day, the chosen option. */
export function sessionOnDate(d: DashboardData, date: string): Session {
  return getSession(templateForDate(d, date), d.programLogs ?? {}, date, d.sessionChoice?.[date] ?? "A", undefined, undefined, d.loggedDays, todayISO());
}

/** Convenience for the athlete UI: is there a program covering `date`? */
export function athleteHasProgramOn(athleteId: string, date: string): boolean {
  return hasProgramForDate(getDashboard(athleteId), date);
}

/** The block / week label for a given date, from the dated week it falls in. */
export function weekMetaForDate(d: DashboardData, date: string): { blockName?: string; weekName?: string } {
  const k = weekKeyForDate(d, date);
  const e = k ? d.publishedWeeks?.[k] : undefined;
  return { blockName: e?.blockName, weekName: e?.weekName };
}

// --- frozen logged-day snapshots --------------------------------------------
// Logs are keyed by exercise POSITION, so a coach editing/re-publishing a week the
// athlete already logged would misalign every set (sessions read blank/unlogged,
// last-week loads wrong). We snapshot the day the athlete logged against the first
// time they touch it, and render logged dates against that snapshot forever after.
const isoWeekday = (date: string) => new Date(`${date}T00:00:00`).getDay();
const cloneDay = (day: DayTemplate): DayTemplate => JSON.parse(JSON.stringify(day));

/** True if a date holds a REAL athlete log (not just coach fixed-load prefills). */
function hasRealLog(dayLog: DayLog | undefined): boolean {
  if (!dayLog) return false;
  if (dayLog.finished != null || dayLog.sessionRpe != null || dayLog.pain != null) return true;
  return Object.values(dayLog.sets ?? {}).some((s) => (s.weightKg != null && !s.prefill) || s.failed || s.done || s.repsDone != null);
}

/** Snapshot the day `date` is being logged against, if not already frozen. */
function freezeDay(data: DashboardData, date: string): DashboardData {
  // Past dates keep their original snapshot (real history, never re-touched). Today
  // and the future re-snapshot against the CURRENT template even if a stale snapshot
  // exists — the session only trusts frozen days for the past, so a fresh publish must
  // be captured when the athlete logs today (otherwise yesterday's leftover snapshot
  // would resurface tomorrow and misalign today's new logs).
  if (data.loggedDays?.[date] && date < todayISO()) return data;
  const day = templateForDate(data, date)[isoWeekday(date)];
  if (!day || day.rest) return data;
  return { ...data, loggedDays: { ...(data.loggedDays ?? {}), [date]: cloneDay(day) } };
}

/**
 * One-time migration: freeze every already-logged date to its CURRENT template, so
 * existing sessions are locked to what they read as now and can't be broken by a
 * future coach edit. Non-destructive — only adds missing snapshots.
 */
export function freezeExistingLogs(data: DashboardData): DashboardData {
  const logs = data.programLogs ?? {};
  const frozen = { ...(data.loggedDays ?? {}) };
  let changed = false;
  for (const date of Object.keys(logs)) {
    if (frozen[date] || !hasRealLog(logs[date])) continue;
    const day = templateForDate(data, date)[isoWeekday(date)];
    if (day && !day.rest) { frozen[date] = cloneDay(day); changed = true; }
  }
  return changed ? { ...data, loggedDays: frozen } : data;
}

export function getSessionFor(athleteId: string, date: string): Session {
  const d = viewDashboard(athleteId);
  // The athlete's 1RM per lift (their recorded PRs) — feeds %1RM auto-loads.
  const pr = (k: string) => { const p = (d.prs ?? []).find((x) => x.key === k); const n = p ? parseFloat(p.value.replace(",", ".")) : 0; return isFinite(n) ? n : 0; };
  const oneRm = { squat: pr("squat"), bench: pr("bench"), deadlift: pr("deadlift") };
  const s = getSession(templateForDate(d, date), d.programLogs ?? {}, date, d.sessionChoice?.[date] ?? "A", templateForDate(d, addDays(date, -7)), oneRm, d.loggedDays, todayISO());
  if (liveGyms(d.gyms).length >= 2) applyGymHistory(d, s, date);
  return s;
}

// --- gyms ----------------------------------------------------------------------
/** The gym a session was (or will be) trained at: stamped on the day, else the main gym. */
function sessionGymOf(d: DashboardData, date: string): string | undefined {
  return d.programLogs?.[date]?.gymId ?? mainGymId(d.gyms);
}
export function sessionGymFor(athleteId: string, date: string): string | undefined {
  return sessionGymOf(getDashboard(athleteId), date);
}
export function getGyms(athleteId: string): { gyms: Gym[]; mainId: string | undefined } {
  const d = getDashboard(athleteId);
  return { gyms: liveGyms(d.gyms), mainId: mainGymId(d.gyms) };
}
/** Add or edit a gym. The first gym an athlete adds becomes their main gym. */
export function saveGym(athleteId: string, g: { id?: string; name: string; city: string; type: GymType }): string {
  const d = getDashboard(athleteId);
  const id = g.id ?? `gym_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const state: GymState = { list: { ...(d.gyms?.list ?? {}) }, main: d.gyms?.main };
  state.list[id] = { id, name: g.name.trim(), city: g.city.trim(), type: g.type, updatedAt: Date.now() };
  if (!mainGymId(d.gyms)) state.main = { id, at: Date.now() };
  save(athleteId, { ...d, gyms: state });
  return id;
}
export function removeGym(athleteId: string, id: string) {
  const d = getDashboard(athleteId);
  const g = d.gyms?.list[id];
  if (!g) return;
  save(athleteId, { ...d, gyms: { ...d.gyms!, list: { ...d.gyms!.list, [id]: { ...g, deleted: true, updatedAt: Date.now() } } } });
}
export function setMainGym(athleteId: string, id: string) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, gyms: { list: { ...(d.gyms?.list ?? {}) }, main: { id, at: Date.now() } } });
}
/** Which gym a given session is trained at (athlete switches it on the training screen). */
export function setSessionGym(athleteId: string, date: string, gymId: string) {
  const d = getDashboard(athleteId);
  const logs: ProgramLogs = { ...(d.programLogs ?? {}) };
  logs[date] = { ...(logs[date] ?? {}), gymId };
  save(athleteId, { ...d, programLogs: logs });
}

/**
 * Per-gym history: for exercises whose numbers only make sense in one gym (machines,
 * cables, dumbbells), "last" means the last time it was done AT THIS SESSION'S GYM —
 * matched by exercise name, any day, up to ~6 months back — instead of last week.
 */
function applyGymHistory(d: DashboardData, s: Session, date: string) {
  const gymId = sessionGymOf(d, date);
  const gym = liveGyms(d.gyms).find((g) => g.id === gymId);
  if (!gym) return;
  const logs = d.programLogs ?? {};
  const earlier = Object.keys(logs).filter((k) => k < date && k >= addDays(date, -183)).sort().reverse();
  for (const ex of s.exercises) {
    if (!isGymSpecific(ex)) continue;
    let found: { date: string; list: DayTemplate["exercises"]; idx: number; prefix: string } | null = null;
    for (const d2 of earlier) {
      if (sessionGymOf(d, d2) !== gymId) continue;
      const tpl = d.loggedDays?.[d2] ?? templateForDate(d, d2)[new Date(`${d2}T00:00:00`).getDay()];
      if (!tpl || tpl.rest) continue;
      const choice = d.sessionChoice?.[d2];
      const prefix = choice === "P" && tpl.pain?.length ? "P" : choice === "B" && tpl.alt?.length ? "B" : "";
      const list = (prefix === "P" ? tpl.pain : prefix === "B" ? tpl.alt : tpl.exercises) ?? [];
      const idx = list.findIndex((x) => sameExercise(x.name, ex.name));
      if (idx < 0) continue;
      const real = list[idx].sets.some((_, si) => { const p = logs[d2]?.sets?.[`${prefix}${idx}_${si}`]; return p?.weightKg != null && !p.prefill; });
      if (real) { found = { date: d2, list, idx, prefix }; break; }
    }
    const lines: string[] = [];
    ex.sets.forEach((st, si) => {
      const p = found ? logs[found.date]?.sets?.[`${found.prefix}${found.idx}_${si}`] : undefined;
      const ok = p?.weightKg != null && !p.prefill;
      st.lastWeek = ok ? fmtLastSet(p!, found!.list[found!.idx].sets[si]?.targetReps) : "";
      st.lastWeekKg = ok ? (p!.weightKg as number) : null;
      if (ok) lines.push(st.lastWeek);
    });
    ex.lastWeekLabel = summarizeLastSets(lines);
    ex.lastAt = { gym: gym.name, date: found?.date ?? null };
  }
}

// --- per-exercise bests (all-time) -------------------------------------------
// The athlete's own history, keyed by exercise name: the heaviest load ever put
// on it, the best weight at each rep count (rep-maxes) and an Epley e1RM. Feeds
// the "bests" toggle on the athlete log and the coach's builder — a compound
// shows its #RMs, an accessory just its top load. Reps come from the template
// that was live on each logged date (the low end of a range).
export type ExLastSet = { kg: number; reps: number | null; rpe: number | null };
export type ExLast = { date: string; sets: ExLastSet[] };
export type ExBest = { maxLoad: number; byReps: Record<number, number>; byRepsDate: Record<number, string>; e1rm: number; mainLift: MainLift | null; last?: ExLast };
const repsLow = (s: string): number => { const m = String(s).match(/\d+/); return m ? parseInt(m[0], 10) : 0; };

/** `gymId`: for per-gym exercises (machines, cables, dumbbells) count only sessions at
 *  that gym — applied once the athlete has 2+ gyms. Barbell work always counts.
 *  `before`: only what was done before that set (its date, and its key like "B0_1"): was it a record when it was done? */
export function exerciseBests(athleteId: string, gymId?: string, before?: { date: string; key: string }): Map<string, ExBest> {
  const d = getDashboard(athleteId);
  const perGym = !!gymId && liveGyms(d.gyms).length >= 2;
  const logs = d.programLogs ?? {};
  const best = new Map<string, ExBest>();
  const add = (name: string, mainLift: MainLift | null, kg: number, reps: number, date: string) => {
    const k = nameKey(name);
    if (!k) return;
    let b = best.get(k);
    if (!b) { b = { maxLoad: 0, byReps: {}, byRepsDate: {}, e1rm: 0, mainLift }; best.set(k, b); }
    if (mainLift != null) b.mainLift = mainLift;
    b.maxLoad = Math.max(b.maxLoad, kg);
    if (reps > 0) {
      // Strictly heavier only, so the date is when that rep-max was first hit.
      if (kg > (b.byReps[reps] ?? 0)) { b.byReps[reps] = kg; b.byRepsDate[reps] = date; }
      b.e1rm = Math.max(b.e1rm, epleyE1rm(kg, reps));
    }
  };
  // Remember the most recent logged session per exercise too, so the coach has a
  // concrete "this is what they last did" alongside the all-time rep-maxes. Dates
  // ascending → the final write for a name is its latest session.
  const addLast = (name: string, date: string, set: ExLastSet) => {
    const k = nameKey(name);
    if (!k) return;
    const b = best.get(k);
    if (!b) return;
    if (!b.last || b.last.date !== date) b.last = { date, sets: [] };
    b.last.sets.push(set);
  };
  const [, opt, atEx, atSet] = before?.key.match(/^([BP]?)(\d+)_(\d+)$/) ?? [];
  for (const date of Object.keys(logs).sort()) {
    const dayLog = logs[date];
    if (!dayLog?.sets || (before && date > before.date)) continue;
    const day = d.loggedDays?.[date] ?? templateForDate(d, date)[new Date(`${date}T00:00:00`).getDay()];
    if (!day || day.rest) continue;
    const scan = (list: typeof day.exercises | undefined, prefix: string) =>
      list?.forEach((ex, ei) =>
        ex.sets.forEach((st, si) => {
          if (perGym && isGymSpecific(ex) && sessionGymOf(d, date) !== gymId) return; // another gym's machine
          if (before?.date === date && (prefix !== opt || ei > +atEx || (ei === +atEx && si >= +atSet))) return;
          const log = dayLog.sets![`${prefix}${ei}_${si}`];
          if (!log || log.weightKg == null || log.prefill || log.failed) return; // a failed rep proves nothing
          // Reps actually done win over the prescription (4 prescribed, 3 done → a 3RM).
          const reps = log.repsDone ?? repsLow(st.targetReps);
          add(ex.name, ex.mainLift, log.weightKg, reps, date);
          addLast(ex.name, date, { kg: log.weightKg, reps: reps > 0 ? reps : null, rpe: log.rpe ?? null });
        }),
      );
    scan(day.exercises, "");
    scan(day.alt, "B");
    scan(day.pain, "P");
  }
  return best;
}

/**
 * Rep-max table 1…max for one exercise. An X-RM is the heaviest load done for AT
 * LEAST X reps (a 5-rep set at 100 also proves a 3RM of 100), with the date it was
 * done. `kg` is null where nothing qualifies yet.
 */
export function repMaxRows(b: ExBest | undefined, max = 12): { reps: number; kg: number | null; date: string | null }[] {
  return Array.from({ length: max }, (_, i) => {
    const x = i + 1;
    let kg: number | null = null;
    let date: string | null = null;
    for (const [r, w] of Object.entries(b?.byReps ?? {})) {
      if (Number(r) < x) continue;
      const d = b!.byRepsDate[Number(r)] ?? null;
      if (kg == null || w > kg || (w === kg && d != null && (date == null || d < date))) { kg = w; date = d; }
    }
    return { reps: x, kg, date };
  });
}

/** Short label for the bests toggle. Compound → #RMs; accessory → top load. */
export function bestLabel(name: string, mainLift: MainLift | null, bests: Map<string, ExBest>): string {
  const b = bests.get(nameKey(name));
  if (!b || b.maxLoad <= 0) return "";
  const compound = (b.mainLift ?? mainLift) != null;
  if (compound) {
    const reps = Object.keys(b.byReps).map(Number).sort((a, z) => a - z).slice(0, 4);
    if (reps.length) return reps.map((r) => `${r}RM ${fmtKg(b.byReps[r])}`).join(" · ") + " kg";
    return `e1RM ${fmtKg(Math.round(b.e1rm))} kg`;
  }
  return T`best ${fmtKg(b.maxLoad)} kg`;
}

/** The athlete's A/B pick for a given day (Option B = the injury alternative). */
/**
 * The athlete's pick for a day: the planned session (A), the day's Option B, or the
 * week's pain alternative (P). P can be used on ONE day per week — returns the date
 * it's already used on instead of applying it.
 */
export function setSessionChoice(athleteId: string, date: string, option: SessionOption): { ok: true } | { ok: false; usedOn: string } {
  const d = getDashboard(athleteId);
  if (option === "P") {
    const usedOn = painUsedOn(athleteId, date);
    if (usedOn) return { ok: false, usedOn };
  }
  save(athleteId, { ...d, sessionChoice: { ...(d.sessionChoice ?? {}), [date]: option } });
  return { ok: true };
}

/** Another day in the same program week that already uses the pain alternative. */
export function painUsedOn(athleteId: string, date: string): string | null {
  const d = getDashboard(athleteId);
  const k = weekKeyForDate(d, date);
  if (!k) return null;
  for (let i = 0; i < 7; i++) {
    const day = addDays(k, i);
    if (day !== date && d.sessionChoice?.[day] === "P") return day;
  }
  return null;
}

export function getWeekFor(athleteId: string, ref: string, today = todayISO()): WeekDay[] {
  const d = getDashboard(athleteId);
  return getWeek(templateForDate(d, ref), d.programLogs ?? {}, d.weekStartsOn, ref, today, d.loggedDays, (date) => templateForDate(d, date), (date) => d.sessionChoice?.[date] ?? "A");
}

export function getMonthFor(athleteId: string, year: number, month: number, today = todayISO()): MonthCell[] {
  const d = getDashboard(athleteId);
  return getMonth(templateForDate(d, today), d.programLogs ?? {}, year, month, today, d.loggedDays, (date) => templateForDate(d, date), (date) => d.sessionChoice?.[date] ?? "A");
}

/**
 * Coach publishes a weekly template to the athlete — it drives their app. An
 * optional block start date anchors the athlete's calendar / week numbering, and
 * an optional week-start weekday (0=Sun … 6=Sat) aligns their week window to the
 * day the coach chose to start the week on.
 */
/**
 * A fixed load is the coach's set weight, so it counts as logged the moment it's
 * published — the athlete sees it filled in on both apps and can only adjust it
 * DOWN. Pre-fills the week's fixed sets (never overwriting a real log).
 */
function prelogFixedLoads(logs: ProgramLogs, week: WeekTemplate, weekStart: string): ProgramLogs {
  const sw = new Date(`${weekStart}T00:00:00`).getDay();
  const out: ProgramLogs = { ...logs };
  // First, wipe stale COACH PREFILLS (prefill:true, never confirmed by the athlete)
  // on every date this week covers. Without this, a week that reuses dates — a new
  // week started mid-block, or the same week re-published with edited loads — would
  // keep the previous week's prefilled loads (so a fresh week shows "already logged"
  // and edited fixed loads never update). Real athlete logs (confirmed weights,
  // fails, done, reps, held seconds, notes) are prefill:false, so they're untouched.
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    const day = out[date];
    if (!day?.sets) continue;
    let changed = false;
    const sets: Record<string, SetLog> = {};
    for (const [k, s] of Object.entries(day.sets)) {
      if (s?.prefill === true) { changed = true; continue; } // drop untouched prefill
      sets[k] = s;
    }
    if (changed) out[date] = { ...day, sets };
  }
  week.forEach((day, wd) => {
    if (day.rest) return;
    const date = addDays(weekStart, (wd - sw + 7) % 7);
    day.exercises.forEach((ex, ei) => {
      ex.sets.forEach((st, si) => {
        if (!st.fixedLoad || !st.targetLoad) return;
        const kg = prescribedKg(st);
        if (kg == null) return;
        const key = `${ei}_${si}`;
        const had = out[date]?.sets?.[key];
        if (had && (had.weightKg != null || had.failed || had.done || had.repsDone != null)) return; // keep a real log
        const dayLog = { ...(out[date] ?? {}) };
        dayLog.sets = { ...(dayLog.sets ?? {}), [key]: { ...(dayLog.sets?.[key] ?? {}), weightKg: kg, prefill: true } };
        out[date] = dayLog;
      });
    });
  });
  return out;
}

/**
 * Wipe every logged number for a week so it's completely loggable again — for when
 * a session bugs out. Deletes the athlete's logs AND the frozen snapshots for the
 * week's 7 dates, and stamps a per-date clear tombstone so the wipe survives the
 * cloud union-merge (a stale device can't resurrect the old numbers). The published
 * plan is untouched — the week just reads as fresh/unlogged on both apps.
 */
export function clearWeekLogs(athleteId: string, weekStart: string): void {
  const d = getDashboard(athleteId);
  const now = Date.now();
  const logs = { ...(d.programLogs ?? {}) };
  const frozen = { ...(d.loggedDays ?? {}) };
  const clears = { ...(d.logClears ?? {}) };
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    delete logs[date];
    delete frozen[date];
    clears[date] = now;
  }
  save(athleteId, { ...d, programLogs: logs, loggedDays: frozen, logClears: clears });
}

/** Dates within a week's window that already hold a REAL athlete log. */
export function loggedDatesForWeek(athleteId: string, weekStart: string): string[] {
  const logs = viewDashboard(athleteId).programLogs ?? {};
  const out: string[] = [];
  for (let i = 0; i < 7; i++) { const dt = addDays(weekStart, i); if (hasRealLog(logs[dt])) out.push(dt); }
  return out;
}

export function publishProgramWeek(
  athleteId: string,
  week: WeekTemplate,
  // `blockStart` here is THIS week's start date — the date it's placed on.
  // `onlyUpcoming`: when re-publishing a week the athlete has partly logged, keep the
  // days they already logged exactly as published and only apply the new plan to the
  // still-open days — so nothing they've done is touched.
  opts: { blockStart?: string; weekStartsOn?: number; blockName?: string; weekName?: string; onlyUpcoming?: boolean; pain?: PainAlt } = {},
) {
  const d = getDashboard(athleteId);
  const weekStart = opts.blockStart;
  const published = { ...(d.publishedWeeks ?? {}) };
  // Only-upcoming: for each weekday whose date already has a real log, keep the
  // currently-published day (untouched); every other weekday gets the new plan.
  let toStore = week;
  if (weekStart && opts.onlyUpcoming) {
    const oldWeek = d.publishedWeeks?.[weekStart]?.week;
    if (oldWeek) {
      const sw = new Date(`${weekStart}T00:00:00`).getDay();
      toStore = week.map((newDay, wd) => {
        const date = addDays(weekStart, (wd - sw + 7) % 7);
        return hasRealLog((d.programLogs ?? {})[date]) ? (oldWeek[wd] ?? newDay) : newDay;
      });
    }
  }
  if (weekStart) published[weekStart] = { week: toStore, blockName: opts.blockName, weekName: opts.weekName, ...(opts.pain?.exercises.length ? { pain: opts.pain } : {}) };
  // Fixed loads are logged on publish so they show + count on both apps.
  const programLogs = weekStart ? prelogFixedLoads(d.programLogs ?? {}, toStore, weekStart) : d.programLogs;

  const weekStartsOn = (opts.weekStartsOn ?? d.weekStartsOn) as Weekday;
  const keys = Object.keys(published).sort();
  // The block is anchored to its earliest week (keep any earlier existing start).
  const earliest = keys[0];
  const blockStart =
    earliest && (!d.blockStart || earliest < d.blockStart) ? earliest : d.blockStart ?? weekStart ?? null;
  // Legacy single template + labels track TODAY's week, whichever was published.
  const todayKey = weekKeyForDate({ ...d, publishedWeeks: published }, iso(new Date()));
  const cur = todayKey ? published[todayKey] : undefined;
  save(athleteId, {
    ...d,
    publishedWeeks: published,
    programWeek: cur?.week ?? toStore,
    programLogs: programLogs ?? d.programLogs,
    blockStart,
    weekStartsOn,
    program: {
      ...d.program,
      blockName: cur?.blockName ?? opts.blockName ?? d.program.blockName,
      weekName: cur?.weekName ?? d.program.weekName,
    },
  });
}

/**
 * Coach unassigns the athlete's program entirely — every published week, the
 * legacy single week and the block label are wiped, so the athlete shows "no
 * program" (all rest days). The epoch bump makes the clear survive cloud sync.
 * Logged history, PRs and bodyweight are kept.
 */
export function clearAthleteProgram(athleteId: string) {
  const d = getDashboard(athleteId);
  save(athleteId, {
    ...d,
    publishedWeeks: {},
    programWeek: undefined,
    blockStart: null,
    programEpoch: (d.programEpoch ?? 0) + 1,
    program: { ...d.program, blockName: "", weekName: undefined },
  });
}

/** Coach saves (or, with `deleted`, removes) the notes for one block. */
export function saveBlockNote(athleteId: string, note: BlockNote) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, blockNotes: { ...(d.blockNotes ?? {}), [note.id]: { ...note, updatedAt: Date.now() } } });
}

/** Coach renames the block / current week — updates the athlete's label live. */
export function setProgramLabels(athleteId: string, patch: { blockName?: string; weekName?: string }) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, program: { ...d.program, ...patch } });
}

/** Store this athlete's web-push subscription (from their device opt-in). */
export function savePushSub(athleteId: string, sub: unknown) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, pushSub: sub });
}

/** Attempt plans (all meets) stored on the athlete — read by coach + athlete. */
export function getAttemptPlans(athleteId: string): Record<string, unknown> {
  return viewDashboard(athleteId).attemptPlans ?? {};
}
/** Coach writes an attempt plan onto the athlete (syncs to their app). */
export function saveAttemptPlan(athleteId: string, compId: string, plan: unknown) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, attemptPlans: { ...(d.attemptPlans ?? {}), [compId]: plan } });
}
/** Coach removes an athlete's attempt plan for a meet entirely. */
export function removeAttemptPlan(athleteId: string, compId: string) {
  const d = getDashboard(athleteId);
  const plans = { ...(d.attemptPlans ?? {}) };
  delete plans[compId];
  save(athleteId, { ...d, attemptPlans: plans });
}

/** Coach turns the week-lock motivator off (or back on) for an athlete — all-time. */
export function setWeekLockOff(athleteId: string, off: boolean) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, weekLockOff: off });
}
/** Coach unlocks a single upcoming week for an athlete (a one-week pass). */
export function grantWeekAccess(athleteId: string, weekStartISO: string) {
  const d = getDashboard(athleteId);
  const set = new Set(d.weekLockBypass ?? []);
  set.add(weekStartISO);
  save(athleteId, { ...d, weekLockBypass: [...set] });
}

// --- athlete events / time off (coach-set, visible to the athlete too) --------
export function getAthleteEvents(athleteId: string): AthleteEvent[] {
  return (viewDashboard(athleteId).events ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));
}
export function addAthleteEvent(athleteId: string, e: Omit<AthleteEvent, "id">) {
  const d = getDashboard(athleteId);
  const ev: AthleteEvent = { ...e, id: `ev_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
  save(athleteId, { ...d, events: [...(d.events ?? []), ev] });
}
export function removeAthleteEvent(athleteId: string, id: string) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, events: (d.events ?? []).filter((x) => x.id !== id) });
}
/** Map of ISO date → the event covering it (single day or within a span). */
export function eventsByDate(events: AthleteEvent[]): Record<string, AthleteEvent> {
  const map: Record<string, AthleteEvent> = {};
  for (const e of events) {
    let d = e.date;
    const end = e.endDate && e.endDate >= e.date ? e.endDate : e.date;
    for (let guard = 0; guard < 400 && d <= end; guard++) {
      if (!map[d]) map[d] = e;
      d = addDays(d, 1);
    }
  }
  return map;
}

const ONE_HOUR = 60 * 60 * 1000;
/** Everything logged for a date's session (all sets + every required RPE). */
function sessionComplete(data: DashboardData, logs: ProgramLogs, date: string): boolean {
  const s = getSession(templateForDate(data, date), logs, date, data.sessionChoice?.[date] ?? "A", undefined, undefined, data.loggedDays, todayISO());
  // An exercise marked "not done" is accounted for — it doesn't keep the session
  // "incomplete" (no reminder push for it).
  const { sets, setsLeft, rpeLeft } = openWork(s);
  return !s.rest && sets > 0 && setsLeft === 0 && rpeLeft === 0;
}
/** Set/clear the "remind me at startedAt+1h if still incomplete" marker the server reads. */
function stampReminder(day: DayLog, complete: boolean): void {
  day.remindAt = day.startedAt != null && !complete && day.finished !== true ? day.startedAt + ONE_HOUR : undefined;
}

/** Log (or clear) one set's weight / RPE / note for a given date. */
export function logSet(athleteId: string, date: string, key: string, patch: SetLog) {
  // Snapshot the template this session is being logged against (once), so the logs
  // stay readable even if the coach later edits/re-publishes the week.
  const data = freezeDay(getDashboard(athleteId), date);
  const logs: ProgramLogs = { ...(data.programLogs ?? {}) };
  const day = { ...(logs[date] ?? {}) };
  // Stamp the gym on first log, so a later change of main gym doesn't move history.
  if (!day.gymId) { const g = mainGymId(data.gyms); if (g) day.gymId = g; }
  const had = day.sets?.[key] ?? {}, merged: SetLog = { ...had, ...patch };
  // A set that was marked "not done" and gets a load or an RPE after all: its 0 reps go.
  if (setNotDone(had) && patch.repsDone === undefined && (patch.weightKg != null || patch.rpe != null || patch.failed || patch.done)) merged.repsDone = null;
  // The athlete confirming/entering a weight (or a fail, or their reps) turns a coach
  // prefill into a real log, so it now counts toward "done". Clearing reps back to
  // "as prescribed" (null) is not a confirmation, so it leaves a prefill as it was.
  if (patch.prefill !== undefined) merged.prefill = patch.prefill; // put back as it was (Undo)
  else if (patch.weightKg !== undefined || patch.failed !== undefined || patch.done !== undefined || patch.heldSeconds !== undefined || patch.repsDone != null) merged.prefill = false;
  day.sets = { ...(day.sets ?? {}), [key]: merged };
  // Session clock: a real log is a touch. The clock STARTS on the 2nd logged set
  // (one tap could be a misclick); the auto-lock counts 2h from the last touch.
  const realLogs = Object.values(day.sets).filter(setLogged).length;
  day.editedAt = Date.now();
  if (realLogs >= 2 && day.startedAt == null) day.startedAt = Date.now();
  logs[date] = day;
  // Arm/clear the +1h "not everything's logged" reminder (server pushes on it).
  stampReminder(day, sessionComplete({ ...data, programLogs: logs }, logs, date));
  logs[date] = day;
  save(athleteId, { ...data, programLogs: logs });
}

/** Log the athlete's actuals against a prescribed cardio item (type/time/distance/RPE). */
/**
 * The athlete marks an exercise as not done (with an optional reason), or undoes it.
 * `exKey` is the exercise's log prefix + index ("0", "B1", "P0"). Logged sets are
 * never touched — the UI only offers this while none are logged.
 */
export function setExerciseSkipped(athleteId: string, date: string, exKey: string, skip: boolean, reason?: string) {
  const data = freezeDay(getDashboard(athleteId), date);
  const logs: ProgramLogs = { ...(data.programLogs ?? {}) };
  const day: DayLog = { ...(logs[date] ?? {}) };
  day.skipped = { ...(day.skipped ?? {}), [exKey]: skip ? { at: Date.now(), ...(reason ? { reason } : {}) } : { at: Date.now(), off: true } };
  day.editedAt = Date.now();
  logs[date] = day;
  stampReminder(day, sessionComplete({ ...data, programLogs: logs }, logs, date));
  logs[date] = day;
  save(athleteId, { ...data, programLogs: logs });
}

export function logCardio(athleteId: string, date: string, cardioId: string, patch: Partial<CardioLog>) {
  const data = getDashboard(athleteId);
  const logs: ProgramLogs = { ...(data.programLogs ?? {}) };
  const day = { ...(logs[date] ?? {}) };
  const cur = day.cardio?.[cardioId] ?? {};
  const merged: CardioLog = { ...cur, ...patch };
  // Dropping a field (empty string) clears it rather than storing "".
  for (const k of Object.keys(patch) as (keyof CardioLog)[]) if (patch[k] === undefined) delete merged[k];
  day.cardio = { ...(day.cardio ?? {}), [cardioId]: merged };
  day.editedAt = Date.now();
  logs[date] = day;
  save(athleteId, { ...data, programLogs: logs });
}

/** Set session-level fields (session RPE, pain, finished) for a date. */
export function setSessionMeta(
  athleteId: string,
  date: string,
  patch: { sessionRpe?: number; pain?: number; finished?: boolean },
) {
  const data = freezeDay(getDashboard(athleteId), date);
  const logs: ProgramLogs = { ...(data.programLogs ?? {}) };
  const day = { ...(logs[date] ?? {}), ...patch };
  // Rating session RPE / pain is a touch (resets the 2h auto-lock clock); a
  // hand-confirm clears the auto-lock flag (it's now a deliberate lock).
  if (patch.sessionRpe !== undefined || patch.pain !== undefined) day.editedAt = Date.now();
  if (patch.finished === true) { day.autoLocked = false; day.remindAt = undefined; }
  logs[date] = day;
  save(athleteId, { ...data, programLogs: logs });
}

/**
 * "Every open RPE was as prescribed": gives each set that only misses its RPE the coach's
 * number, and finishes the session when nothing is left open. RPEs the athlete rated
 * themselves, weights, reps and failed sets are never touched. Returns whether it is finished.
 */
export function rateAsPlanned(athleteId: string, date: string): boolean {
  const data = freezeDay(getDashboard(athleteId), date);
  const logs: ProgramLogs = { ...(data.programLogs ?? {}) };
  const day: DayLog = { ...(logs[date] ?? {}), editedAt: Date.now() };
  const sets = { ...(day.sets ?? {}) };
  for (const o of openRpes(getSessionFor(athleteId, date))) if (o.rpe != null) sets[o.key] = { ...(sets[o.key] ?? {}), rpe: o.rpe };
  day.sets = sets;
  logs[date] = day;
  const complete = sessionComplete({ ...data, programLogs: logs }, logs, date);
  if (complete) { day.finished = true; day.autoLocked = false; }
  stampReminder(day, complete);
  save(athleteId, { ...data, programLogs: logs });
  return complete;
}

const TWO_HOURS = 2 * 60 * 60 * 1000;
/**
 * Auto-lock sessions the athlete started (≥2 sets logged) but left untouched for 2
 * hours — so a session they walked away from confirms itself instead of sitting
 * open forever. Client-side safety net; the server does the same on a schedule so
 * it still fires when the app is closed. Never touches an already-confirmed session.
 */
export function autoLockStaleSessions(athleteId: string): void {
  const data = getDashboard(athleteId);
  const logs = data.programLogs ?? {};
  const now = Date.now();
  let changed = false;
  const next: ProgramLogs = { ...logs };
  for (const date of Object.keys(logs)) {
    const d = logs[date];
    if (!d || d.finished === true || d.startedAt == null || d.editedAt == null) continue;
    if (now - d.editedAt >= TWO_HOURS) {
      next[date] = { ...d, finished: true, autoLocked: true, remindAt: undefined };
      changed = true;
    }
  }
  if (changed) save(athleteId, { ...data, programLogs: next });
}

// --- coach-side / server writes ---------------------------------------------

/** Coach dashboard (later, via Supabase) patches any part of the athlete's data. */
export function updateFromCoach(athleteId: string, patch: Partial<DashboardData>) {
  save(athleteId, { ...getDashboard(athleteId), ...patch });
}

/** Edit an athlete profile field (age, goal class, training age). */
export function setAthleteInfo(athleteId: string, patch: Partial<DashboardData["athlete"]>) {
  const data = getDashboard(athleteId);
  save(athleteId, { ...data, athlete: { ...data.athlete, ...patch } });
}

/**
 * Stamp the athlete's OWNING coach onto their data so the phone's "Your coach"
 * card shows the real coach (not a hardcoded one). Written by the coach console
 * on sync; no-op when already correct so it doesn't churn the sync.
 */
export function setAthleteCoachLabel(athleteId: string, name: string, role = "Strength coach") {
  const data = getDashboard(athleteId);
  if (data.coach?.name === name && data.coach?.role === role) return;
  save(athleteId, { ...data, coach: { name, role } });
}

/** Official IPF weight classes (kg), by sex — used for the goal-class dropdown. */
export const IPF_CLASSES: Record<"male" | "female", string[]> = {
  male: ["53 KG", "59 KG", "66 KG", "74 KG", "83 KG", "93 KG", "105 KG", "120 KG", "120+ KG"],
  female: ["43 KG", "47 KG", "52 KG", "57 KG", "63 KG", "69 KG", "76 KG", "84 KG", "84+ KG"],
};

/** Set the best competition total — coach-entered now, OpenIPF cron later. */
export function setCompTotal(athleteId: string, comp: string, compNote: string) {
  const data = getDashboard(athleteId);
  save(athleteId, { ...data, totals: { ...data.totals, comp, compNote } });
}

/** Set best competition lifts (squat/bench/deadlift). */
export function setCompPr(athleteId: string, patch: Partial<{ squat: string; bench: string; deadlift: string }>) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, compPr: { squat: "", bench: "", deadlift: "", ...d.compPr, ...patch } });
}

const PR_LABEL: Record<"squat" | "bench" | "deadlift", string> = { squat: "SQUAT", bench: "BENCH PRESS", deadlift: "DEADLIFT" };
/**
 * Set the STARTING (baseline) PR for a lift — used by the coach on setup and the
 * athlete via double-tap. The dashboard still shows max(baseline, heaviest logged),
 * so a genuine logged lift always wins and the auto-update is never lost.
 */
export function setPrBaseline(athleteId: string, lift: "squat" | "bench" | "deadlift", value: string) {
  const d = getDashboard(athleteId);
  const nameRe = lift === "deadlift" ? /dead/i : new RegExp(lift, "i");
  const prs = [...(d.prs ?? [])];
  const idx = prs.findIndex((p) => p.key === lift || nameRe.test(p.lift));
  const entry = { lift: PR_LABEL[lift], key: lift, value: value.trim(), date: "", delta: "+0" };
  if (idx >= 0) prs[idx] = { ...prs[idx], lift: PR_LABEL[lift], key: lift, value: value.trim() };
  else prs.push(entry);
  save(athleteId, { ...d, prs });
}

type SentNote = { id: string; date: string; text: string; checkedAt?: string; sentAt?: number };
const FOUR_WEEKS_MS = 28 * 86400000;

/** Normalise stored notes (older items may lack an id). */
export function sentNotes(data: DashboardData): SentNote[] {
  const deleted = new Set(data.notes?.deleted ?? []);
  const wipe = data.notes?.wipe ?? 0;
  const seen = new Set<string>();
  return (data.notes?.sent ?? [])
    .filter((n) => !deleted.has(noteKey(n)) && (n.sentAt ?? 0) >= wipe) // dropped or pre-wipe
    .filter((n) => { const k = noteKey(n); if (seen.has(k)) return false; seen.add(k); return true; }) // de-dupe
    .map((n) => ({ id: noteKey(n), date: n.date, text: n.text, checkedAt: n.checkedAt, ...(n.sentAt ? { sentAt: n.sentAt } : {}) }));
}

/** Notes the ATHLETE still sees: unread, or read by the coach within 4 weeks. */
export function athleteVisibleNotes(data: DashboardData, today = new Date()): SentNote[] {
  const now = today.getTime();
  return sentNotes(data)
    .filter((n) => !n.checkedAt || now - Date.parse(`${n.checkedAt}T00:00:00`) < FOUR_WEEKS_MS)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Athlete sends a note to the coach. */
export function sendNoteToCoach(athleteId: string, text: string) {
  const clean = text.trim();
  if (!clean) return;
  const d = getDashboard(athleteId);
  const note = { id: `n_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4).toString(36)}`, date: iso(new Date()), text: clean, sentAt: Date.now() };
  save(athleteId, { ...d, notes: { ...d.notes, sent: [note, ...(d.notes?.sent ?? [])] } });
}

/** Coach marks a note read — starts its 4-week window on the athlete's screen. */
export function markNoteChecked(athleteId: string, ...noteIds: string[]) {
  const d = getDashboard(athleteId);
  const sent = sentNotes(d).map((n) => (noteIds.includes(n.id) && !n.checkedAt ? { ...n, checkedAt: iso(new Date()) } : n));
  save(athleteId, { ...d, notes: { ...d.notes, sent } });
}

/** Coach deletes a single note for good — tombstoned so it can't come back. */
export function removeNote(athleteId: string, noteId: string) {
  const d = getDashboard(athleteId);
  const sent = (d.notes?.sent ?? []).filter((n) => noteKey(n) !== noteId);
  const deleted = [...new Set([...(d.notes?.deleted ?? []), noteId])];
  save(athleteId, { ...d, notes: { ...d.notes, sent, deleted } });
}

/** Coach clears an athlete's whole note history — a wipe timestamp clears every
 * note sent before now and survives the union-merge, so nothing resurrects. */
export function clearNotes(athleteId: string) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, notes: { ...d.notes, sent: [], wipe: Date.now() } });
}

/** Opt in to a meet. Athletes can opt in but only the coach can undo it. */
export function optInComp(athleteId: string, compId: string) {
  const d = getDashboard(athleteId);
  if (d.optedInComps.includes(compId)) return;
  save(athleteId, { ...d, optedInComps: [...d.optedInComps, compId] });
}

/**
 * Coach-side opt-in control: set or clear an athlete's entry for a meet. This is
 * the only path that can *remove* an opt-in — the athlete app can add but never
 * withdraw, so a locked entry can only be undone from the coach console.
 */
export function coachSetOptIn(athleteId: string, compId: string, opted: boolean) {
  const d = getDashboard(athleteId);
  const has = d.optedInComps.includes(compId);
  if (opted === has) return;
  const optedInComps = opted ? [...d.optedInComps, compId] : d.optedInComps.filter((id) => id !== compId);
  save(athleteId, { ...d, optedInComps });
}

// --- team shop ---------------------------------------------------------------

export function setShopSize(athleteId: string, size: string) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, shopOrder: { ...d.shopOrder, size } });
}

export function setShopQty(athleteId: string, productId: string, delta: number) {
  const d = getDashboard(athleteId);
  const cart = { ...d.shopOrder.cart };
  const q = Math.max(0, (cart[productId] ?? 0) + delta);
  if (q === 0) delete cart[productId];
  else cart[productId] = q;
  save(athleteId, { ...d, shopOrder: { ...d.shopOrder, cart } });
}

export function setShopNote(athleteId: string, note: string) {
  const d = getDashboard(athleteId);
  save(athleteId, { ...d, shopOrder: { ...d.shopOrder, note } });
}

/** Send the request to the coach and reset it. Ordering the free tee claims it. */
export function submitShopOrder(athleteId: string) {
  const d = getDashboard(athleteId);
  // Snapshot the order so the head coach can see + fulfil it, then clear the cart.
  const order: ShopOrder = { at: new Date().toISOString(), size: d.shopOrder.size, cart: { ...d.shopOrder.cart }, note: d.shopOrder.note };
  const claimedFreeTee = d.shopProducts.some((p) => p.freeEligible && (d.shopOrder.cart[p.id] ?? 0) > 0);
  save(athleteId, {
    ...d,
    athlete: { ...d.athlete, freeTeeUsed: d.athlete.freeTeeUsed || claimedFreeTee },
    shopSubmitted: order,
    shopOrders: joinOrders(d.shopSubmitted ? [d.shopSubmitted] : [], d.shopOrders, [order]),
    shopOrder: { ...d.shopOrder, cart: {}, note: "" },
  });
}

/** Orders of two devices together: the moment it was sent is what tells one from another. */
const joinOrders = (...lists: (ShopOrder[] | undefined)[]): ShopOrder[] =>
  [...new Map(lists.flatMap((l) => l ?? []).map((o) => [o.at, o])).values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-20);
/** Everything this athlete ordered, newest first. */
export const ordersOf = (d: DashboardData): ShopOrder[] => joinOrders(d.shopSubmitted ? [d.shopSubmitted] : [], d.shopOrders).filter((o) => Object.values(o.cart ?? {}).some((n) => n > 0)).reverse();

/**
 * Which orders are handled: a shared list of moments (no names: athletes can read it), written by the head coach. Not in the
 * athlete's own row, because the head coach may not write in the rows of another coach's athletes.
 */
const DONE_KEY = "ordersDone";
export const ordersDone = (): string[] => getSharedData<string[]>(DONE_KEY, []);
export const setOrderDone = (ats: string[], done: boolean): Promise<boolean> =>
  changeShared<string[]>(DONE_KEY, [], (l) => [...new Set([...l.filter((x) => !ats.includes(x)), ...(done ? ats : [])])].sort().slice(-400));

/**
 * A shared list that more than one coach changes: shown at once, then the change is made on what the cloud has now.
 * Returns whether the cloud has it; if not, everything is put back as it was.
 */
export async function changeShared<T>(key: string, empty: T, change: (cur: T) => T): Promise<boolean> {
  const before = getSharedData<T>(key, empty);
  const put = (v: T) => { try { localStorage.setItem(sharedKey(key), JSON.stringify(v)); } catch { /* only on this screen then */ } listeners.forEach((cb) => cb()); };
  put(change(before));
  try {
    const table = (sharedRaw as unknown as { from: (t: string) => {
      select: (c: string) => { eq: (c: string, v: string) => { maybeSingle: () => PromiseLike<{ data: { data: T } | null; error: unknown }> } };
      upsert: (v: object, o: object) => PromiseLike<{ error: unknown }>;
    } }).from("app_shared");
    const now = await table.select("data").eq("key", key).maybeSingle(); // another device may have changed it in the meantime
    if (now.error) throw now.error;
    const next = change(now.data?.data ?? empty);
    const { error } = await table.upsert({ key, data: next }, { onConflict: "key" });
    if (error) throw error;
    put(next);
    return true;
  } catch (e) {
    console.warn("[sync] not saved:", key, e);
    put(before);
    return false;
  }
}

/** Coach edits the shop catalogue — reaches every athlete. */
export function setShopProducts(list: DashboardData["shopProducts"]) {
  setSharedData("shopProducts", list);
}
export function getShopProducts(): DashboardData["shopProducts"] {
  return getSharedData("shopProducts", SEED.shopProducts);
}

export function subscribeDashboard(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key && e.key.startsWith("ssc.dashboard.")) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

// --- Supabase sync -----------------------------------------------------------
// localStorage stays the synchronous source the UI reads; these mirror it to the
// cloud. Each athleteId maps to one auth user's app_state row. An athlete syncs
// exactly their own row; a coach syncs each of their athletes' rows (RLS allows
// the coach to read + write those). Realtime keeps every mapped row in step.

type RawClient = typeof supabase;
type SyncTarget = { userId: string; channel: ReturnType<typeof supabase.channel> | null; raw: RawClient };
const syncTargets: Record<string, SyncTarget> = {};
// The generated Database type predates app_state/app_profiles; use an untyped
// view for those table calls until `supabase gen types` is re-run.
type Changed = { data: { updated_at?: string }[] | null; error: unknown };
type UntypedClient = { from: (t: string) => { upsert: (v: unknown, o?: unknown) => Promise<{ error: unknown }> & { select?: (c: string) => Promise<Changed> }; update: (v: unknown) => { eq: (col: string, v: string) => { eq: (col: string, v: string) => { select: (c: string) => Promise<Changed> } } }; select: (c: string) => { eq: (col: string, v: string) => { maybeSingle: () => Promise<{ data: { data?: DashboardData; updated_at?: string } | null; error: unknown }> } } } };
const untyped = (c: RawClient) => c as unknown as UntypedClient;

// The athlete app uses `supabase`; the coach console switches these to its own
// client (separate auth session) via enableCoachSync so its RLS-authorised
// reads/writes of athlete + shared rows run as the coach, not the athlete.
let coachRaw: RawClient = supabase;
let sharedRaw: RawClient = supabase;
export function enableCoachSync() {
  enterStaffMode();
  coachRaw = coachSupabase;
  sharedRaw = coachSupabase;
}

/** Union two program-log maps: keep every date + set, incoming wins per set key. */
type Clears = Record<string, number>;
const mergeClears = (a: Clears = {}, b: Clears = {}): Clears => {
  const out: Clears = { ...a };
  for (const d of Object.keys(b)) out[d] = Math.max(out[d] ?? 0, b[d]);
  return out;
};
// Union logs by date + set, but honour per-date "clear" tombstones: if one side's
// clear for a date is strictly newer, the other side's entry for that date predates
// the clear and is dropped (so a "clear this week" survives a stale device); a log
// re-written after the clear carries the same clear level and is kept.
function mergeLogs(a: ProgramLogs = {}, b: ProgramLogs = {}, aC: Clears = {}, bC: Clears = {}): ProgramLogs {
  const out: ProgramLogs = {};
  for (const date of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const ca = aC[date] ?? 0, cb = bC[date] ?? 0;
    let da: DayLog | undefined = a[date];
    let db: DayLog | undefined = b[date];
    if (ca > cb) db = undefined; else if (cb > ca) da = undefined;
    if (!da && !db) continue;
    if (!da) { out[date] = db!; continue; }
    if (!db) { out[date] = da; continue; }
    out[date] = { ...da, ...db, sets: { ...(da.sets ?? {}), ...(db.sets ?? {}) }, cardio: { ...(da.cardio ?? {}), ...(db.cardio ?? {}) }, skipped: mergeStamped(da.skipped, db.skipped) };
  }
  return out;
}
// Same tombstone logic for the frozen day snapshots.
function mergeLoggedDays(a: Record<string, DayTemplate> = {}, b: Record<string, DayTemplate> = {}, aC: Clears = {}, bC: Clears = {}): Record<string, DayTemplate> {
  const out: Record<string, DayTemplate> = {};
  for (const date of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const ca = aC[date] ?? 0, cb = bC[date] ?? 0;
    let va: DayTemplate | undefined = a[date];
    let vb: DayTemplate | undefined = b[date];
    if (ca > cb) vb = undefined; else if (cb > ca) va = undefined;
    const v = vb ?? va;
    if (v) out[date] = v;
  }
  return out;
}
const byKey = <T,>(rows: T[] | undefined, k: keyof T): Record<string, T> =>
  Object.fromEntries((rows ?? []).map((r) => [String(r[k]), r]));

/** Stable key for a note — date|text (ignores id, so exact duplicates collapse). */
const noteKey = (n: { date: string; text: string }) => `${n.date}|${n.text}`;

/** Union sent notes by key so neither the athlete's new note nor the coach's
 * read-mark is lost when both write around the same time — but honour tombstones
 * and the wipe timestamp so a coach's delete/clear can't be resurrected by a
 * stale cached copy. */
function mergeNotes(a: DashboardData["notes"] | undefined, b: DashboardData["notes"] | undefined): DashboardData["notes"] {
  const deleted = new Set([...(a?.deleted ?? []), ...(b?.deleted ?? [])]);
  const wipe = Math.max(a?.wipe ?? 0, b?.wipe ?? 0);
  const map = new Map<string, DashboardData["notes"]["sent"][number]>();
  const add = (n: DashboardData["notes"]["sent"][number]) => {
    const k = noteKey(n);
    if (deleted.has(k) || (n.sentAt ?? 0) < wipe) return; // tombstoned or pre-wipe
    const prev = map.get(k);
    map.set(k, prev ? { ...prev, ...n, checkedAt: n.checkedAt ?? prev.checkedAt } : n);
  };
  (a?.sent ?? []).forEach(add);
  (b?.sent ?? []).forEach(add);
  const sent = [...map.values()].sort((x, y) => y.date.localeCompare(x.date));
  return { tags: b?.tags ?? a?.tags ?? [], sent, deleted: [...deleted], wipe };
}

/** Per-key merge where the entry with the newest `at` wins. */
function mergeStamped<T extends { at: number }>(a: Record<string, T> | undefined, b: Record<string, T> | undefined): Record<string, T> | undefined {
  if (!a && !b) return undefined;
  const out: Record<string, T> = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b ?? {})) if (v && (!out[k] || v.at >= out[k].at)) out[k] = v;
  return out;
}

/**
 * Merge a device's write onto the freshest server row so it can't wipe fields it
 * doesn't currently hold. Objects merge field-by-field (a value the writer lacks
 * is kept from the server — this is what stops a coach edit erasing a photo the
 * athlete just added); logs / weigh-ins / published weeks are unioned so nothing
 * logged is ever lost.
 */
/** One weigh-in per day: the one typed last wins (without times: `incoming`, as always);
 *  a removed one stays away unless it was typed again later. */
function mergeWeighIns(server: Partial<DashboardData>, incoming: DashboardData): BwEntry[] {
  const out = byKey(server.bwEntries, "date");
  // `at` = the moment on the scale (can be typed in later), `saved` = when it was typed.
  const typed = (e: BwEntry) => e.saved ?? e.at ?? 0;
  for (const e of incoming.bwEntries ?? []) { const was = out[e.date]; if (!was || !typed(was) || !typed(e) || typed(e) >= typed(was)) out[e.date] = e; }
  const removed = mergeClears(server.bwRemoved, incoming.bwRemoved) ?? {};
  return Object.values(out).filter((e) => !removed[e.date] || typed(e) > removed[e.date]).sort((a, b) => a.date.localeCompare(b.date));
}

export function mergeDashboard(server: Partial<DashboardData>, incoming: DashboardData): DashboardData {
  const obj = <K extends keyof DashboardData>(k: K) => ({ ...(server[k] as object), ...(incoming[k] as object) });
  // A blank/un-hydrated incoming (firstName still the "ATHLETE" placeholder) must
  // NEVER overwrite a real profile that's in the cloud — that's what reset everyone
  // to "female / −69 / empty totals". When incoming is blank and the server is real,
  // keep the server's profile + comp fields untouched.
  const incomingBlank = (incoming.athlete?.firstName ?? "ATHLETE") === "ATHLETE";
  const serverReal = !!server.athlete?.firstName && server.athlete.firstName !== "ATHLETE";
  const keepServerProfile = incomingBlank && serverReal;
  return {
    ...server,
    ...incoming,
    athlete: keepServerProfile ? (server.athlete as DashboardData["athlete"]) : (obj("athlete") as DashboardData["athlete"]),
    program: obj("program") as DashboardData["program"],
    compPr: keepServerProfile ? (server.compPr as DashboardData["compPr"]) : ((incoming.compPr ?? server.compPr) as DashboardData["compPr"]),
    totals: keepServerProfile ? (server.totals as DashboardData["totals"]) : (obj("totals") as DashboardData["totals"]),
    gl: obj("gl") as DashboardData["gl"],
    bodyweight: keepServerProfile ? (server.bodyweight as DashboardData["bodyweight"]) : (obj("bodyweight") as DashboardData["bodyweight"]),
    checkin: obj("checkin") as DashboardData["checkin"],
    ...(server.externals || incoming.externals ? { externals: mergeStamped(server.externals, incoming.externals) } : {}),
    ...(server.externalsSeen || incoming.externalsSeen ? { externalsSeen: mergeClears(server.externalsSeen, incoming.externalsSeen) } : {}),
    ...(server.shopOrders || incoming.shopOrders ? { shopOrders: joinOrders(server.shopOrders, incoming.shopOrders) } : {}),
    notes: mergeNotes(server.notes, incoming.notes),
    blockNotes: mergeBlockNotes(server.blockNotes, incoming.blockNotes),
    gyms: mergeGyms(server.gyms, incoming.gyms),
    streakFreezes: mergeStamped(server.streakFreezes, incoming.streakFreezes),
    programLogs: mergeLogs(server.programLogs, incoming.programLogs, server.logClears, incoming.logClears),
    // Frozen logged-day snapshots union by date (each is written once per date and is
    // identical across devices), minus any dropped by a newer per-date clear.
    loggedDays: mergeLoggedDays(server.loggedDays, incoming.loggedDays, server.logClears, incoming.logClears),
    logClears: mergeClears(server.logClears, incoming.logClears),
    // Same epoch → union (normal publish flow). Different epoch → the newer side
    // (a "clear" bumps it) wins the whole set, so a cleared program stays cleared.
    programEpoch: Math.max(server.programEpoch ?? 0, incoming.programEpoch ?? 0),
    publishedWeeks:
      (server.programEpoch ?? 0) === (incoming.programEpoch ?? 0)
        ? { ...server.publishedWeeks, ...incoming.publishedWeeks }
        : ((incoming.programEpoch ?? 0) > (server.programEpoch ?? 0) ? incoming.publishedWeeks : server.publishedWeeks) ?? {},
    bwEntries: mergeWeighIns(server, incoming),
    ...(server.bwRemoved || incoming.bwRemoved ? { bwRemoved: mergeClears(server.bwRemoved, incoming.bwRemoved) } : {}),
    adherenceHistory: Object.values({
      ...byKey(server.adherenceHistory, "weekStart"),
      ...byKey(incoming.adherenceHistory, "weekStart"),
    }).sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
  };
}

// --- on a bad connection ------------------------------------------------------
// What is logged is on the phone at once and never waits for the network. What still has to go (`unsent`) goes as soon as it
// can: when the connection is back, when the app comes to the front again, on a timer and at the next opening.
let own: { athleteId: string; ok: boolean } | null = null; // the athlete signed in on this phone, and did the first sync get through
let hooked = false, hiddenAt = 0;
const failedTries: Record<string, number> = {}; // in a row, per athlete: each retry waits twice as long
const retryTimer: Record<string, unknown> = {};
const dirtyAt: Record<string, number> = {};
const knownAt: Record<string, string | undefined> = {}; // the moment of the cloud's row that is in the copy here
let signInAgain = false; // the cloud doesn't know this phone any more: nothing gets through until they log in
const syncListeners = new Set<() => void>();
const tellSync = () => syncListeners.forEach((cb) => cb());
const SLOW_MS = 8000;

function hookOnline() {
  if (hooked || typeof window === "undefined") return;
  hooked = true;
  window.addEventListener("online", () => { wake(); tellSync(); });
  window.addEventListener("offline", tellSync);
  if (typeof document === "undefined") return;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
    wake(Date.now() - hiddenAt > 60_000); // a phone in a pocket hears nothing: ask what changed
  });
}
/** A good moment to try again at once: everything that waits, and the first sync when that never got through. */
function wake(look = false) {
  for (const k of Object.keys(failedTries)) delete failedTries[k];
  if (own && (!own.ok || look)) void hydrateFromServer(own.athleteId, own.ok).catch(() => {});
  else flushPendingSync();
}
function queuePending(athleteId: string) {
  const tries = (failedTries[athleteId] = (failedTries[athleteId] ?? 0) + 1), delay = Math.min(6000 * 2 ** (tries - 1), own?.athleteId === athleteId ? 60_000 : 300_000);
  hookOnline();
  if (retryTimer[athleteId] != null) window.clearTimeout?.(retryTimer[athleteId] as number);
  retryTimer[athleteId] = window.setTimeout(() => {
    delete retryTimer[athleteId];
    if (own?.athleteId === athleteId && !own.ok) void hydrateFromServer(athleteId).catch(() => {});
    else if (unsent(athleteId)) pushToServer(athleteId);
  }, delay);
  tellSync();
}
const waitingIds = () => [...new Set([...Object.keys(syncTargets), ...baseMem.keys(), ...Object.keys(edits)])].filter(unsent);
/** Send again what didn't get through. Safe to call anytime. */
export function flushPendingSync() {
  for (const id of waitingIds()) pushToServer(id);
}
/** True while any change here is still on its way to the cloud. */
export function hasPendingSync(): boolean {
  return waitingIds().length > 0;
}
/** What the athlete may know: "waiting" = on this phone and not at the coach yet, and that takes longer than usual. */
export function syncState(athleteId: string): "ok" | "waiting" | "signin" {
  if (!unsent(athleteId)) return "ok";
  if (signInAgain) return "signin";
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return offline || (failedTries[athleteId] ?? 0) > 0 || Date.now() - (dirtyAt[athleteId] ?? 0) > SLOW_MS ? "waiting" : "ok";
}
export function subscribeSync(cb: () => void): () => void {
  syncListeners.add(cb);
  const slow = window.setInterval(cb, 4000); // "takes longer than usual" is a matter of time
  return () => { syncListeners.delete(cb); window.clearInterval(slow); };
}

/** The cloud's row with what was changed here on top. */
function onTop(athleteId: string, server: DashboardData, mine = getDashboard(athleteId)): DashboardData {
  const base = baseOf(athleteId);
  return mergeDashboard(server, base ? rebase<DashboardData>(JSON.parse(base) as DashboardData, mine, server) : mine);
}
/** A row from the cloud comes in: from the first sync, a refresh, or live. An answer that was overtaken by a newer one is ignored. */
function takeIn(athleteId: string, server: DashboardData, at: string | undefined, self: boolean): DashboardData | null {
  if (before(at, knownAt[athleteId])) return null;
  const waiting = unsent(athleteId);
  const next = waiting ? onTop(athleteId, server) : self ? mergeDashboard(getDashboard(athleteId), server) : server;
  writeDash(athleteId, next);
  if (waiting) setBase(athleteId, JSON.stringify(server));
  if (at) knownAt[athleteId] = at;
  listeners.forEach((cb) => cb());
  return next;
}

// True only for the un-hydrated BLANK default: the placeholder name AND no real
// content anywhere. A real athlete (logs, published weeks, PRs or weigh-ins) is
// never "untouched blank", even if their profile fields are momentarily default.
function isUntouchedBlank(data: DashboardData): boolean {
  if ((data?.athlete?.firstName ?? "ATHLETE") !== "ATHLETE") return false;
  const hasLogs = Object.keys(data?.programLogs ?? {}).length > 0;
  const hasWeeks = Object.keys(data?.publishedWeeks ?? {}).length > 0;
  const hasBw = (data?.bwEntries ?? []).length > 0;
  const hasPrs = (data?.prs ?? []).length > 0;
  return !hasLogs && !hasWeeks && !hasBw && !hasPrs;
}
/** Nothing on this device yet for this athlete (first sync still has to land). */
export const isBlankDashboard = (athleteId: string): boolean => isUntouchedBlank(getDashboard(athleteId));

// One push at a time per athlete; what is logged meanwhile goes along in the next one, together.
const pushing = new Set<string>();
function pushToServer(athleteId: string) {
  // Safety net: never push a TRULY blank/un-hydrated dashboard — the default name
  // AND no real content at all. That's the eviction-blank that reset profiles to
  // defaults. A real athlete whose profile fields are being corrected (name still
  // the placeholder, but with logs/weeks/PRs) must still push, so corrections land.
  if (isUntouchedBlank(getDashboard(athleteId))) return;
  if (!syncTargets[athleteId]) { queuePending(athleteId); return; } // not synced yet → remember + retry
  if (pushing.has(athleteId)) return;
  pushing.add(athleteId);
  void send(athleteId).then(() => true, (e: unknown) => e).then((r) => {
    pushing.delete(athleteId);
    if (r === true) { delete failedTries[athleteId]; signInAgain = signInAgain && own?.athleteId !== athleteId; tellSync(); return; }
    if ((r as { code?: string })?.code === "42501") {
      // Not this account's to write: trying again won't help a coach. On the athlete's own phone it means the login ran out: keep everything.
      if (own?.athleteId !== athleteId) { setBase(athleteId, null); return; }
      signInAgain = true;
    }
    console.warn("[sync] push failed — will retry", r);
    queuePending(athleteId);
  });
}
/** Read, put ours on top, write; as long as something new was logged meanwhile once more. */
async function send(athleteId: string): Promise<void> {
  for (let clash = 0; ;) {
    const t = syncTargets[athleteId];
    if (!t) throw new Error("not connected");
    const table = () => untyped(t.raw).from("app_state");
    // supabase-js reports a lost connection in `error`, it doesn't throw. Unread is not the same as
    // empty: without the cloud's copy nothing may be written over it, and a refused write isn't saved.
    const { data: row, error: unread } = await table().select("data,updated_at").eq("user_id", t.userId).maybeSingle();
    if (unread) throw unread;
    if (!row && knownAt[athleteId]) throw Object.assign(new Error("the row can't be seen"), { code: "42501" }); // it was there: this phone is no longer signed in
    const n = edits[athleteId] ?? 0, mine = getDashboard(athleteId), merged = row?.data ? onTop(athleteId, row.data, mine) : mine;
    let at: string | undefined;
    if (row?.updated_at) {
      // Only when nobody else wrote since we read it: a slow upload takes long enough for the coach to publish in between.
      const { data: done, error } = await table().update({ data: merged }).eq("user_id", t.userId).eq("updated_at", row.updated_at).select("updated_at");
      if (error) throw error;
      at = done?.[0]?.updated_at;
      if (!at) {
        if (++clash < 4) continue;
        const { error: refused } = await table().upsert({ user_id: t.userId, data: merged }, { onConflict: "user_id" }); // tells whether we may write at all
        if (refused) throw refused;
      }
    } else {
      const { error } = await table().upsert({ user_id: t.userId, data: merged }, { onConflict: "user_id" });
      if (error) throw error;
    }
    clash = 0;
    const heard = before(at, knownAt[athleteId]); // something newer came in live already, with ours in it
    if ((edits[athleteId] ?? 0) === n) {
      if (!heard) { writeDash(athleteId, merged); if (at) knownAt[athleteId] = at; }
      setBase(athleteId, null);
      listeners.forEach((cb) => cb());
      return;
    }
    if (!heard) {
      const now = getDashboard(athleteId);
      writeDash(athleteId, mergeDashboard(merged, rebase<DashboardData>(mine, now, merged)));
      setBase(athleteId, JSON.stringify(merged));
      if (at) knownAt[athleteId] = at;
    }
    dirtyAt[athleteId] = Date.now();
    listeners.forEach((cb) => cb());
  }
}

/** Returns whether the cloud answered. */
async function hydrateTarget(athleteId: string, userId: string, seedIfEmpty: boolean, raw: RawClient): Promise<boolean> {
  // Already live for this same user + client: the channel keeps it current, so a
  // resync only re-reads the row instead of tearing down and re-joining realtime.
  const existing = syncTargets[athleteId];
  const keepChannel = !!existing?.channel && existing.userId === userId && existing.raw === raw;
  if (!keepChannel) existing?.channel?.unsubscribe();
  syncTargets[athleteId] = { userId, channel: keepChannel ? existing!.channel : null, raw };
  const read = (cols: string) => untyped(raw).from("app_state").select(cols).eq("user_id", userId).maybeSingle();

  // Asked again and nothing changed: one line instead of the whole row.
  if (knownAt[athleteId] && isLoaded(athleteId)) {
    const { data: now } = await read("updated_at");
    if (now?.updated_at && now.updated_at === knownAt[athleteId]) { if (!keepChannel) followRow(athleteId, userId, seedIfEmpty, raw); return true; }
  }
  const { data: row, error } = await read("data,updated_at");
  if (!error && row?.data) {
    const server = row.data as DashboardData, had = unsent(athleteId);
    // Own data: keep any local-only logs the server hasn't seen yet, but let the
    // server win on profile/scalars. Coach view: take the server as-is.
    // An edit that didn't get through yet stays on top of it.
    const next = takeIn(athleteId, server, row.updated_at, seedIfEmpty);
    if (next && seedIfEmpty && !had && !same(next, server)) { setBase(athleteId, JSON.stringify(server)); dirtyAt[athleteId] = Date.now(); pushToServer(athleteId); }
  } else if (!error && seedIfEmpty && !knownAt[athleteId]) {
    // First login on the server: push whatever this device has (seed or local).
    await untyped(raw).from("app_state").upsert({ user_id: userId, data: getDashboard(athleteId) }, { onConflict: "user_id" });
  }

  if (!keepChannel) followRow(athleteId, userId, seedIfEmpty, raw);
  return !error;
}
/** Changes in this athlete's row come in by themselves from now on. */
function followRow(athleteId: string, userId: string, seedIfEmpty: boolean, raw: RawClient) {
  // Two syncs at the same time (opening the app and pulling to refresh): the first one already follows, a second time is an error.
  const live = syncTargets[athleteId];
  if (live?.channel && live.userId === userId && live.raw === raw) return;
  const channel = raw
    .channel(`app_state:${userId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "app_state", filter: `user_id=eq.${userId}` },
      (payload) => {
        const row = payload.new as { data?: DashboardData; updated_at?: string } | null;
        if (row?.data) takeIn(athleteId, row.data, row.updated_at, seedIfEmpty);
      },
    )
    .subscribe();
  const t = syncTargets[athleteId];
  if (t) t.channel = channel;
}

/**
 * Athlete self-sync after sign-in: pull their row into localStorage (or seed the
 * server from local on first login), then keep both in step. Safe to call again.
 */
export async function hydrateFromServer(athleteId: string, onlyOwn = false): Promise<void> {
  own = { athleteId, ok: own?.athleteId === athleteId && own.ok };
  hookOnline();
  const late = () => { if (own?.athleteId === athleteId) { own.ok = false; queuePending(athleteId); } }; // everything works from the phone; tried again by itself
  // Who this is stands on the phone; only a login that ran out asks the network.
  const { data: s, error: noSession } = await supabase.auth.getSession().catch((e: unknown) => ({ data: { session: null }, error: e as { name?: string } }));
  const uid = s.session?.user.id ?? null;
  if (!uid) { signInAgain = !noSession || /^Auth(?!Retryable|Unknown)/.test(noSession.name ?? ""); late(); return; } // no signal is not the same as signed out
  leaveStaffMode(athleteId);
  const answered = await hydrateTarget(athleteId, uid, true, supabase).catch(() => false);
  if (own?.athleteId !== athleteId) return; // signed out meanwhile
  if (!answered) { late(); return; }
  own.ok = true; signInAgain = false; delete failedTries[athleteId];
  // Lock every already-logged session to the template it currently reads against,
  // so a later coach edit can't misalign its position-keyed logs. freezeExistingLogs
  // returns the same object reference when there's nothing to add.
  const before = getDashboard(athleteId);
  const migrated = freezeExistingLogs(before);
  if (migrated !== before) save(athleteId, migrated);
  flushPendingSync(); // re-push anything a previous session failed to upload
  if (!onlyOwn) await hydrateShared(false); // pull the shared competition list too
}

/** Coach-side: connect each of the coach's athletes' rows (read + live). */
export async function hydrateAthletes(list: { athleteId: string; userId: string }[]): Promise<void> {
  if (!list.length) return;
  const raw = coachRaw, byUser = new Map(list.map((a) => [a.userId, a.athleteId]));
  for (const { athleteId, userId } of list) {
    const old = syncTargets[athleteId], same = old?.userId === userId && old.raw === raw;
    if (!same) old?.channel?.unsubscribe();
    syncTargets[athleteId] = { userId, channel: same ? old!.channel : null, raw };
  }
  try {
    await readRows(rowsOf, [...byUser.keys()], {
      lanes: 3,
      held: (u) => heldHere(byUser.get(u)!),
      row: (u, json, at) => {
        const id = byUser.get(u)!;
        // The coach takes the cloud as it is; an edit that didn't get through yet stays on top of it.
        if (before(at, knownAt[id])) return;
        if (unsent(id)) takeIn(id, JSON.parse(json) as DashboardData, at, false); else { writeDashText(id, json); heldAt.set(id, at); knownAt[id] = at; }
      },
      some: () => listeners.forEach((cb) => cb()),
    });
  } catch (e) { console.warn("[sync] athletes not read", e); }
  // Following along live starts a few at a time: ~40 at once is a peak for the database. Nobody waits for it.
  void (async () => {
    for (const [i, { athleteId, userId }] of list.entries()) {
      if (i && i % 4 === 0) await new Promise((r) => setTimeout(r, 80));
      const t = syncTargets[athleteId];
      if (t && t.userId === userId && t.raw === raw && !t.channel) followRow(athleteId, userId, false, raw);
    }
  })();
}
const rowsOf: ReadRows = (cols, ids) => (coachRaw as unknown as { from: (t: string) => { select: (c: string) => { in: (col: string, v: string[]) => ReturnType<ReadRows> } } }).from("app_state").select(cols).in("user_id", ids);
const heldHere = (athleteId: string) => (isLoaded(athleteId) ? heldAt.get(athleteId) : undefined);

/** How the last reading of the other coaches' athletes went: who the database gave nothing for, and whether it failed. */
export const teamRead = { asked: 0, got: 0, failed: false };
/** Is there really a dashboard of this athlete here, or only an empty one to fill the screen? */
export const isLoaded = (athleteId: string): boolean => !!readDash(athleteId);

/**
 * Coach-side, READ-ONLY: pull other coaches' athletes' state once (no live
 * channel) so the Team + Clients pages can show everyone's scores. These rows are
 * never edited here (RLS blocks writes to non-owned athletes anyway).
 * First only the moments of the last change, then the rows that changed (`readRows`).
 */
export async function hydrateAthletesReadonly(list: { athleteId: string; userId: string; /** archived at (ms): only read when something changed after that */ since?: number; /** not one of the other coaches' */ aside?: boolean }[]): Promise<void> {
  const team = new Set(list.filter((a) => !a.aside).map((a) => a.userId));
  if (team.size || !list.length) Object.assign(teamRead, { asked: team.size, got: 0, failed: false });
  if (!list.length) return;
  const byUser = new Map(list.map((a) => [a.userId, a.athleteId])), since = new Map(list.map((a) => [a.userId, a.since ?? -1]));
  try {
    const { found, failed } = await readRows(rowsOf, [...byUser.keys()], {
      held: (u) => heldHere(byUser.get(u)!),
      want: (u, at) => Date.parse(at) > since.get(u)!,
      row: (u, json, at) => { const id = byUser.get(u)!; writeDashText(id, json); heldAt.set(id, at); },
      some: () => listeners.forEach((cb) => cb()),
    });
    if (team.size) Object.assign(teamRead, { got: found.filter((u) => team.has(u)).length, failed });
  } catch (e) {
    if (team.size) teamRead.failed = true;
    console.warn("[sync] team not read", e);
  }
  listeners.forEach((cb) => cb());
}

/** This athlete is no longer followed live (archived, or with another coach). What is still on its way goes first. */
export function releaseAthlete(athleteId: string) {
  if (unsent(athleteId)) return;
  syncTargets[athleteId]?.channel?.unsubscribe();
  delete syncTargets[athleteId];
}

/** Drop all cloud connections (on sign-out). */
export function stopSync() {
  heldAt.clear();
  own = null; signInAgain = false;
  for (const o of [knownAt, failedTries]) for (const k of Object.keys(o)) delete o[k];
  for (const k of Object.keys(retryTimer)) { window.clearTimeout?.(retryTimer[k] as number); delete retryTimer[k]; }
  for (const id of Object.keys(syncTargets)) {
    syncTargets[id].channel?.unsubscribe();
    delete syncTargets[id];
  }
  sharedChannel?.unsubscribe();
  sharedChannel = null;
}

// --- shared coach-managed catalogues -----------------------------------------
// Things every athlete sees but only the coach edits (the competition list; the
// shop catalogue later). Stored once in app_shared, mirrored to localStorage so
// reads stay synchronous. RLS: any signed-in user reads, only coaches write.

const sharedKey = (k: string) => `ssc.shared.${k}`;
type SharedClient = {
  from: (t: string) => {
    select: (c: string) => Promise<{ data: { key: string; data: unknown }[] | null; error: unknown }>;
    upsert: (v: unknown, o?: unknown) => { then: (f: () => void, r: (e: unknown) => void) => void };
  };
};
const sharedView = (c: RawClient) => c as unknown as SharedClient;
let sharedChannel: ReturnType<typeof supabase.channel> | null = null;

function getShared<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(sharedKey(k));
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

export function getSharedCompetitions(): DashboardData["competitions"] {
  return getShared("competitions", DEFAULT_MEETS);
}

/** Read any shared catalogue (localStorage-mirrored). */
export function getSharedData<T>(key: string, fallback: T): T {
  return getShared(key, fallback);
}

/** Write any shared catalogue — coach-only via RLS; reaches every reader. */
export function setSharedData(key: string, data: unknown) {
  try {
    localStorage.setItem(sharedKey(key), JSON.stringify(data));
  } catch {
    /* ignore */
  }
  listeners.forEach((cb) => cb());
  sharedView(sharedRaw)
    .from("app_shared")
    .upsert({ key, data }, { onConflict: "key" })
    .then(
      () => {},
      (e: unknown) => console.warn("[sync] shared push failed", e),
    );
}

/** Coach writes the competition catalogue — reaches every athlete. */
export function setSharedCompetitions(list: DashboardData["competitions"]) {
  setSharedData("competitions", list);
}
/** Back to the app's built-in calendar. Meets that already took place stay (archive). */
export function resetCompetitionsToDefault() {
  setSharedData("competitions", addSeason(DEFAULT_MEETS, getSharedCompetitions().filter((c) => meetIsOver(c))));
}

/** Pull shared catalogues into localStorage + keep them live. Coaches seed the
 *  competition list from the app's defaults the first time (seedIfEmpty). */
export async function hydrateShared(seedIfEmpty = false): Promise<void> {
  const { data, error } = await sharedView(sharedRaw).from("app_shared").select("key,data");
  if (!error && data) {
    for (const row of data) {
      try {
        localStorage.setItem(sharedKey(row.key), JSON.stringify(row.data));
      } catch {
        /* ignore */
      }
    }
    listeners.forEach((cb) => cb());
    if (seedIfEmpty) {
      // The 2027 season goes on the shared calendar once. Built on what the cloud just
      // returned, so the meets already there stay; the marker keeps a meet the coach
      // removes afterwards from coming back.
      const list = data.find((r) => r.key === "competitions")?.data as Meet[] | undefined;
      const seasons = (data.find((r) => r.key === "calendarSeasons")?.data as string[] | undefined) ?? [];
      if (!list) setSharedCompetitions(DEFAULT_MEETS);
      else {
        const next = officialNames(seasons.includes("2027") ? list : addSeason(list, CALENDAR_2027));
        if (next !== list) setSharedCompetitions(next);
      }
      if (!seasons.includes("2027")) setSharedData("calendarSeasons", [...seasons, "2027"]);
    }
  }
  sharedChannel?.unsubscribe();
  sharedChannel = sharedRaw
    .channel("app_shared")
    .on("postgres_changes", { event: "*", schema: "public", table: "app_shared" }, (payload) => {
      const r = payload.new as { key?: string; data?: unknown } | null;
      if (!r?.key) return;
      try {
        localStorage.setItem(sharedKey(r.key), JSON.stringify(r.data));
      } catch {
        /* ignore */
      }
      listeners.forEach((cb) => cb());
    })
    .subscribe();
}
