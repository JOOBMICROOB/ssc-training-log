import type { Kv } from "./kv";
import { addDays, localIso, uid } from "./calc";
import { isLive, publishSteps, type Drafts, type Step } from "./drafts";
import { sortPlans } from "./mealPlans";
import type { CatalogPut } from "./catalog";
import type { Report } from "./reports";
import { SharedFoods, SharedRecipes } from "./sharedFoods";
import { fetchAll, type Sb } from "./store";
import type { DayRow, DayTotals, Entry, Food, Guide, LibraryRecipe, MealPlan, Note, Plan, Session, Settings, SettingsData } from "./types";

/**
 * The coach's side of Nutrition. Reads little and keeps it in memory (never on the
 * coach's disk: it is other people's data):
 *  - the overview asks for one row per athlete per day, never for diary lines;
 *  - opening an athlete fetches that athlete's longer history once;
 *  - diary lines come per week, only for the days that are opened.
 * The database decides who is in here: a coach simply gets no rows for the others.
 */
export type Person = {
  plans: Plan[]; totals: Map<string, DayTotals>; days: Map<string, DayRow>; notes: Note[];
  settings: SettingsData; entries: Map<string, Entry[]>;
  checkinOn: boolean | null; guide: Guide; sessions: Session[]; mealPlans: MealPlan[]; // read when the athlete is opened; null = not yet
  drafts: Drafts; // what isn't published yet (drafts.ts); only filled for who may change this athlete
  from: string; // how far back totals and days are complete
};
const blank = (from: string): Person => ({ plans: [], totals: new Map(), days: new Map(), notes: [], settings: {}, entries: new Map(), checkinOn: null, guide: {}, sessions: [], mealPlans: [], drafts: {}, from });
export const OVERVIEW_DAYS = 35;
export const PERSON_DAYS = 182;
const FRESH_MS = 3 * 60_000, CHUNK = 7; // a week at a time, so the 1000-row limit is never near

const num = (r: DayTotals): DayTotals => ({ ...r, items: +r.items, kcal: +r.kcal, protein: +r.protein, carbs: +r.carbs, fat: +r.fat, fiber: +r.fiber });
const friendly = (m: string) => (/nutri_foods.*barcode|duplicate key/i.test(m) ? "Another active product already has this barcode." : /already ran/.test(m) ? "This plan already ran. Start a new one instead." : /starts today or later/.test(m) ? "A plan starts today or later." : /row-level security|not allowed to change/i.test(m) ? "Your account may not change this." : /fetch|network/i.test(m) ? "No connection. Nothing was saved." : m);

export class CoachNutri {
  private people = new Map<string, Person>();
  private opened = new Map<string, number>(); // user → when their long history was read
  private weeks = new Map<string, number>(); // user|date-from → when those diary lines were read
  private at = 0;
  private busy: Promise<boolean> | null = null;
  private subs = new Set<() => void>();
  private version = 0;
  readonly foods: SharedFoods;
  readonly library: SharedRecipes;
  loaded = false; failed = false;
  /** Products of which an athlete says the values are wrong (0035), the oldest first. */
  reports: Report[] = [];
  constructor(private sb: Sb, kv: Kv, readonly me: { userId: string; name: string; nutritionist?: boolean }) { this.foods = new SharedFoods(sb, kv); this.library = new SharedRecipes(sb, kv); }

  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  snapshot = () => this.version;
  private emit() { this.version++; this.subs.forEach((f) => f()); }
  person(userId: string): Person { return this.people.get(userId) ?? blank(localIso()); }
  private touch(userId: string, from: string): Person { let p = this.people.get(userId); if (!p) this.people.set(userId, (p = blank(from))); return p; }

  private take(p: Person, s: Settings | undefined) { p.settings = s?.data ?? {}; p.checkinOn = !!s?.checkin_on; p.guide = s?.coach ?? {}; }

  private async totals(from: string, to: string, user?: string): Promise<DayTotals[]> {
    const step = user ? 400 : CHUNK, jobs: Promise<DayTotals[]>[] = [];
    for (let a = from; a <= to; a = addDays(a, step)) {
      const b = [addDays(a, step - 1), to].sort()[0];
      jobs.push(Promise.resolve(this.sb.rpc("nutri_day_totals", { p_from: a, p_to: b, ...(user ? { p_user: user } : {}) })).then(({ data, error }) => { if (error) throw new Error(error.message); return (data as DayTotals[]).map(num); }));
    }
    return (await Promise.all(jobs)).flat();
  }

