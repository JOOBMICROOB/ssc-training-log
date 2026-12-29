import type { Kv } from "./kv";
import { fetchAll, type Sb } from "./store";
import type { Food } from "./types";

/**
 * Our own food database, kept on the device: searching and scanning are instant and work
 * without internet, and a phone asks the cloud only for products that changed. Photos
 * are left out (they are read one at a time, when a product is opened).
 */
const COLS = "id,owner,name,brand,barcode,other_barcodes,category,unit,package_size,package_label,serving_size,serving_label,kcal,protein,carbs,fat,sat_fat,sugars,fiber,salt,micros,source,is_test,archived,client_at,updated_at";
const EVERY_MS = 3 * 3600_000;
type Saved = { rows: Food[]; cursor: string; at: number };

export class SharedFoods {
  private rows = new Map<string, Food>();
  private codes = new Map<string, Food>();
  private cursor = "";
  private at = 0;
  private busy: Promise<boolean> | null = null;
  private subs = new Set<() => void>();
  private version = 0;
  loaded = false;
  constructor(private sb: Sb, private kv: Kv) {}

  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  snapshot = () => this.version;
  private changed() { const l = this.list(); this.codes = new Map([...l.flatMap((f) => (f.other_barcodes ?? []).map((c) => [c, f] as const)), ...l.filter((f) => f.barcode).map((f) => [f.barcode!, f] as const)]); this.version++; this.subs.forEach((f) => f()); }

  async open() {
    try { const s = await this.kv.get<Saved>("foods"); if (s) { this.rows = new Map(s.rows.map((r) => [r.id, r])); this.cursor = s.cursor; this.at = s.at; } } catch { /* from the cloud then */ }
    this.loaded = true; this.changed();
  }
  /** Active products. */
  list(): Food[] { return [...this.rows.values()].filter((f) => !f.archived); }
  every(): Food[] { return [...this.rows.values()]; }
  get(id: string) { return this.rows.get(id); }
  byBarcode(code: string) { return this.codes.get(code); }

  /** Read what changed; at most every few hours unless forced. False = no connection. */
  sync(force = false): Promise<boolean> {
    if (!force && Date.now() - this.at < EVERY_MS) return Promise.resolve(true);
    return (this.busy ??= (async () => {
      try {
        const since = this.cursor;
        const rows = await fetchAll<Food>(() => {
          const q = (this.sb.from("nutri_foods").select(COLS) as unknown as { is: (k: string, v: null) => ReturnType<ReturnType<Sb["from"]>["select"]> }).is("owner", null);
          return since ? q.gte("updated_at", new Date(Date.parse(since) - 10_000).toISOString()) : q;
        }, "updated_at", "id");
        for (const r of rows) { this.rows.set(r.id, { ...r, image: null }); if (r.updated_at! > this.cursor) this.cursor = r.updated_at!; }
        this.at = Date.now(); this.changed(); void this.save();
        return true;
      } catch { return false; } finally { this.busy = null; }
    })());
  }
  async image(id: string): Promise<string | null> {
    try { const { data } = await this.sb.from("nutri_foods").select("image").eq("id", id); return (data?.[0]?.image as string | null) ?? null; } catch { return null; }
  }
  /** A product just saved from this device. */
  keep(f: Food) { this.rows.set(f.id, f); this.changed(); void this.save(); }
  private save() { return this.kv.set("foods", { rows: this.every(), cursor: this.cursor, at: this.at } satisfies Saved).catch(() => {}); }
}
