/**
 * Cloud sync for the coach's built programs, so the builder / calendar / weeks
 * grid look the same on every device the coach signs in on.
 *
 * The CLOUD is the truth: programs live in the COACH's OWN `app_state` row (keyed
 * by the coach's user id) under `data.coachPrograms = { [athleteId]: { program,
 * updatedAt } }`. That row is private to the coach under RLS — athletes never see
 * these drafts (they only ever see what's published into their own row).
 *
 * - On console start we PULL the row into memory (coachProgram's store) before
 *   the console renders. Nothing is kept in localStorage long-term any more — ~30
 *   full programs there is what filled the browser's ~5 MB quota.
 * - Every real edit runs through saveProgram → pushProgram: it's buffered in
 *   localStorage (`ssc.coach.program.pending.*`) until the cloud confirms it, then
 *   the buffer is cleared. A closed tab / lost signal just resends on the next open.
 * - Nothing is ever silently dropped: an edit that can't safely overwrite the cloud
 *   copy (another device was newer, or this device was working from a fallback
 *   while offline) is parked under `coachProgramsConflicts`, and the one-time move
 *   off the old per-device copies backs everything up under `coachProgramsBackups`.
 */
import { coachSupabase } from "../../lib/supabase";
import {
  setProgramSaveHook, saveProgramLocalOnly, peekStoredProgram, clearProgramMemory, loadProgram, publishedWeeksAsProgram,
  LEGACY_PROG_PREFIX, type Program,
} from "./coachProgram";
import { viewDashboard } from "../../lib/data/athleteData";
import { keepRows, keptRows, rowsOpen } from "../../lib/data/rowCache";

/** How many weeks in a program actually hold training (a day with exercises or cardio). */
const trainingWeeks = (p: Program): number =>
  p.mesocycles.reduce((n, m) => n + m.weeks.filter((w) => w.days.some((d) => !d.rest && (d.exercises.length > 0 || (d.cardio?.length ?? 0) > 0))).length, 0);
/** Training-week count of whatever this device currently holds for an athlete. */
const heldTrainingWeeks = (aid: string): number => {
  const p = peekStoredProgram(aid);
  return p ? trainingWeeks(p) : 0;
};

type Entry = { program: Program; updatedAt: string };
type PendingEntry = Entry & { cloudBased?: boolean };
type Backup = { savedAt: string; local: Record<string, Entry>; cloudReplaced: Record<string, Entry> };
type CoachData = Record<string, unknown> & {
  coachPrograms?: Record<string, Entry>;
  coachProgramsBackups?: Record<string, Backup>;
  coachProgramsConflicts?: Record<string, Entry[]>;
  noticesSent?: string[]; // one-off pushes already sent (coachAuth)
};

const untyped = coachSupabase as unknown as {
  from: (t: string) => {
    select: (c: string) => { eq: (col: string, v: string) => { maybeSingle: () => Promise<{ data: { data?: CoachData; updated_at?: string } | null; error: unknown }> } };
    upsert: (v: unknown, o?: unknown) => { select: (c: string) => Promise<{ data: { updated_at?: string }[] | null; error: unknown }> };
  };
};

let coachUserId: string | null = null;
let pending: Record<string, PendingEntry> = {}; // edits waiting for the next flush
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let onlineHooked = false;
// Athletes the coach has edited this session. Their in-memory copy is authoritative —
// a cloud pull must never auto-overwrite live work the coach is building right now.
const touched = new Set<string>();
// Athletes whose in-memory program is built on the cloud copy. A program that is NOT
// (a fallback shown while the cloud couldn't be read) may never overwrite a real
// cloud block — its edits are parked as a conflict instead.
const cloudBased = new Set<string>();
let cloudLoaded = false;
let migrationTried = false; // one attempt per session (each attempt writes a backup)
let failStreak = 0; // consecutive failed flushes → retry backoff