  private wrote = 0; // a read that started before a draft was saved must not put the old one back
  private async readDrafts(userId?: string) {
    const at = this.wrote;
    // Without 0032 in the database there are none; saving says so.
    const rows = await fetchAll<{ user_id: string; item: string; data: unknown }>(() => { const q = this.sb.from("nutri_drafts").select("*"); return userId ? q.eq("user_id", userId) : q; }, "user_id", "item").catch(() => null);
    return () => {
      if (!rows || at !== this.wrote) return;
      for (const [id, p] of this.people) if (!userId || id === userId) p.drafts = {};
      for (const r of rows) { const p = this.touch(r.user_id, localIso()); p.drafts = { ...p.drafts, [r.item]: r.data }; }
    };
  }

  /** Everything the overview needs. At most every few minutes, unless asked for. */
  load(force = false): Promise<boolean> {
    if (!force && this.loaded && Date.now() - this.at < FRESH_MS) return Promise.resolve(true);
    return (this.busy ??= (async () => {
      void this.readReports();
      const today = localIso(), from = addDays(today, -OVERVIEW_DAYS);
      try {
        const [totals, days, plans, notes, settings, drafts] = await Promise.all([
          this.totals(from, addDays(today, 1)),
          fetchAll<DayRow>(() => this.sb.from("nutri_days").select("*").gte("date", from), "date", "user_id"),
          fetchAll<Plan>(() => this.sb.from("nutri_plans").select("*")),
          fetchAll<Note>(() => this.sb.from("nutri_notes").select("*").gte("created_at", new Date(Date.now() - 90 * 864e5).toISOString())),
          fetchAll<Settings>(() => this.sb.from("nutri_settings").select("*")), // who has a weekly check-in, and who sent it
          this.readDrafts(),
        ]);
        const seen = new Set([...totals, ...days, ...plans, ...notes, ...settings].map((r) => r.user_id));
        for (const id of this.people.keys()) seen.add(id);
        for (const id of seen) {
          const p = this.touch(id, from);
          // Within the window the cloud is the truth, also for days that were emptied.
          for (const m of [p.totals, p.days]) for (const d of [...m.keys()]) if (d >= from) m.delete(d);
          p.plans = plans.filter((x) => x.user_id === id && !x.deleted);
          const recent = notes.filter((x) => x.user_id === id), ids = new Set(recent.map((x) => x.id));
          p.notes = [...p.notes.filter((x) => !ids.has(x.id)), ...recent].filter((x) => !x.deleted);
        }
        for (const s of settings) this.take(this.touch(s.user_id, from), s);
        drafts();
        for (const t of totals) this.touch(t.user_id, from).totals.set(t.date, t);
        for (const d of days) this.touch(d.user_id, from).days.set(d.date, d);
        this.weeks.clear();
        this.at = Date.now(); this.loaded = true; this.failed = false;
      } catch { this.failed = true; } finally { this.busy = null; }
      this.emit();
      return !this.failed;
    })());
  }

  /** Without 0035 in the database there are none. */
  async readReports() {
    try { const { data, error } = await this.sb.rpc("nutri_reports_open", {}); if (error) return; this.reports = (data as Report[]) ?? []; this.emit(); } catch { /* the next time */ }
  }
  /** Settled: the product was changed, or its values are right. Every report of that product at once. */
  async reportDone(foodId: string, how: "changed" | "right"): Promise<string | null> {
    try { const { error } = await this.sb.rpc("nutri_report_done", { food: foodId, how }); if (error) return friendly(error.message); } catch (e) { return friendly((e as Error).message ?? ""); }
    this.reports = this.reports.filter((r) => r.food_id !== foodId); this.emit();
    return null;
  }

