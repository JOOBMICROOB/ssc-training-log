import { stopPrivate, archivedSince } from "../../app/coach/coachPrivate";
import { readCoachRow, writeCoachRow } from "../../app/coach/coachProgramSync";
import { createClient } from "@supabase/supabase-js";
import { coachSupabase } from "../supabase";
import { hydrateAthletes, hydrateAthletesReadonly, hydrateShared, stopSync, enableCoachSync, isLoaded, viewDashboard } from "../data/athleteData";
import { onlyRows, wipeRows } from "../data/rowCache";

/**
 * Coach-side auth + roster sync for the console.
 *
 * The coach signs into Supabase; we confirm their profile role is 'coach', then
 * connect every athlete assigned to them (RLS lets a coach read + write their
 * athletes' rows). After that the console's data services read the athletes'
 * live cloud data, and publishing a program writes straight to the athlete.
 */

// The generated Database type predates app_profiles; use an untyped view.
const q = coachSupabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (col: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, string> | null; error: unknown }> } & Promise<{ data: Record<string, string>[] | null; error: unknown }> } } };

export type StaffRole = "coach" | "nutritionist";
export type CoachSession = { userId: string; name: string; code: string; role: StaffRole };

/** The current coach session, or null if nobody's signed in as a coach. */
export async function getCoachSession(): Promise<CoachSession | null> {
  const s = await getStaffSession();
  return s && s.role === "coach" ? s : null;
}

/**
 * The current staff session — a coach OR the nutritionist. The console branches
 * on `role`: a coach gets the full console, a nutritionist a read-only board.
 */
export async function getStaffSession(): Promise<CoachSession | null> {
  const s = await openStaffSession();
  return s === "unreachable" ? null : s;
}
/**
 * The same, but it tells "not signed in" apart from "the server can't be reached": without
 * internet a coach is still signed in, so the sign-in page would be the wrong thing to show.
 */
export async function openStaffSession(): Promise<CoachSession | null | "unreachable"> {
  // This device knows who was signed in: the profile is asked while the server checks that it is still so.
  const ask = (id: string) => q.from("app_profiles").select("role,name,code").eq("user_id", id).maybeSingle();
  const known = (await coachSupabase.auth.getSession()).data.session?.user.id;
  const early = known ? Promise.resolve(ask(known)).catch((error: unknown) => ({ data: null, error })) : null;
  const { data: userRes, error: noUser } = await coachSupabase.auth.getUser();
  const user = userRes.user;
  if (!user) return noUser && (noUser.name === "AuthRetryableFetchError" || (noUser.status ?? 400) >= 500) ? "unreachable" : null;
  const { data, error } = await (early && known === user.id ? early : ask(user.id));
  if (error) return "unreachable";
  if (!data || (data.role !== "coach" && data.role !== "nutritionist")) return null;
  const role = data.role as StaffRole;
  return { userId: user.id, name: data.name ?? (role === "coach" ? "Coach" : "Nutritionist"), code: data.code ?? "", role };
}

/** Sign in with email + password; rejects accounts that aren't coaches. */
export async function signInCoach(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  const res = await signInStaff(email, password);
  return res.ok ? { ok: true } : res;
}

/** Sign in a coach OR the nutritionist; returns the role so the console can route. */
export async function signInStaff(email: string, password: string): Promise<{ ok: boolean; error?: string; role?: StaffRole }> {
  const { error } = await coachSupabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) return { ok: false, error: "Wrong email or password." };
  const session = await getStaffSession();
  if (!session) {
    await coachSupabase.auth.signOut().catch(() => {});
    return { ok: false, error: "This account isn't set up as a coach or nutritionist." };
  }
  return { ok: true, role: session.role };
}

export type CoachAthlete = { athleteId: string; userId: string; name: string; shared: boolean; owned: boolean; ownerId: string | null; nutrition: boolean; tracking: boolean };

