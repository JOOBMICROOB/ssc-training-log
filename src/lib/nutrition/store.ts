import type { Kv } from "./kv";
import { addDays, localIso } from "./calc";
import type { CheckinField, DayRow, Entry, Food, MealPlan, Note, Plan, Recipe, Session, Settings, SettingsData, WhyKey } from "./types";

/**
 * The athlete's own nutrition data: on the phone first, in the cloud right after.
 *
 *  - Every change is a whole row with its own id and the moment it was made (client_at).
 *    It lands on screen and in the outbox at once, and is sent a moment later; without
 *    internet it simply waits. Sending a row twice changes nothing.
 *  - Two devices: the newest version of a ROW wins (the database checks client_at), so
 *    a lunch typed on the phone never undoes a breakfast typed on the laptop.
 *  - A day (water, check-in) and the settings are one row with several parts. There only
 *    the parts that changed are kept as a patch, and laid on top of the newest version
 *    just before sending: water tapped on one device never wipes a check-in on another.
 *  - Removing = a row marked `deleted`, so it can't come back from another device.
 *  - After the first load only rows that changed since the last time are read.
 */
type Tables = { nutri_entries: Entry; nutri_days: DayRow; nutri_recipes: Recipe; nutri_foods: Food; nutri_settings: Settings; nutri_plans: Plan; nutri_notes: Note; nutri_sessions: Session; nutri_meal_plans: MealPlan };
export type Table = keyof Tables;
type AnyRow = { client_at: number; updated_at?: string } & Record<string, unknown>;

const OWN: Table[] = ["nutri_entries", "nutri_days", "nutri_recipes", "nutri_foods", "nutri_settings", "nutri_plans", "nutri_notes", "nutri_sessions", "nutri_meal_plans"];
const CONFLICT: Partial<Record<Table, string>> = { nutri_days: "user_id,date", nutri_settings: "user_id" };
const isObj = (v: unknown): v is Patch => !!v && typeof v === "object" && !Array.isArray(v);
/** Lay a patch on a row: one level of objects is merged, null inside an object removes that part. */
function applyPatch<R extends object>(row: R, patch: Patch): R {
  const out = { ...row } as Patch;
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) ? Object.fromEntries(Object.entries({ ...(isObj(out[k]) ? out[k] : {}), ...v }).filter(([, x]) => x != null)) : v;
  return out as R;
}
const joinPatch = (a: Patch, b: Patch): Patch => { const out = { ...a }; for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(out[k]) ? { ...(out[k] as Patch), ...v } : v; return out; };
const keyOf = (t: Table, r: Record<string, unknown>) => String(t === "nutri_days" ? r.date : t === "nutri_settings" ? r.user_id : r.id);
export const KEEP_DAYS = 100; // what is kept on the phone; older days are fetched when opened
const PAGE = 1000;
const OVERLAP_MS = 10_000; // rows saved while we were reading
const MAX_TRIES = 6;

type Result<T> = { data: T | null; error: { message: string; code?: string } | null; status?: number };
type Query = PromiseLike<Result<AnyRow[]>> & Record<"eq" | "gte" | "lte" | "order", (k: string, v: unknown) => Query> & { range: (a: number, b: number) => Query };
export type Sb = {
  from: (t: string) => { select: (c: string) => Query; upsert: (v: unknown, o?: unknown) => PromiseLike<Result<null>>; update: (v: unknown) => { eq: (k: string, v: unknown) => PromiseLike<Result<null>> }; delete: () => { eq: (k: string, v: unknown) => { in: (k: string, v: string[]) => PromiseLike<Result<null>> } } };
  rpc: (f: string, a?: unknown) => PromiseLike<Result<unknown>>;
};
type Patch = Record<string, unknown>;
type Pending = { table: Table; key: string; row: AnyRow; tries: number; patch?: Patch };
type Saved = { rows: Record<string, AnyRow[]>; cursor: Partial<Record<Table, string>>; from: string };

/** Every row of a query, a page at a time (the API returns at most 1000). */
export async function fetchAll<T>(make: () => Query, order = "updated_at", second = "client_at"): Promise<T[]> {
  const out: T[] = [];
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await make().order(order, { ascending: true }).order(second, { ascending: true }).range(at, at + PAGE - 1);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    out.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < PAGE) return out;
  }
}