  /** One athlete's longer history: totals, days, all messages and settings. */
  async open(userId: string, force = false): Promise<boolean> {
    if (!force && Date.now() - (this.opened.get(userId) ?? 0) < FRESH_MS) return true;
    this.opened.set(userId, Date.now());
    const today = localIso(), from = addDays(today, -PERSON_DAYS);
    try {
      const [totals, days, notes, settings, sessions, mealPlans, drafts] = await Promise.all([
        this.totals(from, addDays(today, 1), userId),
        fetchAll<DayRow>(() => this.sb.from("nutri_days").select("*").eq("user_id", userId).gte("date", from), "date", "user_id"),
        fetchAll<Note>(() => this.sb.from("nutri_notes").select("*").eq("user_id", userId)),
        this.sb.from("nutri_settings").select("*").eq("user_id", userId),
        fetchAll<Session>(() => this.sb.from("nutri_sessions").select("*").eq("user_id", userId).gte("date", from)),
        fetchAll<MealPlan>(() => this.sb.from("nutri_meal_plans").select("*").eq("user_id", userId)),
        this.readDrafts(userId),
      ]);
      if (settings.error) throw new Error(settings.error.message);
      const p = this.touch(userId, from);
      p.totals = new Map(totals.map((t) => [t.date, t])); p.days = new Map(days.map((d) => [d.date, d]));
      p.notes = notes.filter((x) => !x.deleted); p.from = from;
      this.take(p, settings.data?.[0] as unknown as Settings | undefined);
      p.sessions = sessions.filter((x) => !x.deleted); p.mealPlans = sortPlans(mealPlans.filter((x) => !x.deleted)); drafts();
      this.emit();
      return true;
    } catch { this.opened.delete(userId); this.emit(); return false; }
  }
  /** The diary lines of a few days. */
  async lines(userId: string, from: string, to: string): Promise<boolean> {
    const k = `${userId}|${from}`;
    if (Date.now() - (this.weeks.get(k) ?? 0) < FRESH_MS) return true;
    this.weeks.set(k, Date.now());
    try {
      const rows = await fetchAll<Entry>(() => this.sb.from("nutri_entries").select("*").eq("user_id", userId).gte("date", from).lte("date", to), "date", "sort");
      const p = this.touch(userId, from);
      for (let d = from; d <= to; d = addDays(d, 1)) p.entries.set(d, rows.filter((r) => r.date === d && !r.deleted));
      this.emit();
      return true;
    } catch { this.weeks.delete(k); return false; }
  }