// Broad, untyped view of coachSupabase for the tables the generated types predate.
const cs = coachSupabase as unknown as {
  from: (t: string) => {
    select: (c: string) => {
      eq: (col: string, v: string) => Promise<{ data: Record<string, string>[] | null; error: unknown }>;
      in: (col: string, v: string[]) => Promise<{ data: Record<string, string>[] | null; error: unknown }>;
    };
    upsert: (v: unknown, o?: unknown) => Promise<{ error: { message?: string } | null }>;
    delete: () => { eq: (c: string, v: string) => { eq: (c2: string, v2: string) => Promise<{ error: { message?: string } | null }> } };
  };
};

/**
 * Connect the coach's athletes to the cloud and return their roster: the athletes
 * they OWN (app_profiles.coach_user_id) plus any SHARED to them by another coach
 * (app_shared_athletes) — the shared ones flagged so the console can badge them.
 */
/**
 * Load every athlete profile, tolerating a stale PostgREST schema cache that
 * doesn't know the `nutrition` column yet (right after the 0018 migration). If
 * the column isn't in the API schema yet, fall back to the roster WITHOUT it so
 * the board never goes blank — the nutrition flag just defaults off until the
 * cache catches up.
 */
async function fetchAthleteProfiles(): Promise<Record<string, string>[]> {
  // `tracking` came with 0025: a database without it still gives the roster it always gave.
  const all = await cs.from("app_profiles").select("code,name,user_id,coach_user_id,nutrition,tracking").eq("role", "athlete");
  if (!all.error && all.data) return all.data;
  const withNutri = await cs.from("app_profiles").select("code,name,user_id,coach_user_id,nutrition").eq("role", "athlete");
  if (!withNutri.error && withNutri.data) return withNutri.data;
  const base = await cs.from("app_profiles").select("code,name,user_id,coach_user_id").eq("role", "athlete");
  return !base.error && base.data ? base.data : [];
}

export async function startCoachSync(coachUserId: string): Promise<CoachAthlete[]> {
  enableCoachSync();
  // Every athlete (coaches can read all profiles — 0016). Each is tagged with its
  // owner so the Team/Clients board can show everyone while program tabs stay
  // scoped to own + shared.
  // Which of them are shared TO me: an answer without data (table exists only after 0016) = none.
  const [profs, shares] = await Promise.all([
    fetchAthleteProfiles(),
    Promise.resolve(cs.from("app_shared_athletes").select("athlete_user_id").eq("coach_user_id", coachUserId)).catch(() => ({ data: null })),
  ]);
  const sharedIds = new Set((shares.data ?? []).map((s) => s.athlete_user_id).filter(Boolean));
  const list: CoachAthlete[] = profs.map((r) => ({
    athleteId: r.code,
    userId: r.user_id,
    name: r.name,
    ownerId: r.coach_user_id ?? null,
    owned: r.coach_user_id === coachUserId,
    shared: sharedIds.has(r.user_id),
    nutrition: !!(r as Record<string, unknown>).nutrition,
    tracking: !!(r as Record<string, unknown>).tracking,
  }));
  // Own + shared connect live (editable); everyone else is a one-shot read for the
  // board/summary only.
  const editable = list.filter((a) => a.owned || a.shared);
  const others = list.filter((a) => !a.owned && !a.shared);
  // Archived: not read and not followed, unless they did something in the app since.
  const active = editable.filter((a) => archivedSince(a.athleteId) === undefined);
  const resting = editable.filter((a) => !active.includes(a)).map((a) => ({ ...a, aside: true }));
  // Nobody waits for the other coaches' athletes: they come in while the console is already open.
  void onlyRows([coachUserId, ...list.map((a) => a.userId)]);
  void hydrateAthletesReadonly([...others, ...resting].map((a) => ({ ...a, since: archivedSince(a.athleteId) })));
  await Promise.all([
    hydrateAthletes(active),
    hydrateShared(true), // coach seeds the shared competition list if empty
  ]);
  return list;
}

/**
 * Roster of a coach who only does Nutrition: their own and shared athletes that have
 * the module, read-only (their account can't change training; the database checks it).
 */