export type SyncState = "ready" | "syncing" | "offline";
export class NutriStore {
  private tables = new Map<Table, Map<string, AnyRow>>(OWN.map((t) => [t, new Map()]));
  private outbox = new Map<string, Pending>();
  private cursor: Partial<Record<Table, string>> = {};
  private from = addDays(localIso(), -KEEP_DAYS);
  private subs = new Set<() => void>();
  private version = 0;
  private timers: { push?: ReturnType<typeof setTimeout>; save?: ReturnType<typeof setTimeout> } = {};
  private pushing: Promise<void> | null = null;
  private pulling: Promise<void> | null = null;
  private closed = false;
  private last = 0;
  loaded = false; // the phone's own copy is in
  synced = false; // the cloud was read at least once
  state: SyncState = "ready";

  constructor(private sb: Sb, readonly userId: string, private kv: Kv) {}

  // --- open / close ----------------------------------------------------------
  async open(): Promise<void> {
    try {
      const [saved, box] = await Promise.all([this.kv.get<Saved>(`${this.userId}:rows`), this.kv.get<Pending[]>(`${this.userId}:outbox`)]);
      if (saved) {
        for (const t of OWN) for (const r of saved.rows[t] ?? []) this.map(t).set(keyOf(t, r), r);
        this.cursor = saved.cursor; this.from = saved.from;
      }
      for (const p of box ?? []) { this.outbox.set(`${p.table}:${p.key}`, p); this.map(p.table).set(p.key, p.row); }
    } catch { /* private mode: work from the cloud */ }
    this.loaded = true; this.synced = Object.keys(this.cursor).length > 0;
    this.emit();
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.wake); document?.addEventListener?.("visibilitychange", this.wake);
    }
  }
  close() {
    this.closed = true; clearTimeout(this.timers.push);
    if (this.timers.save) { clearTimeout(this.timers.save); void this.persist(); }
    if (typeof window !== "undefined") { window.removeEventListener("online", this.wake); document?.removeEventListener?.("visibilitychange", this.wake); }
  }
  /** Signed out: food data doesn't stay behind on the phone, unless something still has to be sent. */
  async forget() { this.close(); if (!this.outbox.size) { clearTimeout(this.timers.save); this.timers.save = undefined; await this.kv.del(`${this.userId}:rows`); await this.kv.del(`${this.userId}:outbox`); } }
  private wake = () => { if (typeof document !== "undefined" && document.visibilityState === "hidden") { if (this.timers.save) void this.persist(); return; } if (Date.now() - this.last > 60_000 || this.outbox.size) void this.sync(); };

  // --- reading ---------------------------------------------------------------
  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  snapshot = () => this.version;
  private emit() { this.version++; this.subs.forEach((f) => f()); }
  private map(t: Table) { return this.tables.get(t)!; }
  all<T extends Table>(t: T): Tables[T][] { return [...this.map(t).values()] as unknown as Tables[T][]; }
  get<T extends Table>(t: T, key: string): Tables[T] | undefined { return this.map(t).get(key) as unknown as Tables[T] | undefined; }
  get waiting() { return this.outbox.size; }
  /** The first day this phone knows everything of. */
  get knownFrom() { return this.from; }

  // --- writing ---------------------------------------------------------------
  put<T extends Table>(t: T, row: Parameters<typeof this.putAll<T>>[1][number]) { this.putAll(t, [row]); }
  putAll<T extends Table>(t: T, rows: (Tables[T] extends infer R ? (R extends unknown ? Omit<R, "client_at" | "updated_at"> : never) : never)[]) {
    for (const r of rows) {
      const key = keyOf(t, r as Record<string, unknown>);
      // Always newer than what we have, also when this phone's clock runs behind.
      const row = { ...r, client_at: Math.max(Date.now(), (this.map(t).get(key)?.client_at ?? 0) + 1) } as unknown as AnyRow;
      this.map(t).set(key, row);
      this.outbox.set(`${t}:${key}`, { table: t, key, row, tries: 0 });
    }
    this.saveBox(); this.saveSoon(); this.emit();
    clearTimeout(this.timers.push);
    this.timers.push = setTimeout(() => void this.push(), 900); // a few taps in a row = one request
  }
  private patch(t: "nutri_days" | "nutri_settings", blank: Record<string, unknown>, patch: Patch) {
    const key = keyOf(t, blank), waiting = this.outbox.get(`${t}:${key}`)?.patch;
    this.put(t, applyPatch(this.map(t).get(key) ?? blank, patch) as never);
    this.outbox.get(`${t}:${key}`)!.patch = joinPatch(waiting ?? {}, patch);
    this.saveBox();
  }
  setSettings(patch: Partial<SettingsData>) { this.patch("nutri_settings", { user_id: this.userId, data: {} }, { data: patch }); }
  /** Water, day type or check-in answers of one day; `null` clears an answer. */
  setDay(date: string, patch: { water_ml?: number; day_type?: DayRow["day_type"]; checkin?: Partial<Record<CheckinField, number | null>> & { supp_note?: string | null } & Partial<Record<WhyKey, string | null>> }) {
    this.patch("nutri_days", { user_id: this.userId, date, water_ml: 0, day_type: null, checkin: {} }, patch);
  }
  /** Another page was opened: look whether the coach changed something, at most every twenty seconds. */
  fresh() { if (!this.closed && Date.now() - this.last > 20_000) void this.sync(); }
  private saveBox() { void this.kv.set(`${this.userId}:outbox`, [...this.outbox.values()]).catch(() => {}); }

  // --- the cloud -------------------------------------------------------------
  async sync(): Promise<void> { await this.push(); await this.pull(); }

  push(): Promise<void> { return (this.pushing ??= this.doPush().finally(() => { this.pushing = null; })); }
  private async doPush() {
    clearTimeout(this.timers.push);
    if (!this.outbox.size || this.closed) return;
    this.set("syncing");
    let offline = !(await this.freshen()), refused = false;
    for (const t of offline ? [] : OWN) {
      const list = [...this.outbox.values()].filter((p) => p.table === t);
      for (let i = 0; i < list.length && !offline; i += 200) {
        const res = await this.send(t, list.slice(i, i + 200));
        if (res === "ok") continue;
        if (res === "offline") { offline = true; break; }
        // One bad row must not hold up the rest: send them one by one.
        for (const p of list.slice(i, i + 200)) { const one = await this.send(t, [p]); if (one === "offline") { offline = true; break; } if (one === "refused") { p.tries++; refused = true; } }
      }
    }
    for (const [k, p] of this.outbox) if (p.tries >= MAX_TRIES) { console.warn("[nutrition] the database refused this row", p.table, p.key); this.outbox.delete(k); }
    await this.kv.set(`${this.userId}:outbox`, [...this.outbox.values()]).catch(() => {});
    this.set(offline ? "offline" : "ready");
    if (this.outbox.size && !this.closed) this.timers.push = setTimeout(() => void this.push(), offline ? 20_000 : refused ? 60_000 : 500);
  }
  /** Read the newest version of the days and settings we are about to send a patch for. */
  private async freshen(): Promise<boolean> {
    try {
      for (const t of ["nutri_days", "nutri_settings"] as const) {
        const keys = [...this.outbox.values()].filter((p) => p.table === t && p.patch).map((p) => p.key).sort();
        if (!keys.length) continue;
        let q = this.sb.from(t).select("*").eq("user_id", this.userId);
        if (t === "nutri_days") q = q.gte("date", keys[0]).lte("date", keys[keys.length - 1]);
        const { data, error } = await q;
        if (error) return false;
        this.take(t, data ?? []);
      }
      return true;
    } catch { return false; }
  }
  private async send(t: Table, list: Pending[]): Promise<"ok" | "offline" | "refused"> {
    let res: Result<null>;
    const rows = list.map(({ row: { updated_at: _u, search: _s, created_at: _c, ...row } }) => row);
    try { res = await this.sb.from(t).upsert(rows, { onConflict: CONFLICT[t] ?? "id" }); } catch { return "offline"; }
    if (res.error) return !res.status || res.status >= 500 || res.status === 401 || res.status === 408 || res.status === 429 ? "offline" : "refused";
    // Only what was sent: a newer change made meanwhile stays in the outbox.
    for (const p of list) if (this.outbox.get(`${t}:${p.key}`)?.row.client_at === p.row.client_at) this.outbox.delete(`${t}:${p.key}`);
    return "ok";
  }

  pull(): Promise<void> { return (this.pulling ??= this.doPull().finally(() => { this.pulling = null; })); }
  private async doPull() {
    if (this.closed) return;
    this.set("syncing");
    try {
      const got = await Promise.all(OWN.map(async (t) => {
        const since = this.cursor[t];
        const rows = await fetchAll<AnyRow>(() => {
          let q = this.sb.from(t).select("*").eq(t === "nutri_foods" ? "owner" : "user_id", this.userId);
          if (since) q = q.gte("updated_at", new Date(Date.parse(since) - OVERLAP_MS).toISOString());
          else if (t === "nutri_entries" || t === "nutri_days") q = q.gte("date", this.from);
          return q;
        });
        return [t, rows] as const;
      }));
      if (this.closed) return;
      for (const [t, rows] of got) {
        this.take(t, rows);
        // Also without rows: next time only what is new.
        const newest = rows.reduce((m, r) => (r.updated_at! > m ? r.updated_at! : m), this.cursor[t] ?? "");
        if (newest) this.cursor[t] = newest;
      }
      this.last = Date.now(); this.synced = true;
      this.set("ready"); this.saveSoon(); this.emit();
    } catch { this.set("offline"); }
  }
  private take(t: Table, rows: AnyRow[]) {
    const m = this.map(t);
    for (const r of rows) {
      const k = keyOf(t, r), have = m.get(k);
      const mine = this.outbox.get(`${t}:${k}`);
      if (mine?.patch) {
        // Their version, with our own changes on top.
        const row = { ...applyPatch(r, mine.patch), client_at: Math.max(mine.row.client_at, r.client_at + 1) };
        mine.row = row; m.set(k, row);
        continue;
      }
      if (have && have.client_at > r.client_at) continue; // ours is newer and on its way
      m.set(k, r);
    }
  }
  /** Fetch older days (for looking back); does nothing when they are already here. */
  async ensureFrom(date: string): Promise<boolean> {
    if (date >= this.from) return true;
    try {
      const to = addDays(this.from, -1);
      for (const t of ["nutri_entries", "nutri_days"] as const)
        this.take(t, await fetchAll<AnyRow>(() => this.sb.from(t).select("*").eq("user_id", this.userId).gte("date", date).lte("date", to)));
      this.from = date; this.saveSoon(); this.emit();
      return true;
    } catch { return false; }
  }
  /** Marking a coach's message as read is the one thing changed on someone else's row. */
  async markSeen(ids: string[]) {
    const seen_at = new Date().toISOString();
    for (const id of ids) {
      const n = this.get("nutri_notes", id);
      if (!n || n.seen_at) continue;
      const client_at = Math.max(Date.now(), n.client_at + 1);
      this.map("nutri_notes").set(id, { ...n, seen_at, client_at } as unknown as AnyRow);
      try { await this.sb.from("nutri_notes").update({ seen_at, client_at }).eq("id", id); } catch { /* next time */ }
    }
    this.saveSoon(); this.emit();
  }
  /** Everything, gone for good: cloud and phone. */
  async deleteEverything(): Promise<boolean> {
    this.outbox.clear();
    const { error } = await this.sb.rpc("nutri_delete_my_data");
    if (error) return false;
    for (const t of OWN) this.map(t).clear();
    this.cursor = {};
    await this.kv.del(`${this.userId}:outbox`).catch(() => {}); await this.persist(); this.emit();
    return true;
  }

  private set(s: SyncState) { if (this.state !== s) { this.state = s; this.emit(); } }
  private saveSoon() { clearTimeout(this.timers.save); this.timers.save = setTimeout(() => void this.persist(), 500); }
  private async persist() {
    clearTimeout(this.timers.save); this.timers.save = undefined;
    const old = addDays(localIso(), -KEEP_DAYS), rows: Saved["rows"] = {};
    for (const t of OWN) rows[t] = this.all(t).filter((r) => (t === "nutri_entries" || t === "nutri_days" ? (r as unknown as { date: string }).date >= old : true)) as unknown as AnyRow[];
    try { await this.kv.set(`${this.userId}:rows`, { rows, cursor: this.cursor, from: this.from > old ? this.from : old } satisfies Saved); } catch { /* full or private: the cloud has it */ }
  }
}
