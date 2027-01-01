import { Catalog } from "./catalog";
import { codesOf } from "./foods";
import { lookUp } from "./lookup";
import type { Kv } from "./kv";
import { sendReport, type Values } from "./reports";
import { SharedRows } from "./sharedRows";
import type { Sb } from "./store";
import type { Food, LibraryRecipe } from "./types";

/** Our own food database. */
export class SharedFoods extends SharedRows<Food> {
  private codes = new Map<string, Food>();
  /** The big list (0033), asked per product; what was picked from it is found here too. */
  readonly catalog: Catalog;
  constructor(sb: Sb, kv: Kv) {
    super(sb, kv, "nutri_foods", "id,owner,name,brand,barcode,other_barcodes,category,unit,package_size,package_label,serving_size,serving_label,kcal,protein,carbs,fat,sat_fat,sugars,fiber,salt,micros,source,is_test,archived,client_at,updated_at", "foods",
      (q) => (q as unknown as { is: (k: string, v: null) => typeof q }).is("owner", null));
    this.catalog = new Catalog(sb, kv, lookUp);
  }
  async open() { await this.catalog.open(); await super.open(); }
  /** Picked from the big list, and checked by a coach since: then ours, under the id it was picked with (favourites, recent). */
  get(id: string) { const own = super.get(id); if (own) return own; const f = this.catalog.get(id), ours = f && codesOf(f).map((c) => this.codes.get(c)).find(Boolean); return ours ? { ...ours, id } : f; }
  protected changed() { const l = this.list(); this.codes = new Map([...l.flatMap((f) => (f.other_barcodes ?? []).map((c) => [c, f] as const)), ...l.filter((f) => f.barcode).map((f) => [f.barcode!, f] as const)]); super.changed(); }
  byBarcode(code: string) { return this.codes.get(code); }
  /** The values aren't right: what they should be, for a coach to check (0035). Null = sent. */
  report(f: Food, val: Values, note: string) { return sendReport(this.sb, f, val, note); }
}
/** The coaches' recipes, for every athlete with Nutrition. */
export class SharedRecipes extends SharedRows<LibraryRecipe> {
  constructor(sb: Sb, kv: Kv) { super(sb, kv, "nutri_library", "id,name,category,servings,minutes,items,steps,archived,client_at,updated_at", "library"); }
}