export async function startNutritionCoachSync(coachUserId: string): Promise<CoachAthlete[]> {
  enableCoachSync();
  const [profs, shares] = await Promise.all([fetchAthleteProfiles(), cs.from("app_shared_athletes").select("athlete_user_id").eq("coach_user_id", coachUserId)]);
  const sharedIds = new Set((shares.data ?? []).map((s) => s.athlete_user_id));
  const list = profs
    .filter((r) => (r as Record<string, unknown>).tracking && (r.coach_user_id === coachUserId || sharedIds.has(r.user_id)))
    .map((r): CoachAthlete => ({ athleteId: r.code, userId: r.user_id, name: r.name, ownerId: r.coach_user_id ?? null, owned: r.coach_user_id === coachUserId, shared: sharedIds.has(r.user_id), nutrition: !!(r as Record<string, unknown>).nutrition, tracking: true }));
  void onlyRows([coachUserId, ...list.map((a) => a.userId)]);
  await hydrateAthletesReadonly(list);
  return list;
}

/**
 * Nutritionist-side roster: every athlete flagged `nutrition` (RLS returns only
 * those to a nutritionist). Connected READ-ONLY — the nutritionist follows the
 * published programs + logs but can't write anything (no write policy either).
 */
export async function startNutritionistSync(): Promise<CoachAthlete[]> {
  enableCoachSync();
  const profs = await fetchAthleteProfiles();
  const list: CoachAthlete[] = profs.map((r) => ({
    athleteId: r.code,
    userId: r.user_id,
    name: r.name,
    ownerId: r.coach_user_id ?? null,
    owned: false,
    shared: false,
    nutrition: true,
    tracking: !!(r as Record<string, unknown>).tracking,
  }));
  void onlyRows(list.map((a) => a.userId));
  await Promise.all([hydrateAthletesReadonly(list), hydrateShared(false)]); // shared: the photos of the coaches
  return list;
}

/** Give an athlete to the nutritionist or take them back: from then on only the nutritionist changes their nutrition (0029). */
export async function setAthleteNutrition(athleteUserId: string, val: boolean): Promise<{ ok: boolean; error?: string }> {
  const sb = coachSupabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string } | null }> };
  const { error } = await sb.rpc("app_set_nutrition", { athlete: athleteUserId, val });
  return error ? { ok: false, error: error.message ?? "Could not update." } : { ok: true };
}

// --- nutritionist profile photo ---------------------------------------------
// Jess's photo lives in her own app_state (she can write her own row), and is
// pushed onto her athletes' dashboards via app_stamp_nutritionist().
const stateSb = () =>
  coachSupabase as unknown as {
    from: (t: string) => {
      select: (c: string) => { eq: (col: string, v: string) => { maybeSingle: () => Promise<{ data: { data?: Record<string, unknown> } | null }> } };
      upsert: (v: unknown, o?: unknown) => Promise<{ error: { message?: string } | null }>;
    };
    rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  };

/** Jess's saved profile photo (data URL), or null. */
export async function getNutritionistPhoto(): Promise<string | null> {
  const { data: u } = await coachSupabase.auth.getUser();
  const uid = u.user?.id;
  if (!uid) return null;
  const { data } = await stateSb().from("app_state").select("data").eq("user_id", uid).maybeSingle();
  const photo = data?.data?.nutritionistPhoto;
  return typeof photo === "string" ? photo : null;
}

/**
 * Push the nutritionist's current name + photo onto every athlete they follow. It writes the whole row of each of them (and
 * so sends it to every coach who follows along), so with the list given only when something really changed.
 */
export async function stampNutritionist(photo: string | null, followed?: CoachAthlete[]): Promise<void> {
  const KEY = "ssc.nutritionist.card", now = followed && JSON.stringify([photo?.length ?? 0, photo?.slice(-60) ?? "", followed.map((a) => a.userId).sort()]);
  try {
    if (followed && localStorage.getItem(KEY) === now && followed.every((a) => !isLoaded(a.athleteId) || (viewDashboard(a.athleteId).nutritionist?.photo ?? null) === photo)) return;
    const { error } = await stateSb().rpc("app_stamp_nutritionist", { photo });
    if (now && !error) localStorage.setItem(KEY, now);
  } catch {
    /* RPC not deployed yet — card just stays "Coming soon" until 0019 is run */
  }
}

