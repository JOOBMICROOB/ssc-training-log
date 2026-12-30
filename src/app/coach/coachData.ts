/**
 * Coach-console data layer.
 *
 * Every athlete surfaces as a uniform `ClientRow`, built from the same data their phone
 * app reads and writes: adherence, current session, bodyweight, PRs, check-in and meet
 * opt-ins. The roster is whatever the coach's account can see; nobody is hardcoded.
 *
 * A thin coach-side overlay (private note, program-due, city/competing flag)
 * lives in coachPrivate.ts — that's the coach's own planning metadata, not the
 * athlete's training log.
 */
import { meetIsOver } from "../../lib/data/meets";
import {
  getDashboardModel,
  subscribeDashboard,
  coachSetOptIn,
  getSharedCompetitions,
  setSharedCompetitions,
  sentNotes,
  sessionOnDate,
  viewDashboard,
  hydrateAthletesReadonly,
  isLoaded,
  type DashboardModel,
  type DashboardData,
} from "../../lib/data/athleteData";
import { externalsText, newWeeks } from "../../lib/program/externals";
import { plannedWeeks, programStatus } from "./coachPlanning";
import { archivedSince, readPrivate, whenPrivateChanges, writePrivate, type CoachTodo, type Private } from "./coachPrivate";
import { soft } from "../athlete/softText";
import type { DayLog } from "../../lib/program/program";

export type Coach = { id: string; name: string; head?: boolean };
export type Competition = DashboardData["competitions"][number];

// The real coaches, loaded from Supabase on sign-in (see setCoaches). `id` is the
// coach's code. Defaults to just the seed team until the live list arrives — kept
// as `let` so importers see the updated list (ES module live binding).
export let COACHES: Coach[] = [
  { id: "noa", name: "Noa Depaepe", head: true },
  { id: "mika", name: "Mika Vankerckhove" },
  { id: "maxim", name: "Maxim Stepman" },
];
// user_id → coach code, so an athlete's owner (a UUID) maps to a coach column.
let coachByUserId: Record<string, string> = {};
export const getCoachUserId = (code: string): string | null => Object.keys(coachByUserId).find((u) => coachByUserId[u] === code) ?? null;
/** The nutritionists: a group of their own on Today, of the athletes they follow. */
export let NUTRITIONISTS: { code: string; name: string; photo?: string }[] = [];
export function setNutritionists(list: typeof NUTRITIONISTS) { NUTRITIONISTS = list; emit(); }
/** Replace the coach list with the real coaches from Supabase. */
export function setCoaches(list: { userId: string; code: string; name: string }[]) {
  if (!list.length) return;
  COACHES = list.map((c, i) => ({ id: c.code, name: c.name, head: i === 0 || /noa/i.test(c.name) }));
  coachByUserId = Object.fromEntries(list.map((c) => [c.userId, c.code]));
  emit();
}

export type Due = { label: string; sub: string; days: number | null; flagged?: boolean };
export type MeetOpt = { id: string; name: string; date: string; over: boolean; level: "national" | "international"; opted: boolean };

export type ClientRow = {
  athleteId: string;
  name: string;
  avatar?: string; // uploaded profile photo (data URL)
  city: string;
  competing: boolean;
  coachId: string;
  live: boolean;
  block: string; // "B1 W1"
  session: { title: string; detail: string };
  lastLogged: { what: string; when: string };
  adherence: number; // %
  due: Due;
  checked: boolean; // next block already written — nothing to do right now
  rank: number; // sort key for the board: smaller = needs attention sooner
  note: string; // coach-private
  ping: boolean; // unread athlete message
  // --- expanded detail ---
  bodyweight: { value: string; delta: string; bars: number[] };
  prs: { lift: string; value: string }[];
  prsNote: string;
  externals: string; // "Sleep, stress: a lot" when something new was reported, else ""
  sessionNotes: { last: string; prev: string; week: string };
  message: string;
  // The athlete's real notes to the coach — the coach sees all of them forever.
  notes: { id: string; date: string; text: string; checkedAt?: string; sentAt?: number }[];
  hideMaxes: boolean;
  disabled: boolean; // archived by the coach — hidden from board + switcher, reversible
  disabledAt?: number; // when that was
  realCoach?: string; // whose athlete they are in the database
  onlyHere?: boolean; // put with another coach in this coach's own list, before athletes could really be moved
  shared?: boolean; // in this coach's roster because another coach shared them (not owned)
  owned?: boolean; // this coach owns the athlete (can edit their program)
  nutrition?: boolean; // athlete also does nutrition → followed by the nutritionist
  tracking?: boolean; // athlete has the Nutrition module
  streak: number; // athlete's current logging streak (0 = none)
  opts: MeetOpt[];
};