  /** Save one row; the answer is null when it worked, otherwise what to tell the coach. */
  private async save(table: string, row: Record<string, unknown>): Promise<string | null> {
    try { const { error } = await this.sb.from(table).upsert(row, { onConflict: "id" }); return error ? friendly(error.message) : null; } catch (e) { return friendly((e as Error).message ?? ""); }
  }
  /* ------------------------------------------------------------- draft, publish --- */
  private async draft(userId: string, item: string, data: unknown): Promise<string | null> {
    const p = this.touch(userId, localIso());
    if (isLive(p, item, data)) return this.undraft(userId, [item]);
    try { const { error } = await this.sb.from("nutri_drafts").upsert({ user_id: userId, item, data, author: this.me.userId, updated_at: new Date().toISOString() }, { onConflict: "user_id,item" }); if (error) return /nutri_drafts/.test(error.message) && !/policy/.test(error.message) ? "This needs migration 0032 in the database first." : friendly(error.message); } catch (e) { return friendly((e as Error).message ?? ""); }
    this.wrote++; p.drafts = { ...p.drafts, [item]: data }; this.emit();
    return null;
  }
  private async undraft(userId: string, items: string[]): Promise<string | null> {
    const p = this.touch(userId, localIso()), there = items.filter((k) => k in p.drafts);
    if (!there.length) return null;
    try { const { error } = await this.sb.from("nutri_drafts").delete().eq("user_id", userId).in("item", there); if (error) return friendly(error.message); } catch (e) { return friendly((e as Error).message ?? ""); }
    this.wrote++; p.drafts = Object.fromEntries(Object.entries(p.drafts).filter(([k]) => !there.includes(k))); this.emit();
    return null;
  }
  savePlan = (p: Plan) => this.draft(p.user_id, `plan:${p.id}`, p);
  saveMealPlan = (m: MealPlan) => this.draft(m.user_id, `meal:${m.id}`, m);
  /** Only the parts in `part` change; the rest of the guidelines stays as it is. */
  async saveGuide(userId: string, part: Guide): Promise<string | null> { for (const [k, v] of Object.entries(part)) { const bad = await this.draft(userId, `guide:${k}`, v); if (bad) return bad; } return null; }
  setCheckin = (userId: string, on: boolean) => this.draft(userId, "checkin_on", on);
  discard = (userId: string) => this.undraft(userId, Object.keys(this.person(userId).drafts));
  /** Everything that waits goes to the athlete. What went through is no draft any more, so after a lost connection the rest can go again. */
  async publish(userId: string): Promise<string | null> {
    const p = this.person(userId), send = (s: Step) => (s.is === "plan" ? this.pushPlan(s.row) : s.is === "meal" ? this.pushMealPlan(s.row) : s.is === "guide" ? this.pushGuide(userId, s.part) : s.is === "checkin" ? this.pushCheckin(userId, s.on) : Promise.resolve(null));
    const steps = publishSteps(p, p.drafts, localIso(), uid);
    for (const [i, s] of steps.entries()) {
      const bad = (await send(s)) ?? (steps.slice(i + 1).some((x) => x.item === s.item) ? null : await this.undraft(userId, [s.item]));
      if (bad) return bad;
    }
    return null;
  }
  private async pushPlan(p: Plan): Promise<string | null> {
    const row = { ...p, client_at: Date.now() }; delete row.updated_at;
    const bad = await this.save("nutri_plans", row);
    if (!bad) { const who = this.touch(p.user_id, localIso()); who.plans = [...who.plans.filter((x) => x.id !== p.id), ...(p.deleted ? [] : [row])]; this.emit(); }
    return bad;
  }
  private async pushMealPlan(m: MealPlan): Promise<string | null> {
    const row = { ...m, client_at: Date.now() }; delete row.updated_at;
    const bad = await this.save("nutri_meal_plans", row);
    if (!bad) { const who = this.touch(m.user_id, localIso()); who.mealPlans = sortPlans([...who.mealPlans.filter((x) => x.id !== m.id), ...(m.deleted ? [] : [row])]); this.emit(); }
    return bad;
  }
  /** Only a coach can turn the daily check-in on or off; the database makes sure of it. */
  private async pushCheckin(userId: string, on: boolean): Promise<string | null> {
    try { const { error } = await this.sb.rpc("nutri_set_checkin", { target: userId, val: on }); if (error) return friendly(error.message); } catch (e) { return friendly((e as Error).message ?? ""); }
    this.touch(userId, localIso()).checkinOn = on; this.emit();
    return null;
  }
  private async pushGuide(userId: string, part: Guide): Promise<string | null> {
    try { const { error } = await this.sb.rpc("nutri_set_coach", { target: userId, val: part }); if (error) return friendly(error.message); } catch (e) { return friendly((e as Error).message ?? ""); }
    const p = this.touch(userId, localIso()); p.guide = { ...p.guide, ...part }; this.emit();
    return null;
  }
  /** `image` undefined = leave the photo as it is. */
  async saveRecipe(r: Omit<LibraryRecipe, "client_at" | "updated_at" | "image"> & { image?: string | null }): Promise<string | null> {
    const row: Record<string, unknown> = { ...r, client_at: Date.now() };
    delete row.updated_at; if (r.image === undefined) delete row.image;
    const bad = await this.save("nutri_library", row);
    if (!bad) this.library.keep({ ...(row as unknown as LibraryRecipe), image: null });
    return bad;
  }
  async saveNote(n: Note): Promise<string | null> {
    const row = { ...n, client_at: Date.now() }; delete row.updated_at;
    const bad = await this.save("nutri_notes", row);
    if (!bad) { const who = this.touch(n.user_id, localIso()); who.notes = [...who.notes.filter((x) => x.id !== n.id), ...(n.deleted ? [] : [row])]; this.emit(); }
    return bad;
  }
  /** What a coach wrote to the nutritionist, not read yet. Only the nutritionist has these. */
  asks(userId: string): Note[] { return this.me.nutritionist ? this.person(userId).notes.filter((n) => n.kind === "private" && n.author !== this.me.userId && !n.seen_at) : []; }
  async seen(userId: string) {
    const p = this.person(userId), un = [...p.notes.filter((n) => n.from_athlete && !n.seen_at), ...this.asks(userId)], now = new Date().toISOString();
    if (!un.length) return;
    p.notes = p.notes.map((n) => (un.includes(n) ? { ...n, seen_at: now } : n)); this.emit();
    await Promise.all(un.map((n) => Promise.resolve(this.sb.from("nutri_notes").update({ seen_at: now, client_at: Date.now() }).eq("id", n.id)).catch(() => {})));
  }