/** Save Jess's photo (to her own state) and propagate it to her athletes. */
export async function setNutritionistPhoto(photo: string): Promise<{ ok: boolean; error?: string }> {
  const { data: u } = await coachSupabase.auth.getUser();
  const uid = u.user?.id;
  if (!uid) return { ok: false, error: "not signed in" };
  const cur = await stateSb().from("app_state").select("data").eq("user_id", uid).maybeSingle();
  const merged = { ...(cur.data?.data ?? {}), nutritionistPhoto: photo };
  const { error } = await stateSb().from("app_state").upsert({ user_id: uid, data: merged }, { onConflict: "user_id" });
  if (error) return { ok: false, error: error.message ?? "Could not save photo." };
  await stampNutritionist(photo);
  return { ok: true };
}

/** Every coach (for the Team tab, the coach switcher, and the share picker). */
export async function listCoaches(): Promise<{ userId: string; name: string; code: string }[]> {
  const { data, error } = await q.from("app_profiles").select("user_id,name,code").eq("role", "coach");
  return !error && data ? data.map((r) => ({ userId: r.user_id, name: r.name ?? "Coach", code: r.code ?? "" })) : [];
}

/** The nutritionists, with the photo from their own row (coaches may read it, 0017). */
export async function listNutritionists(): Promise<{ code: string; name: string; photo?: string }[]> {
  const { data } = await cs.from("app_profiles").select("user_id,name,code").eq("role", "nutritionist");
  if (!data?.length) return [];
  const rows = (await cs.from("app_state").select("user_id,data").in("user_id", data.map((r) => r.user_id))).data as unknown as { user_id: string; data?: { nutritionistPhoto?: unknown } }[] | null;
  return data.map((r) => { const p = rows?.find((x) => x.user_id === r.user_id)?.data?.nutritionistPhoto; return { code: r.code, name: r.name, ...(typeof p === "string" ? { photo: p } : {}) }; });
}

/** Share an athlete with another coach (they get full edit access, marked shared). */
export async function shareAthlete(athleteUserId: string, coachUserId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await cs.from("app_shared_athletes").upsert(
    { athlete_user_id: athleteUserId, coach_user_id: coachUserId },
    { onConflict: "athlete_user_id,coach_user_id" },
  );
  return error ? { ok: false, error: error.message ?? "Share failed." } : { ok: true };
}

/** Remove a share (either the owning coach or the shared coach can do this). */
export async function unshareAthlete(athleteUserId: string, coachUserId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await cs.from("app_shared_athletes").delete().eq("athlete_user_id", athleteUserId).eq("coach_user_id", coachUserId);
  return error ? { ok: false, error: error.message ?? "Un-share failed." } : { ok: true };
}

type MoveRpc = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }> };
const moveError = (e: { message?: string; code?: string }) => (e.code === "PGRST202" ? "The database can't do this yet: migration 0030 has to be run first." : e.message || "There is no connection. Try again in a moment.");
export type ProgramSum = { weeks: number; /** start of the last week with training */ last: string | null; /** last change */ at: string | null };
/** Which program the old and the new coach have for this athlete (0030). */
export async function lookBeforeMove(athleteUserId: string, coachUserId: string): Promise<{ old: ProgramSum; new: ProgramSum } | string> {
  const { data, error } = await (coachSupabase as unknown as MoveRpc).rpc("app_move_look", { p_athlete: athleteUserId, p_coach: coachUserId });
  return error || !data ? moveError(error ?? {}) : (data as { old: ProgramSum; new: ProgramSum });
}
/** Give an athlete to another coach: from then on they decide about the program and get the messages. `keep` = that coach goes on with the program they have. */
export async function moveAthlete(athleteUserId: string, coachUserId: string, keep: boolean): Promise<{ ok: boolean; error?: string }> {
  const { error } = await (coachSupabase as unknown as MoveRpc).rpc("app_move_athlete_to", { p_athlete: athleteUserId, p_coach: coachUserId, p_keep: keep });
  return error ? { ok: false, error: moveError(error) } : { ok: true };
}