// Real, cloud-synced athletes the coach owns (from app_profiles). The console
// fills this after startCoachSync so getClients can turn each into a live row —
// this is how a newly created account appears on the board.
export type RealAthlete = { athleteId: string; userId: string; name: string; coachId?: string; shared?: boolean; owned?: boolean; ownerId?: string | null; nutrition?: boolean; tracking?: boolean };
let realAthletes: RealAthlete[] = [];
export function setRealAthletes(list: RealAthlete[]) {
  realAthletes = list;
  teamAt = Date.now(); // they were just read
  emit();
}
let teamAt = 0;
/** The other coaches' athletes again, on opening Today, Team or Shop. Cheap: only what changed is read (hydrateAthletesReadonly). */
export async function refreshTeam(now = false): Promise<void> {
  if (!now && Date.now() - teamAt < 60_000) return;
  teamAt = Date.now();
  await hydrateAthletesReadonly(realAthletes.filter((a) => !a.owned && !a.shared).map((a) => ({ ...a, since: archivedSince(a.athleteId) })));
}
/** The Supabase user id behind an athlete code (for sharing) — null if unknown. */
export function getAthleteUserId(athleteId: string): string | null {
  return realAthletes.find((a) => a.athleteId === athleteId)?.userId ?? null;
}
/** The same, only for an athlete with the Nutrition module. */
export const getTrackedUserId = (athleteId: string): string | null => realAthletes.find((a) => a.athleteId === athleteId && a.tracking)?.userId ?? null;
/** True if this athlete is in the roster because another coach shared them. */
export function isSharedAthlete(athleteId: string): boolean {
  return !!realAthletes.find((a) => a.athleteId === athleteId)?.shared;
}