const BACKUP_DAYS = 30;
const tsKey = (aid: string) => `ssc.coach.program.ts.${aid}`;
const pendKey = (aid: string) => `ssc.coach.program.pending.${aid}`;
const PEND_PREFIX = "ssc.coach.program.pending.";
const localTs = (aid: string): string => {
  try { return localStorage.getItem(tsKey(aid)) ?? ""; } catch { return ""; }
};
const setLocalTs = (aid: string, ts: string) => {
  try { localStorage.setItem(tsKey(aid), ts); } catch { /* ignore */ }
};

/** Every localStorage entry whose key starts with `prefix`, parsed. */
function readPrefixed<T>(prefix: string): Record<string, T> {
  const out: Record<string, T> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      try { out[k.slice(prefix.length)] = JSON.parse(localStorage.getItem(k) ?? "null") as T; } catch { /* skip corrupt */ }
    }
  } catch {
    /* storage unavailable */
  }
  return out;
}
const removeKey = (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };

/** Clear a buffered edit once the cloud holds it — unless a newer edit replaced it. */
function clearPending(aid: string, updatedAt: string) {
  let cur: PendingEntry | null = null;
  try { cur = JSON.parse(localStorage.getItem(pendKey(aid)) ?? "null") as PendingEntry | null; } catch { /* corrupt → clear */ }
  if (!cur || cur.updatedAt <= updatedAt) removeKey(pendKey(aid));
}

/** The row to LOOK at: from this computer when nothing changed since. To write, always `readCoachRow` (the cloud itself). */
async function lookAtCoachRow(): Promise<CoachData | null> {
  const id = coachUserId;
  if (!id || !rowsOpen()) return readCoachRow();
  const [kept, moment] = await Promise.all([keptRows([id]), untyped.from("app_state").select("updated_at").eq("user_id", id).maybeSingle()]);
  if (moment.error) throw moment.error;
  const k = kept.get(id);
  if (k && k.at === moment.data?.updated_at) return JSON.parse(k.json) as CoachData;
  const { data, error } = await untyped.from("app_state").select("updated_at,data").eq("user_id", id).maybeSingle();
  if (error) throw error;
  if (data?.data && data.updated_at) keepRows(new Map([[id, { at: data.updated_at, json: JSON.stringify(data.data) }]]));
  return data?.data ?? {};
}
export async function readCoachRow(): Promise<CoachData | null> {
  if (!coachUserId) return null;
  const { data, error } = await untyped.from("app_state").select("data").eq("user_id", coachUserId).maybeSingle();
  if (error) throw error;
  return data?.data ?? {};
}

/**
 * Read-merge-write the coach's row; true once the cloud accepted it. One at a time: this
 * row holds every program, so two writes that both started from the same copy would undo
 * each other. EVERYTHING that writes this row goes through here.
 */
let rowQueue: Promise<unknown> = Promise.resolve();
export function writeCoachRow(mutate: (cur: CoachData) => CoachData): Promise<boolean> {
  const next = rowQueue.then(() => writeRowNow(mutate));
  // A request that never answers (laptop asleep) must not hold up later saves for good.
  let timer: ReturnType<typeof setTimeout>;
  rowQueue = Promise.race([next, new Promise((r) => { timer = setTimeout(r, 30_000); })]).then(() => clearTimeout(timer));
  return next;
}
async function writeRowNow(mutate: (cur: CoachData) => CoachData): Promise<boolean> {
  if (!coachUserId) return false;
  try {
    const cur = (await readCoachRow()) ?? {};
    const id = coachUserId, data = mutate(cur);
    const { data: put, error } = await untyped.from("app_state").upsert({ user_id: id, data }, { onConflict: "user_id" }).select("updated_at");
    // What was just saved is the newest: the next refresh doesn't have to read every program again.
    if (!error && put?.[0]?.updated_at) keepRows(new Map([[id, { at: put[0].updated_at, json: JSON.stringify(data) }]]));
    return !error;
  } catch {
    return false;
  }
}

const sameProgram = (a: Program | undefined, b: Program | undefined) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

/**
 * Keep the coach's row lean: drop backup / parked copies that are identical to the
 * current program (nothing to restore) and empty backups. Writes only if it shrank.
 */