/** Which coaches an athlete is currently shared with (their user_ids). */
export async function sharesForAthlete(athleteUserId: string): Promise<string[]> {
  try {
    const { data } = await cs.from("app_shared_athletes").select("coach_user_id").eq("athlete_user_id", athleteUserId);
    return (data ?? []).map((r) => r.coach_user_id).filter(Boolean);
  } catch {
    return [];
  }
}

export async function signOutCoach(): Promise<void> {
  await stopPrivate(); // while still signed in
  stopSync();
  await wipeRows();
  await coachSupabase.auth.signOut().catch(() => {});
}

/** The email an athlete logs in with — derived from their ID/code. */
export function athleteLoginEmail(athleteId: string): string {
  return `${athleteId.trim().toLowerCase()}@ssc.app`;
}

/**
 * Fire a push notification to an athlete that their program was published, via
 * the 'notify-athlete' Edge Function. Best-effort — if the function isn't
 * deployed or the athlete never opted in, publishing still succeeds silently.
 */
export async function notifyAthlete(athleteCode: string, title: string, body: string): Promise<void> {
  await notifyAthleteResult(athleteCode, title, body);
}

/** Same, but says what happened: delivered, athlete has notifications off, or failed. */
export async function notifyAthleteResult(athleteCode: string, title: string, body: string): Promise<"sent" | "off" | "failed"> {
  try {
    const fns = coachSupabase as unknown as {
      functions: { invoke: (name: string, opts: { body: unknown }) => Promise<{ data: { ok?: boolean; sent?: boolean } | null; error: unknown }> };
    };
    const { data, error } = await fns.functions.invoke("notify-athlete", { body: { code: athleteCode.trim().toUpperCase(), title, body, url: "/" } });
    if (error || !data) return "failed";
    if (data.sent) return "sent";
    return data.ok ? "off" : "failed";
  } catch {
    return "failed"; // notifications are a bonus, never block a publish
  }
}
/**
 * One-off broadcasts: each is pushed ONCE per coach account to every athlete this
 * coach OWNS (notify-athlete only allows the owner, so shared athletes get it from
 * their own coach). The "sent" flags live in the coach's own app_state row, so a
 * second device doesn't send again. Only athletes with notifications on receive it;
 * everyone still sees the matching in-app popup (wireDashboard NOTICES).
 */
const BROADCASTS: { id: string; until: string; title: string; body: string }[] = [
  {
    id: "profileReset-2026-10",
    until: "2026-11-30",
    title: "Even je gegevens nakijken",
    body: "Door een klein probleem zijn sommige persoonlijke gegevens veranderd. Open de app en dubbeltik om ze recht te zetten.",
  },
  {
    id: "updates-2026-10-30",
    until: "2026-12-15",
    title: "Nieuw in de app 💪",
    body: "Hou je vinger op een oefening om je rep-maxes (1RM–12RM) te zien. Open de app voor alle updates.",
  },
  {
    id: "v2-2026-12-28",
    until: "2027-01-31",
    title: "De app is vernieuwd",
    body: "Alles staat nog op dezelfde plaats, maar rustiger en duidelijker. Je programma, logs en PR's zijn gewoon behouden.",
  },
];
let broadcastsRunning = false;
export type BroadcastResult = { title: string; sent: number; off: number; failed: number };
export async function sendBroadcastsOnce(ownedCodes: string[]): Promise<BroadcastResult[]> {
  const today = new Date().toISOString().slice(0, 10);
  if (broadcastsRunning || !ownedCodes.length || !BROADCASTS.some((b) => today <= b.until)) return []; // nothing to send: the row with every program isn't read for it
  broadcastsRunning = true; // roster re-syncs (focus etc.) must not race a second send
  const dueOf = (sent: string[] | undefined) => BROADCASTS.filter((b) => today <= b.until && !(sent ?? []).includes(b.id));
  try {
    const row = await readCoachRow();
    if (!row || !dueOf(row.noticesSent).length) return [];
    // Claim the flags BEFORE sending so a second open can't double-send. The row also holds
    // the coach's programs, so this waits its turn behind any program being saved.
    let due: typeof BROADCASTS = [];
    const claimed = await writeCoachRow((cur) => {
      due = dueOf(cur.noticesSent);
      return { ...cur, noticesSent: [...(cur.noticesSent ?? []), ...due.map((b) => b.id)] };
    });
    if (!claimed) return [];
    const results: BroadcastResult[] = [];
    for (const b of due) {
      const r: BroadcastResult = { title: b.title, sent: 0, off: 0, failed: 0 };
      for (const code of ownedCodes) r[await notifyAthleteResult(code, b.title, b.body)]++;
      results.push(r);
    }
    return results;
  } catch {
    return []; // best-effort
  }
}

