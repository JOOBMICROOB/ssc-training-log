/**
 * What a coach keeps for themselves about an athlete: private note, to-dos, archived, numbers
 * hidden, which coach. The device keeps a copy (that is also the buffer without internet); the
 * coach's own row in `coach_private` (0026) brings it to their other devices. Nobody else can
 * read that row. Without the table everything stays on the device, as it always did.
 */
import { coachSupabase } from "../../lib/supabase";

export type CoachTodo = { id: string; text: string; done: boolean; at: number; /** last change */ ts?: number; /** removed: stays, so another device doesn't bring it back */ gone?: boolean };
type Fields = { note?: string; hideMaxes?: boolean; coachId?: string; disabled?: boolean };
export type Private = Fields & { todos?: CoachTodo[]; /** what was checked off on Today, and when; with a minus = taken back (today.ts) */ ticked?: Record<string, number>; /** when each field last changed */ t?: Partial<Record<keyof Fields, number>> };
export type PrivateMap = Record<string, Private>;

const FIELDS = ["note", "hideMaxes", "coachId", "disabled"] as const;
const byKey = (_: string, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
/** The database gives the keys back in another order. */
export const same = (a: unknown, b: unknown) => JSON.stringify(a, byKey) === JSON.stringify(b, byKey);

/** Two devices' copies into one: per field and per to-do the last change wins. Nothing written before this existed gets lost. */
export function mergePrivate(mine: PrivateMap, cloud: PrivateMap, now = Date.now()): PrivateMap {
  const out: PrivateMap = {};
  for (const id of new Set([...Object.keys(cloud), ...Object.keys(mine)])) {
    const a = mine[id] ?? {}, b = cloud[id] ?? {}, r: Private = {}, t: NonNullable<Private["t"]> = {};
    const put = <K extends (typeof FIELDS)[number]>(k: K) => {
      const at = a.t?.[k] ?? 0, bt = b.t?.[k] ?? 0;
      const from = a[k] === undefined ? b : b[k] === undefined || at > bt ? a : b;
      if (from[k] === undefined) return;
      r[k] = from[k];
      const stamp = Math.max(at, bt);
      if (stamp) t[k] = stamp;
      // An old note from before notes travelled, next to another one: both stay.
      if (k === "note" && !at && a.note?.trim() && !(b.note ?? "").includes(a.note.trim())) {
        r.note = [b.note?.trim(), a.note.trim()].filter(Boolean).join(" / ");
        if (b.note !== undefined) t.note = now;
      }
    };
    FIELDS.forEach(put);
    if (Object.keys(t).length) r.t = t;
    const todos = new Map<string, CoachTodo>();
    for (const x of [...(b.todos ?? []), ...(a.todos ?? [])]) { const old = todos.get(x.id); if (!old || (x.ts ?? 0) > (old.ts ?? 0)) todos.set(x.id, x); }
    if (todos.size) r.todos = [...todos.values()].sort((x, y) => x.at - y.at);
    // Checked off on Today: the last moment counts, and after a month nobody asks for it any more.
    const ticks = Object.entries({ ...b.ticked, ...a.ticked }).map(([k]) => { const x = a.ticked?.[k] ?? 0, y = b.ticked?.[k] ?? 0; return [k, Math.abs(x) > Math.abs(y) ? x : y] as const; }).filter(([, at]) => now - Math.abs(at) < 31 * 86_400_000);
    if (ticks.length) r.ticked = Object.fromEntries(ticks);
    if (Object.keys(r).length) out[id] = r;
  }
  return out;
}

// ---- on this device ----
const KEY = "ssc.coach.overlay"; // before 0026 there was one copy per browser, whoever was signed in
let uid: string | null = null;
const key = () => (uid ? `${KEY}.${uid}` : KEY);
export function readPrivate(): PrivateMap {
  try { return JSON.parse(localStorage.getItem(key()) || "{}") as PrivateMap; } catch { return {}; }
}
function keep(m: PrivateMap): boolean {
  try {
    localStorage.setItem(key(), JSON.stringify(m));
    // The older copy keeps up until the cloud has it, so going back to an older version loses nothing.
    if (uid && localStorage.getItem(KEY) && localStorage.getItem(`${KEY}.owner`) === uid) localStorage.setItem(KEY, JSON.stringify(m));
    return true;
  } catch { return false; }
}

// ---- with the cloud ----
type Row = { data: { data: PrivateMap } | null; error: { code?: string } | null };
const table = () => (coachSupabase as unknown as { from: (t: string) => {
  select: (c: string) => { eq: (c: string, v: string) => { maybeSingle: () => PromiseLike<Row> } };
  upsert: (row: object, o: { onConflict: string }) => PromiseLike<{ error: { code?: string } | null }>;
} }).from("coach_private");

let onChange: () => void = () => {};
export const whenPrivateChanges = (f: () => void) => { onChange = f; };
let absentAt = 0; // this database had no such table (yet), and when that was
const absent = () => Date.now() - absentAt < 5 * 60_000;
let askedAt = 0;
let saved = false; // the cloud holds everything this device has
let busy: Promise<void> | null = null, again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Bring this device and the cloud together. Failing is harmless: the device keeps its copy and tries again. */
export function syncPrivate(): Promise<void> {
  if (!uid || absent()) return Promise.resolve();
  if (busy) { again = true; return busy; }
  busy = run().catch(() => { saved = false; }).finally(() => { busy = null; if (again) { again = false; void syncPrivate(); } });
  return busy;
}
async function run() {
  const me = uid!;
  askedAt = Date.now();
  const { data, error } = await table().select("data").eq("user_id", me).maybeSingle();
  if (uid !== me) return;
  if (error) { if (error.code === "42P01" || error.code === "PGRST205") absentAt = Date.now(); saved = false; return; }
  const cloud = data?.data ?? {}, mine = readPrivate(), all = mergePrivate(mine, cloud);
  let onDevice = true;
  if (!same(all, mine)) { onDevice = keep(all); onChange(); }
  if (!same(all, cloud)) {
    const r = await table().upsert({ user_id: me, data: all, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (uid !== me) return;
    if (r.error) { saved = false; return; }
  }
  if (onDevice && !same(readPrivate(), all)) { again = true; return; } // typed on while it was saving
  saved = true;
  try { if (localStorage.getItem(`${KEY}.owner`) === me) localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

export function writePrivate(m: PrivateMap) {
  keep(m);
  saved = false;
  onChange();
  clearTimeout(timer);
  timer = setTimeout(() => void syncPrivate(), 800);
}
/** Coming back to the console: what was checked off on another device. One tiny row, so no need to wait for the big round. */
export const freshenPrivate = () => { if (Date.now() - askedAt > 15_000) void syncPrivate(); };
/** Archived: since when (0 = before that was kept), else undefined. */
export const archivedSince = (athleteId: string): number | undefined => { const p = readPrivate()[athleteId]; return p?.disabled ? p.t?.disabled ?? 0 : undefined; };
const retry = () => { if (!saved) void syncPrivate(); };

/** After signing in. What an older version left in this browser goes to whoever signs in first, as it did before. */
export function startPrivate(userId: string): Promise<void> {
  if (uid !== userId) {
    uid = userId; absentAt = 0; saved = false;
    try {
      const old = localStorage.getItem(KEY), owner = localStorage.getItem(`${KEY}.owner`);
      if (old && !owner) { localStorage.setItem(`${KEY}.owner`, userId); if (!localStorage.getItem(key())) localStorage.setItem(key(), old); }
    } catch { /* storage unavailable */ }
    if (typeof window !== "undefined") { window.removeEventListener("online", retry); window.addEventListener("online", retry); }
  }
  return syncPrivate();
}
/** Signing out: private notes don't stay behind in this browser, once they are safe in the cloud. */
export async function stopPrivate(): Promise<void> {
  if (!uid) return;
  clearTimeout(timer);
  if (!absent() && !saved) await Promise.race([syncPrivate(), new Promise((r) => setTimeout(r, 3000))]);
  if (saved) try { localStorage.removeItem(key()); } catch { /* storage unavailable */ }
  uid = null; saved = false;
}