async function compactRow(cur: CoachData): Promise<void> {
  let changed = false;
  const shrink = (cur: CoachData): CoachData => {
    changed = false;
    const programs = cur.coachPrograms ?? {};
    const backups: Record<string, Backup> = {};
    for (const [k, b] of Object.entries(pruneBackups(cur.coachProgramsBackups))) {
      const keep = (m: Record<string, Entry> | undefined) =>
        Object.fromEntries(Object.entries(m ?? {}).filter(([aid, e]) => !sameProgram(programs[aid]?.program, e?.program)));
      const local = keep(b.local), cloudReplaced = keep(b.cloudReplaced);
      if (Object.keys(local).length || Object.keys(cloudReplaced).length) backups[k] = { ...b, local, cloudReplaced };
    }
    const conflicts: Record<string, Entry[]> = {};
    for (const [aid, list] of Object.entries(cur.coachProgramsConflicts ?? {})) {
      const kept = (list ?? []).filter((e) => !sameProgram(programs[aid]?.program, e?.program));
      if (kept.length) conflicts[aid] = kept;
    }
    changed = JSON.stringify(backups) !== JSON.stringify(cur.coachProgramsBackups ?? {})
      || JSON.stringify(conflicts) !== JSON.stringify(cur.coachProgramsConflicts ?? {});
    return { ...cur, coachProgramsBackups: backups, coachProgramsConflicts: conflicts };
  };
  try {
    shrink(cur);
    if (changed) await writeCoachRow(shrink);
  } catch {
    /* best-effort */
  }
}

/** Backups older than BACKUP_DAYS are dropped so the row doesn't grow forever. */
function pruneBackups(b: CoachData["coachProgramsBackups"]): Record<string, Backup> {
  const cutoff = new Date(Date.now() - BACKUP_DAYS * 86400000).toISOString();
  return Object.fromEntries(Object.entries(b ?? {}).filter(([, v]) => (v?.savedAt ?? "") >= cutoff));
}

/** Wire the save hook so every real program edit mirrors to the cloud. */
export function enableCoachProgramSync(userId: string) {
  coachUserId = userId;
  setProgramSaveHook(pushProgram);
  if (!onlineHooked && typeof window !== "undefined") {
    onlineHooked = true;
    window.addEventListener("online", () => { if (Object.keys(pending).length) void flush(); });
  }
}

export function disableCoachProgramSync() {
  coachUserId = null;
  pending = {};
  touched.clear();
  cloudBased.clear();
  cloudLoaded = false;
  migrationTried = false;
  clearProgramMemory();
  if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
  setProgramSaveHook(null);
}