export const notifyAthletePublished = (athleteCode: string, blockName: string) =>
  notifyAthlete(athleteCode, "Fresh program just landed 🔥", `${blockName} is ready. Go see what's coming.`);

/**
 * Reset an athlete's password. Changing another user's Supabase password needs
 * the service_role admin key, which must NEVER live in the browser — so this
 * calls a server-side Edge Function ('reset-athlete-password') that holds the
 * key and verifies the caller is the coach who owns this athlete. If the
 * function isn't deployed yet, it fails with a clear message (see
 * supabase/functions/reset-athlete-password/README.md to deploy it).
 */
export async function resetAthletePassword(athleteCode: string, newPassword: string): Promise<{ ok: boolean; error?: string }> {
  if (newPassword.length < 6) return { ok: false, error: "Password must be at least 6 characters." };
  try {
    const fns = coachSupabase as unknown as {
      functions: { invoke: (name: string, opts: { body: unknown }) => Promise<{ data: unknown; error: { message?: string } | null }> };
    };
    const { data, error } = await fns.functions.invoke("reset-athlete-password", {
      body: { code: athleteCode.trim().toUpperCase(), password: newPassword },
    });
    if (error) {
      const msg = /not found|failed to fetch|404/i.test(error.message ?? "")
        ? "The reset function isn't deployed yet — see supabase/functions/reset-athlete-password/README.md."
        : error.message ?? "Reset failed.";
      return { ok: false, error: msg };
    }
    const res = data as { ok?: boolean; error?: string } | null;
    if (res && res.ok === false) return { ok: false, error: res.error ?? "Reset was refused." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Couldn't reach the reset function — is it deployed?" };
  }
}

/**
 * Provision a new athlete: create their Supabase login (id → email, password),
 * which the 0015 trigger turns into a profile owned by this coach, then seed
 * their dashboard data. Uses a throwaway client so the coach stays signed in.
 * Requires "Confirm email" disabled in the project.
 */
export async function createAthlete(p: {
  id: string;
  password: string;
  name: string;
  coachUserId: string;
  state: Record<string, unknown>;
}): Promise<{ ok: boolean; error?: string }> {
  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  const email = `${p.id.trim().toLowerCase()}@ssc.app`;

  const tmp = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, storageKey: "ssc-signup-tmp" } });
  const { data, error } = await tmp.auth.signUp({
    email,
    password: p.password,
    options: { data: { role: "athlete", code: p.id.trim().toUpperCase(), name: p.name, coach_user_id: p.coachUserId } },
  });
  if (error) return { ok: false, error: error.message };
  const uid = data.user?.id;
  if (!uid) return { ok: false, error: "No account was created — check that 'Confirm email' is disabled in Supabase." };

  // Seed their dashboard data as the coach (RLS lets a coach write their athletes').
  const anySb = coachSupabase as unknown as { from: (t: string) => { upsert: (v: unknown, o?: unknown) => Promise<{ error: unknown }> } };
  const { error: seedErr } = await anySb.from("app_state").upsert({ user_id: uid, data: p.state }, { onConflict: "user_id" });
  if (seedErr) return { ok: false, error: "Account made, but seeding their data failed — try re-saving their profile." };
  return { ok: true };
}
