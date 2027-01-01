import type { Kv } from "./kv";
import { fetchAll, type Sb } from "./store";

/**
 * A list everyone reads (products, library recipes), kept on the device: searching is instant
 * and works without internet, and a phone asks the cloud only for what changed, at most every
 * quarter of an hour (only what changed, so almost always nothing). Photos are left out and read one at a time.
 */
type Row = { id: string; archived: boolean; image: string | null; updated_at?: string };
type Query = ReturnType<ReturnType<Sb["from"]>["select"]>;
type Saved<T> = { rows: T[]; cursor: string; at: number };
const EVERY_MS = 15 * 60_000;

export class SharedRows<T extends Row> {
  private rows = new Map<string, T>();
  private cursor = "";
  private at = 0;
  private busy: Promise<boolean> | null = null;
  private subs = new Set<() => void>();
  private version = 0;
  loaded = false;
  constructor(protected sb: Sb, private kv: Kv, private table: string, private cols: string, private key: string, private only: (q: Query) => Query = (q) => q) {}

  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  snapshot = () => this.version;
  protected changed() { this.version++; this.subs.forEach((f) => f()); }

  async open() {
    try { const s = await this.kv.get<Saved<T>>(this.key); if (s) { this.rows = new Map(s.rows.map((r) => [r.id, r])); this.cursor = s.cursor; this.at = s.at; } } catch { /* from the cloud then */ }
    this.loaded = true; this.changed();
  }
  /** What is in use. */
  list(): T[] { return [...this.rows.values()].filter((r) => !r.archived); }
  every(): T[] { return [...this.rows.values()]; }
  get(id: string) { return this.rows.get(id); }

  /** Read what changed; at most every quarter of an hour unless forced. False = no connection. */
  sync(force = false): Promise<boolean> {
    if (!force && Date.now() - this.at < EVERY_MS) return Promise.resolve(true);
    return (this.busy ??= (async () => {
      try {
        const since = this.cursor;
        const rows = await fetchAll<T>(() => { const q = this.only(this.sb.from(this.table).select(this.cols)); return since ? q.gte("updated_at", new Date(Date.parse(since) - 10_000).toISOString()) : q; }, "updated_at", "id");
        for (const r of rows) { this.rows.set(r.id, { ...r, image: null }); if (r.updated_at! > this.cursor) this.cursor = r.updated_at!; }
        this.at = Date.now(); this.changed(); void this.save();
        return true;
      } catch { return false; } finally { this.busy = null; }
    })());
  }
  async image(id: string): Promise<string | null> {
    try { const { data } = await this.sb.from(this.table).select("image").eq("id", id); return (data?.[0]?.image as string | null) ?? null; } catch { return null; }
  }
  /** Something just saved from this device. */
  keep(r: T) { this.rows.set(r.id, r); this.changed(); void this.save(); }
  private save() { return this.kv.set(this.key, { rows: this.every(), cursor: this.cursor, at: this.at } satisfies Saved<T>).catch(() => {}); }
}