/** Pull the coach's cloud programs into memory. Await before rendering. */
export async function pullCoachPrograms(): Promise<void> {
  if (!coachUserId) return;
  let base: CoachData;
  try {
    base = (await lookAtCoachRow()) ?? {};
  } catch {
    // Offline / auth hiccup: run on whatever this device still has (old per-device
    // copies + unsent edits). Nothing is deleted; these are NOT cloud-based, so
    // they can never overwrite a real cloud block later.
    if (!cloudLoaded) {
      for (const [aid, p] of Object.entries(readPrefixed<Program>(LEGACY_PROG_PREFIX))) {
        if (p && !touched.has(aid) && !peekStoredProgram(aid)) saveProgramLocalOnly(p);
      }
      for (const [aid, e] of Object.entries(readPrefixed<PendingEntry>(PEND_PREFIX))) {
        if (e?.program && !touched.has(aid)) saveProgramLocalOnly(e.program);
      }
    }
    return;
  }
  cloudLoaded = true;

  const programs = base.coachPrograms ?? {};
  // Snapshot this device's last-write times BEFORE the cloud loop below updates
  // them — the migration needs the originals to tell a newer local copy apart.
  const tsBefore: Record<string, string> = {};
  for (const aid of Object.keys(readPrefixed<unknown>(LEGACY_PROG_PREFIX))) tsBefore[aid] = localTs(aid);
  for (const [aid, entry] of Object.entries(programs)) {
    if (!entry?.program) continue;
    // Never auto-overwrite an athlete the coach is actively building this session.
    if (touched.has(aid)) continue;
    // Take the cloud when this device holds nothing yet, or when the cloud is newer
    // than this device's last write and isn't a lower-content copy.
    const held = peekStoredProgram(aid);
    const newer = !localTs(aid) || entry.updatedAt > localTs(aid);
    if (!held || (newer && trainingWeeks(entry.program) >= heldTrainingWeeks(aid))) {
      saveProgramLocalOnly(entry.program);
      setLocalTs(aid, entry.updatedAt);
    }
    cloudBased.add(aid);
  }

  if (!migrationTried) {
    migrationTried = true;
    const old = Object.keys(tsBefore).length > 0;
    await migrateLegacy(base, tsBefore);
    if (old) { const now = await readCoachRow().catch(() => null); if (now) await compactRow(now); }
    else void compactRow(base); // only tidying up: nobody waits for it
  }
  // An old per-device copy that couldn't be moved yet (still on disk) for an athlete
  // the cloud has nothing for: show it rather than a stale seed.
  for (const [aid, p] of Object.entries(readPrefixed<Program>(LEGACY_PROG_PREFIX))) {
    if (p?.mesocycles && !programs[aid] && !touched.has(aid) && !peekStoredProgram(aid)) saveProgramLocalOnly(p);
  }

  // Edits a previous session buffered but never got confirmed: if they're newer
  // than the cloud, restore them and send them again; otherwise they're done.
  for (const [aid, e] of Object.entries(readPrefixed<PendingEntry>(PEND_PREFIX))) {
    if (!e?.program || touched.has(aid)) continue;
    const c = programs[aid];
    if (c && c.updatedAt >= e.updatedAt) { removeKey(pendKey(aid)); continue; }
    saveProgramLocalOnly(e.program);
    if (e.cloudBased || !c) cloudBased.add(aid); else cloudBased.delete(aid);
    touched.add(aid);
    pending[aid] = e;
  }
  if (Object.keys(pending).length) schedule(800);
}

/**
 * One-time move off the old per-device copies (`ssc.coach.program.v2.*`):
 *  1. back up EVERY local copy (+ any cloud copy it will replace) in the cloud,
 *  2. upload the local copy where it's the better one (no cloud copy, newer, or more
 *     training weeks — never risk dropping weeks),
 *  3. read the cloud back and only then delete each local copy it confirms.
 * Any failure stops before deleting; it simply retries on the next open.
 */
async function migrateLegacy(base: CoachData, tsBefore: Record<string, string>): Promise<void> {
  const legacy = readPrefixed<Program>(LEGACY_PROG_PREFIX);
  const ids = Object.keys(legacy).filter((aid) => legacy[aid]?.mesocycles);
  if (!ids.length) return;
  const cloud = base.coachPrograms ?? {};
  const savedAt = new Date().toISOString();

  const upload: Record<string, Entry> = {};
  for (const aid of ids) {
    if (touched.has(aid)) continue;
    const local = legacy[aid];
    const c = cloud[aid];
    if (trainingWeeks(local) === 0) continue; // nothing to keep (still backed up below)
    const ts = tsBefore[aid] ?? "";
    // Newest wins. (Not "most weeks": an old, longer block must never replace the
    // current one. Anything that loses is still in the backup, and
    // repairProgramsFromPublished restores it if it turns out to be the right one.)
    const localWins = !c || (!!ts && ts > c.updatedAt);
    if (localWins) upload[aid] = { program: local, updatedAt: savedAt };
  }

  // 1. Backup first.
  const backup: Backup = {
    savedAt,
    // Only copies that differ from the cloud — an identical one adds nothing but weight
    // to a row that's read + written on every save.
    local: Object.fromEntries(ids
      .filter((aid) => !cloud[aid] || !sameProgram(cloud[aid].program, legacy[aid]))
      .map((aid) => [aid, { program: legacy[aid], updatedAt: tsBefore[aid] || savedAt }])),
    cloudReplaced: Object.fromEntries(Object.keys(upload).filter((aid) => cloud[aid]).map((aid) => [aid, cloud[aid]])),
  };
  const backedUp = await writeCoachRow((cur) => ({
    ...cur,
    coachProgramsBackups: { ...pruneBackups(cur.coachProgramsBackups), [savedAt]: backup },
  }));
  if (!backedUp) return;

  // 2. Upload the local winners.
  if (Object.keys(upload).length) {
    const ok = await writeCoachRow((cur) => ({ ...cur, coachPrograms: { ...(cur.coachPrograms ?? {}), ...upload } }));
    if (!ok) return;
    for (const [aid, e] of Object.entries(upload)) {
      saveProgramLocalOnly(e.program);
      setLocalTs(aid, e.updatedAt);
      cloudBased.add(aid);
    }
  }

  // 3. Verify, then free the local copies.
  let after: CoachData | null = null;
  try { after = await readCoachRow(); } catch { return; }
  if (!after?.coachProgramsBackups?.[savedAt]) return;
  for (const aid of ids) {
    const c = after.coachPrograms?.[aid];
    const safe = upload[aid] ? c?.updatedAt === upload[aid].updatedAt : !!c || trainingWeeks(legacy[aid]) === 0;
    if (safe) removeKey(LEGACY_PROG_PREFIX + aid);
  }
}