  /* ------------------------------------------------------------------ foods --- */
  /** `image` undefined = leave the photo as it is. */
  async saveFood(f: Omit<Food, "client_at" | "updated_at" | "owner" | "image"> & { image?: string | null }): Promise<string | null> {
    const row: Record<string, unknown> = { ...f, owner: null, client_at: Date.now() };
    delete row.updated_at;
    if (f.image === undefined) delete row.image;
    const bad = await this.save("nutri_foods", row);
    if (!bad) this.foods.keep({ ...(row as unknown as Food), image: null });
    return bad;
  }
  /** What an athlete typed in becomes a verified product of our own: the same product with the same id, so it is never there twice (0031). */
  async verifyFood(f: Omit<Food, "client_at" | "updated_at" | "owner" | "image"> & { image?: string | null }): Promise<string | null> {
    const row: Record<string, unknown> = { ...f, is_test: false, archived: false };
    if (f.image === undefined) delete row.image;
    try { const { error } = await this.sb.rpc("nutri_verify_food", { target: f.id, val: row }); if (error) return /nutri_verify_food/.test(error.message) ? "This needs migration 0031 in the database first." : friendly(error.message); } catch (e) { return friendly((e as Error).message ?? ""); }
    this.foods.keep({ ...(row as unknown as Food), owner: null, image: null, client_at: Date.now() });
    return null;
  }
  /** Many products at once; tells how many were saved and what went wrong. */
  async importFoods(list: Omit<Food, "client_at" | "updated_at" | "owner">[], step: (done: number) => void = () => {}): Promise<{ saved: number; problem: string | null }> {
    let saved = 0;
    for (let i = 0; i < list.length; i += 200) {
      // No image and micros in the list: products that already exist keep theirs.
      const rows = list.slice(i, i + 200).map(({ image: _i, micros: _m, ...f }) => ({ ...f, owner: null, client_at: Date.now() }));
      try { const { error } = await this.sb.from("nutri_foods").upsert(rows, { onConflict: "id" }); if (error) return { saved, problem: friendly(error.message) }; } catch (e) { return { saved, problem: friendly((e as Error).message ?? "") }; }
      saved += rows.length; step(saved);
    }
    await this.foods.sync(true);
    return { saved, problem: null };
  }
  /** What the database has of the big list: { id: hash }, or what is wrong. */
  async catalogNow(): Promise<Record<string, string> | string> {
    try { const { data, error } = await this.sb.rpc("nutri_catalog_index"); return error ? (error.code === "PGRST202" ? "This needs migration 0033 in the database first." : friendly(error.message)) : ((data as Record<string, string>) ?? {}); } catch (e) { return friendly((e as Error).message ?? ""); }
  }
  /** Sends only what changed. Stopped halfway (no internet, window closed)? The next time it goes on with what is left. */
  async updateCatalog(put: CatalogPut[], gone: string[], step: (done: number) => void = () => {}): Promise<{ saved: number; problem: string | null }> {
    const jobs: [string, unknown, number][] = [];
    for (let i = 0; i < put.length; i += 500) { const rows = put.slice(i, i + 500); jobs.push(["nutri_catalog_put", { rows }, rows.length]); }
    let saved = 0, problem: string | null = null;
    const send = async ([f, a, n]: [string, unknown, number]) => {
      for (let k = 0; ; k++) {
        let bad = ""; try { const { error } = await this.sb.rpc(f, a); if (!error) { saved += n; step(saved); return; } bad = error.message; } catch (e) { bad = (e as Error).message ?? "No connection"; }
        if (k === 3 || /not allowed|violates/.test(bad)) { problem ??= friendly(bad); return; }
        await new Promise((r) => setTimeout(r, 700 * 2 ** k));
      }
    };
    await Promise.all([0, 1].map(async () => { while (jobs.length && !problem) await send(jobs.shift()!); }));
    // What left the sheet only goes when everything new is in: never a moment without products.
    for (let i = 0; i < gone.length && !problem; i += 2000) { const ids = gone.slice(i, i + 2000); await send(["nutri_catalog_drop", { ids }, ids.length]); }
    return { saved, problem };
  }
  /** Products athletes made themselves, that aren't in our own database yet. */
  async athleteFoods(userIds: string[]): Promise<Food[]> {
    if (!userIds.length) return [];
    try {
      const rows = await fetchAll<Food>(() => (this.sb.from("nutri_foods").select("*") as unknown as { in: (k: string, v: string[]) => ReturnType<ReturnType<Sb["from"]>["select"]> }).in("owner", userIds), "updated_at", "id");
      return rows.filter((f) => !f.archived && !this.foods.get(f.id) && !(f.barcode && this.foods.byBarcode(f.barcode)));
    } catch { return []; }
  }
}
