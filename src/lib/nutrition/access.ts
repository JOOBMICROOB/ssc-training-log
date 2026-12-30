import { coachSupabase, supabase } from "../supabase";

/**
 * Who may use which module. Kept on app_profiles (0021), enforced by the database; the
 * app only uses it to decide what to show. As long as 0021–0025 haven't been run,
 * everybody simply has Training, exactly like before. An athlete's module is `tracking`;
 * `nutrition` on the same row is something else: the nutritionist follows that athlete.
 */
export type Modules = { userId: string; training: boolean; nutrition: boolean; /** the nutrition coach follows this athlete, so that coach sets the goal */ followed?: boolean };
export type StaffRights = { training: boolean; nutrition: boolean; admin: boolean };
type Any = {
  from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { code?: string; message?: string } | null }> } } & Promise<{ data: Record<string, unknown>[] | null; error: unknown }> };
  rpc: (f: string, a: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
};
const KEY = (id: string) => `ssc.modules.${id}`;

/** What this phone knew last time, so the right module opens at once, also offline. */
export function cachedModules(athleteId: string): Modules | null {
  try { return JSON.parse(localStorage.getItem(KEY(athleteId)) ?? "null") as Modules | null; } catch { return null; }
}
export async function loadModules(athleteId: string): Promise<Modules | null> {
  const { data: s } = await supabase.auth.getSession();
  const userId = s.session?.user.id;
  if (!userId) return cachedModules(athleteId);
  const { data, error } = await (supabase as unknown as Any).from("app_profiles").select("training,tracking,nutrition").eq("user_id", userId).maybeSingle();
  if (error || !data) {
    // Offline: keep what we knew. A database without the columns: Training only.
    const old = error && /42703|PGRST204/.test(error.code ?? "");
    return old ? { userId, training: true, nutrition: false } : cachedModules(athleteId);
  }
  const m = { userId, training: data.training !== false || !data.tracking, nutrition: !!data.tracking, followed: !!data.nutrition };
  try { localStorage.setItem(KEY(athleteId), JSON.stringify(m)); } catch { /* storage full: ask again next time */ }
  return m;
}

const staff = coachSupabase as unknown as Any;
/** My own rights as a coach. Null = the database has no Nutrition yet. */
export async function loadStaffRights(userId: string): Promise<StaffRights | null> {
  const { data, error } = await staff.from("app_profiles").select("training,nutrition_coach,admin").eq("user_id", userId).maybeSingle();
  return error || !data ? null : { training: data.training !== false, nutrition: !!data.nutrition_coach, admin: !!data.admin };
}
export type Account = { user_id: string; role: "athlete" | "coach" | "nutritionist"; code: string; name: string; coach_user_id: string | null; training: boolean; tracking: boolean; /** coached by the nutritionist */ nutrition: boolean; nutrition_coach: boolean; admin: boolean };
export async function listAccounts(): Promise<Account[]> {
  const { data } = await staff.from("app_profiles").select("user_id,role,code,name,coach_user_id,training,tracking,nutrition,nutrition_coach,admin");
  return ((data ?? []) as unknown as Account[]).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
}
export async function setAccess(target: string, what: "training" | "tracking" | "nutrition_coach", val: boolean): Promise<string | null> {
  const { error } = await staff.rpc("app_set_access", { target, what, val });
  return error ? error.message ?? "That didn't work." : null;
}