function pushProgram(p: Program) {
  if (!coachUserId) return;
  const aid = p.athleteId;
  const updatedAt = new Date().toISOString();
  touched.add(aid);
  const entry: PendingEntry = { program: p, updatedAt, cloudBased: cloudBased.has(aid) };
  pending[aid] = entry;
  // Buffer locally until the cloud confirms it (survives a closed tab / no signal).
  try { localStorage.setItem(pendKey(aid), JSON.stringify(entry)); } catch { /* still flushes from memory */ }
  setLocalTs(aid, updatedAt);
  // Every flush reads + writes the coach's whole program row; batch rapid edits.
  if (failStreak === 0) schedule(2500);
}

function schedule(ms: number) {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void flush(), ms);
}

/** Everything built here is in the cloud: true once it is. */
export async function saveProgramsNow(): Promise<boolean> {
  if (pushTimer) clearTimeout(pushTimer);
  await flush();
  return Object.keys(pending).length === 0;
}

async function flush() {
  pushTimer = null;
  if (!coachUserId || Object.keys(pending).length === 0) return;
  const batch = pending;
  pending = {};
  const written: string[] = [];
  const ok = await writeCoachRow((base) => {
    written.length = 0;
    const merged: Record<string, Entry> = { ...(base.coachPrograms ?? {}) };
    const conflicts: Record<string, Entry[]> = { ...(base.coachProgramsConflicts ?? {}) };
    let parked = false;
    const park = (aid: string, e: Entry) => {
      conflicts[aid] = [...(conflicts[aid] ?? []), { program: e.program, updatedAt: e.updatedAt }].slice(-5);
      parked = true;
    };
    for (const [aid, e] of Object.entries(batch)) {
      const existing = merged[aid];
      const entry: Entry = { program: e.program, updatedAt: e.updatedAt };
      // A wipe to NOTHING over a real block is almost always an accident — ignore it.
      if (existing && trainingWeeks(entry.program) === 0 && trainingWeeks(existing.program) > 0) continue;
      // Built on a fallback (cloud unreadable at the time) over a real cloud block, or
      // older than what another device saved since: keep it aside, never overwrite.
      if (existing && ((!e.cloudBased && !cloudBased.has(aid) && trainingWeeks(existing.program) > 0) || existing.updatedAt > entry.updatedAt)) {
        park(aid, entry);
        continue;
      }
      merged[aid] = entry;
      written.push(aid);
    }
    return { ...base, coachPrograms: merged, ...(parked ? { coachProgramsConflicts: conflicts } : {}) };
  });
  if (ok) {
    for (const aid of written) cloudBased.add(aid);
    // The cloud now holds (or deliberately parked/ignored) every edit in the batch.
    for (const [aid, e] of Object.entries(batch)) clearPending(aid, e.updatedAt);
  } else {
    // Failed — keep them (newer edits made meanwhile win) and retry with backoff, so
    // a struggling database isn't hammered every few seconds.
    pending = { ...batch, ...pending };
    failStreak++;
    schedule(Math.min(15000 * 2 ** (failStreak - 1), 5 * 60 * 1000));
    return;
  }
  failStreak = 0;
}