// --- coach-side overlay (private notes, program-due) -------------------------
export type { CoachTodo };

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}`);
const readOverlay = readPrivate;
type Field = "note" | "hideMaxes" | "coachId" | "disabled";
/** One value for one athlete, with the moment it changed: that is how two devices agree. */
function setField<K extends Field>(athleteId: string, k: K, value: Private[K]) {
  const o = readOverlay(), cur = o[athleteId] ?? {};
  o[athleteId] = { ...cur, [k]: value, t: { ...cur.t, [k]: Date.now() } };
  writePrivate(o);
}
/** What this coach checked off on Today, per athlete. */
export const getTicked = (): Record<string, Record<string, number> | undefined> => Object.fromEntries(Object.entries(readOverlay()).map(([id, p]) => [id, p.ticked]));
export function setTicked(athleteId: string, key: string) {
  const o = readOverlay(), cur = o[athleteId] ?? {};
  o[athleteId] = { ...cur, ticked: { ...cur.ticked, [key]: Date.now() } };
  writePrivate(o);
}
/** The coach's structured notes/to-dos for an athlete (shared across the console). */
export function getCoachTodos(athleteId: string): CoachTodo[] {
  return (readOverlay()[athleteId]?.todos ?? []).filter((n) => !n.gone);
}
function mutTodos(athleteId: string, fn: (list: CoachTodo[]) => CoachTodo[]) {
  const o = readOverlay();
  o[athleteId] = { ...o[athleteId], todos: fn(o[athleteId]?.todos ?? []) };
  writePrivate(o);
}
export function addCoachTodo(athleteId: string, text: string) {
  const t = text.trim();
  if (!t) return;
  mutTodos(athleteId, (list) => [...list, { id: newId(), text: t, done: false, at: Date.now(), ts: Date.now() }]);
}
export function toggleCoachTodo(athleteId: string, id: string) {
  mutTodos(athleteId, (list) => list.map((n) => (n.id === id ? { ...n, done: !n.done, ts: Date.now() } : n)));
}
export function removeCoachTodo(athleteId: string, id: string) {
  mutTodos(athleteId, (list) => list.map((n) => (n.id === id ? { ...n, text: "", gone: true, ts: Date.now() } : n)));
}
export const setCoachNote = (athleteId: string, note: string) => setField(athleteId, "note", note);
export const setHideMaxes = (athleteId: string, hideMaxes: boolean) => setField(athleteId, "hideMaxes", hideMaxes);
/** Archive or restore an athlete: only the list of this coach changes, nothing of the athlete. Use roster.tsx, which also stops / starts reading them. */
export const setAthleteDisabled = (athleteId: string, disabled: boolean) => setField(athleteId, "disabled", disabled);
export const athleteDisabled = (athleteId: string): boolean => readOverlay()[athleteId]?.disabled === true;
/** Really moved (0028): the coach picked by hand in this list, from before that existed, no longer counts. */
export const forgetCoach = (athleteId: string) => { if (readOverlay()[athleteId]?.coachId) setField(athleteId, "coachId", ""); };
/** Coach toggles an athlete's meet entry (the only way to withdraw one). */
export function toggleOpt(athleteId: string, compId: string, opted: boolean) {
  coachSetOptIn(athleteId, compId, opted); // their own data, so it reaches their app
  emit();
}

// --- change notifications ----------------------------------------------------
const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((l) => l());
}
whenPrivateChanges(emit);
export function subscribeCoach(cb: () => void): () => void {
  listeners.add(cb);
  // Live-athlete edits (from either side) also refresh the console.
  const unsubData = subscribeDashboard(cb);
  return () => {
    listeners.delete(cb);
    unsubData();
  };
}

// --- live athlete row --------------------------------------------------------
function abbrevBlock(blockLabel: string): string {
  // "BLOCK 1 · WEEK 1" → "B1 W1"
  const b = blockLabel.match(/BLOCK\s*(\d+)/i)?.[1] ?? "1";
  const w = blockLabel.match(/WEEK\s*(\d+)/i)?.[1] ?? "1";
  return `B${b} W${w}`;
}

/** The newest day the athlete really logged a set: which session, and when. */
export function lastLoggedOf(athleteId: string, today = isoToday()): { what: string; when: string } {
  const d = viewDashboard(athleteId);
  const date = Object.keys(d.programLogs ?? {}).sort().reverse().find((k) => k <= today && hasRealLog(d.programLogs[k]));
  if (!date) return { what: "Nothing yet", when: "" };
  const s = sessionOnDate(d, date);
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);
  const when = days === 0 ? "Today" : days === 1 ? "Yesterday" : `${new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "")}`;
  return { what: s.rest || !s.exercises.length ? "Session" : soft(s.name).replace(/ session$/i, ""), when };
}
const hasRealLog = (day: DayLog | undefined) =>
  Object.values(day?.sets ?? {}).some((x) => (x.weightKg != null && !x.prefill) || x.done || x.failed || x.repsDone != null || x.heldSeconds != null) ||
  Object.values(day?.cardio ?? {}).some((c) => c.done || !!c.time || !!c.distance);

/** Build a live ClientRow for any real, cloud-synced athlete from their model. */
function liveRow(model: DashboardModel, overlay: Private, opt: { athleteId: string; name: string; coachId: string }): ClientRow {
  const opts: MeetOpt[] = model.competitions
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((c) => ({ id: c.id, name: c.name, date: c.date, over: meetIsOver(c), level: c.level, opted: model.optedInComps.includes(c.id) }));
  const lastMsg = model.notes.sent[0];
  const told = newWeeks(model.externals, model.externalsSeen, isoToday());
  const bwBars = model.bwEntries.slice(-8).map((e) => e.kg);
  return {
    athleteId: opt.athleteId,
    name: opt.name,
    avatar: model.athlete.avatar,
    city: "—",
    competing: opts.some((o) => o.opted && !o.over), // a meet that is over no longer counts
    coachId: opt.coachId,
    live: true,
    block: abbrevBlock(model.blockLabel),
    session: { title: model.todayCard.title, detail: model.todayCard.part ? `${model.todayCard.part} logged` : soft(model.blockLabel).replace(" · ", ", ") },
    lastLogged: lastLoggedOf(opt.athleteId),
    adherence: parseInt(model.adherence.percent, 10) || 0,
    due: { label: "No program", sub: "write the first week", days: 0 }, // until withPlan() finds written weeks
    checked: false,
    rank: 0,
    note: overlay.note ?? "",
    ping: sentNotes(model).some((n) => !n.checkedAt), // unread notes only
    bodyweight: {
      value: model.bw.currentLabel,
      delta: `${model.bwEntries.length} weigh-ins`,
      bars: bwBars,
    },
    prs: model.prs.map((p) => ({ lift: p.lift, value: p.value })),
    prsNote: model.totals.comp === "—" ? "No comp total yet." : `Best comp total ${model.totals.comp} kg.`,
    externals: told.length ? externalsText(model.externals![told[0]]) : "",
    sessionNotes: {
      last: lastMsg?.text ?? "",
      prev: model.notes.sent[1]?.text ?? "",
      week: "",
    },
    message: lastMsg?.text ?? "",
    notes: sentNotes(model).sort((a, b) => b.date.localeCompare(a.date)),
    hideMaxes: overlay.hideMaxes ?? false,
    disabled: overlay.disabled ?? false,
    streak: model.streak ?? 0,
    opts,
  };
}

// --- public reads ------------------------------------------------------------
function isoToday(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

/**
 * Overlay each row with real programming status from the coach's written weeks.
 * Athletes with no written program keep "No program" but
 * still get a sensible sort key so the board can order by "needs a week".
 */
function withPlan(r: ClientRow, today: string): ClientRow {
  const st = programStatus(r.athleteId, today);
  if (st.state === "none") {
    const days = r.due.days;
    // Brand-new athletes (nothing logged, no block) need a programme written —
    // float them up near the flagged rows rather than burying them.
    const brandNew = r.adherence === 0 && (r.block === "—" || r.block === "");
    const rank = r.due.flagged ? -50 + (days ?? 0) : brandNew ? -20 : days == null ? 900 : 200 + days;
    return { ...r, checked: days != null && days > 7 && !r.due.flagged, rank };
  }
  return {
    ...r,
    due: {
      label: st.label,
      sub: st.sub,
      days: st.daysUntil,
      flagged: st.state === "overdue" || (st.state === "due" && (st.daysUntil ?? 99) <= 1),
    },
    checked: st.checked,
    rank: st.rank,
  };
}

const made = new Map<string, { model: DashboardModel; plan: unknown; rest: string; row: ClientRow }>();
export function getClients(coachId?: string, opts?: { includeDisabled?: boolean }): ClientRow[] {
  const overlay = readOverlay();
  const today = isoToday();
  const seen = new Set<string>();
  const rows: ClientRow[] = [];

  // Every real account this coach OWNS or has SHARED to them (cloud-synced live
  // rows from startCoachSync). This is the whole roster — no hardcoded athletes,
  // so each coach sees only their own people.
  for (const a of realAthletes) {
    if (seen.has(a.athleteId)) continue;
    seen.add(a.athleteId);
    const o = overlay[a.athleteId] ?? {};
    // The athlete's column = their OWNER coach (mapped from user_id), so the
    // Team board groups everyone under the right coach.
    const real = (a.ownerId ? coachByUserId[a.ownerId] : undefined) ?? a.coachId ?? "noa", owner = o.coachId || real;
    // This runs at every tap, for everyone: a row is only made again when something in it changed.
    const model = getDashboardModel(a.athleteId), plan = plannedWeeks(a.athleteId), rest = JSON.stringify([a, o, owner, today]), h = made.get(a.athleteId);
    if (h && h.model === model && h.plan === plan && h.rest === rest) { rows.push(h.row); continue; }
    const row = withPlan({ ...liveRow(model, o, { athleteId: a.athleteId, name: a.name, coachId: owner }), disabledAt: o.disabled ? o.t?.disabled : undefined, onlyHere: owner !== real, realCoach: real, shared: a.shared, owned: a.owned, nutrition: a.nutrition, tracking: a.tracking }, today);
    made.set(a.athleteId, { model, plan, rest, row });
    rows.push(row);
  }

  const scoped = !coachId ? rows : NUTRITIONISTS.some((n) => n.code === coachId) ? rows.filter((r) => r.nutrition) : rows.filter((r) => r.coachId === coachId);
  // Disabled (archived) athletes are hidden everywhere unless explicitly asked
  // for — that's how the roster and the top-right switcher stay decluttered.
  return opts?.includeDisabled ? scoped : scoped.filter((r) => !r.disabled);
}

/** Someone this coach works with. Put with another coach in their own list (`onlyHere`) = no longer, also when the real move still has to be done. */
export const isMine = (c: Pick<ClientRow, "owned" | "shared" | "onlyHere" | "coachId">, me: string) => !!(c.owned || c.shared) && !(c.onlyHere && c.coachId !== me);

// --- competition catalogue (coach-managed, shared to every athlete) ----------
export function getCompetitions(): Competition[] {
  return getSharedCompetitions().slice().sort((a, b) => a.date.localeCompare(b.date));
}
export function addCompetition(c: Competition) {
  setSharedCompetitions([...getSharedCompetitions(), c]);
  emit();
}
export function updateCompetition(id: string, patch: Partial<Competition>) {
  setSharedCompetitions(getSharedCompetitions().map((c) => (c.id === id ? { ...c, ...patch } : c)));
  emit();
}
export function removeCompetition(id: string) {
  setSharedCompetitions(getSharedCompetitions().filter((c) => c.id !== id));
  emit();
}

export function teamSummary() {
  const all = getClients();
  const groups = [...COACHES.map((c) => ({ c, photo: undefined as string | undefined, nutrition: false })), ...NUTRITIONISTS.map((n) => ({ c: { id: n.code, name: n.name } as Coach, photo: n.photo, nutrition: true }))];
  return groups.map(({ c, photo, nutrition }) => {
    const roster = all.filter((r) => (nutrition ? r.nutrition : r.coachId === c.id));
    const read = roster.filter((r) => isLoaded(r.athleteId)); // someone who could not be read is unknown, not 0%
    const avg = read.length ? Math.round(read.reduce((s, r) => s + r.adherence, 0) / read.length) : null;
    return {
      coach: c, photo, nutrition,
      members: roster,
      count: roster.length,
      competing: roster.filter((r) => r.competing).length,
      avgAdherence: avg,
      dueSoon: roster.filter((r) => r.due.days !== null && r.due.days <= 3).length,
      flagged: roster.filter((r) => r.due.flagged).length,
    };
  });
}