const weekHasTraining = (w: Program["mesocycles"][number]["weeks"][number]) =>
  w.days.some((d) => !d.rest && (d.exercises.length > 0 || (d.cardio?.length ?? 0) > 0));
const coversWeek = (p: Program, start: string) => p.mesocycles.some((m) => m.weeks.some((w) => w.startDate === start));
const lastWeekStart = (p: Program): string =>
  p.mesocycles.flatMap((m) => m.weeks).filter(weekHasTraining).map((w) => w.startDate ?? "").sort().at(-1) ?? "";

/**
 * Safety net, run once the roster is loaded: the builder program must contain the
 * athlete's most recently PUBLISHED week. If it doesn't (a stale/older version won
 * somewhere), restore the newest saved version that does — from the migration
 * backups, parked edits or an old local copy — and failing that, add the athlete's
 * published weeks back into the program. The replaced version is parked, never
 * dropped. Returns the athletes that were repaired.
 */
export async function repairProgramsFromPublished(athleteIds: string[]): Promise<string[]> {
  if (!coachUserId || !cloudLoaded) return [];
  const legacy = readPrefixed<Program>(LEGACY_PROG_PREFIX);
  const fixes: Record<string, Program> = {};
  const short = athleteIds.flatMap((aid) => {
    if (touched.has(aid)) return [];
    const pub = viewDashboard(aid).publishedWeeks ?? {};
    const latest = Object.keys(pub)
      .filter((k) => (pub[k]?.week ?? []).some((d) => d && !d.rest && (d.exercises?.length ?? 0) > 0))
      .sort()
      .at(-1);
    if (!latest) return [];
    const held = loadProgram(aid); // exactly what the builder / viewer show
    return coversWeek(held, latest) ? [] : [{ aid, latest, held }];
  });
  if (!short.length) return []; // nearly always: then the row, with every program in it, isn't read again
  let base: CoachData;
  try { base = (await readCoachRow()) ?? {}; } catch { return []; }
  for (const { aid, latest, held } of short) {
    if (touched.has(aid)) continue;
    const cands: Entry[] = [];
    for (const b of Object.values(base.coachProgramsBackups ?? {})) {
      if (b?.local?.[aid]) cands.push(b.local[aid]);
      if (b?.cloudReplaced?.[aid]) cands.push(b.cloudReplaced[aid]);
    }
    for (const e of base.coachProgramsConflicts?.[aid] ?? []) cands.push(e);
    if (legacy[aid]) cands.push({ program: legacy[aid], updatedAt: "" });
    const best = cands
      .filter((c) => c?.program?.mesocycles && coversWeek(c.program, latest))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0];
    if (best) { fixes[aid] = { ...best.program, athleteId: aid }; continue; }

    const missing = publishedWeeksAsProgram(aid, lastWeekStart(held));
    if (missing) fixes[aid] = { ...held, mesocycles: [...held.mesocycles, ...missing.mesocycles] };
  }
  const ids = Object.keys(fixes);
  if (!ids.length) return [];
  const updatedAt = new Date().toISOString();
  const ok = await writeCoachRow((cur) => {
    const programs = { ...(cur.coachPrograms ?? {}) };
    const conflicts = { ...(cur.coachProgramsConflicts ?? {}) };
    for (const aid of ids) {
      if (programs[aid]) conflicts[aid] = [...(conflicts[aid] ?? []), programs[aid]].slice(-5);
      programs[aid] = { program: fixes[aid], updatedAt };
    }
    return { ...cur, coachPrograms: programs, coachProgramsConflicts: conflicts };
  });
  for (const aid of ids) {
    saveProgramLocalOnly(fixes[aid]);
    if (ok) { setLocalTs(aid, updatedAt); cloudBased.add(aid); }
  }
  return ids;
}
