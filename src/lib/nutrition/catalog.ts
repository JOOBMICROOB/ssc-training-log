import type { CatalogRow } from "./catalogMerge";
import { mergeCatalog } from "./catalogMerge";
import { normalizeEan } from "./ean";
import { partsOf, plain } from "./foodWords";
import type { Kv } from "./kv";
import type { Sb } from "./store";
import type { Food } from "./types";
import { withVerified, type FoodDraft } from "./foods";
import type { Found } from "./lookup";

/**
 * The big product list (0033). It stays in the cloud: a phone asks for one barcode or for the best hits of a search, and
 * keeps only what was picked. Our own products are searched first and always win.
 */
export const SOURCE = "Open Food Facts";
/** Came in by scanning (0034), not from the sheet: written in `hash` by the database, in `source` on the phone. Nobody of ours checked it. */
export const LOOKED_UP = "looked-up", LOOKED = `${SOURCE}, looked up`;
export const isLookedUp = (f?: Pick<Food, "source"> | null) => f?.source === LOOKED;
type Row = CatalogRow & { id: string; hash?: string };
const n = (x: unknown) => (x == null ? null : +x);
export const asFood = (r: Row): Food => ({
  id: r.id, owner: null, name: r.name, brand: r.brand, barcode: r.codes[0] ?? null, other_barcodes: r.codes.slice(1), category: r.category, image: null, unit: r.unit,
  package_size: null, package_label: "", serving_size: n(r.serving_size), serving_label: r.serving_label, kcal: +r.kcal, protein: +r.protein, carbs: +r.carbs, fat: +r.fat,
  sat_fat: n(r.sat_fat), sugars: n(r.sugars), fiber: n(r.fiber), salt: n(r.salt), micros: {}, source: r.hash === LOOKED_UP ? LOOKED : withVerified(SOURCE, !!r.verified), is_test: false, archived: false, client_at: 0,
});
/** "magere kwark" → [["magere", "low fat"…], ["kwark", "quark"]]: what the database looks for. */
export const wordsOf = (q: string): string[][] => partsOf(q.replace(/%/g, " ")).flatMap((p) => (p.english.length && p.typed.length === 1 ? [[p.typed[0], ...p.english.map((e) => e.join(" "))]] : p.typed.map((w) => [w])));
export const canSearch = (q: string) => plain(q).split(" ").some((w) => w.length >= 3);
const KEEP = 300;

export class Catalog {
  private picked = new Map<string, Food>();
  private asked = new Map<string, Food[]>();
  /** Barcodes that are known somewhere, but not with all their values: what there is, to fill in the form. */
  readonly half = new Map<string, Partial<FoodDraft>>();
  /** Found outside in this visit → whether it is in our list now. */
  readonly learned = new Map<string, Promise<boolean>>();
  /** `look`: where a barcode is asked that isn't in the list (lookup.ts). */
  constructor(private sb: Sb, private kv: Kv, private look?: (code: string) => Promise<Found>) {}
  async open() { try { for (const f of (await this.kv.get<Food[]>("catalog")) ?? []) if (!this.picked.has(f.id)) this.picked.set(f.id, f); } catch { /* asked again when needed */ } }
  get(id: string) { return this.picked.get(id); }
  byBarcode(code: string) { for (const f of this.picked.values()) if (f.barcode === code || f.other_barcodes?.includes(code)) return f; return undefined; }
  /** Used, so it is on this phone from now on, also without internet. */
  keep(f: Food) {
    this.picked.delete(f.id); this.picked.set(f.id, f);
    while (this.picked.size > KEEP) this.picked.delete(this.picked.keys().next().value!);
    void this.kv.set("catalog", [...this.picked.values()]).catch(() => {});
  }
  private async ask(f: string, a: unknown): Promise<Food[] | null> {
    try { const { data, error } = await this.sb.rpc(f, a); return error ? (error.code === "PGRST202" ? [] : null) : ((data as Row[]) ?? []).map(asFood); } catch { return null; } // without 0033 there is no list, that is no fault
  }
  /** Null = no connection. What came in by scanning is not among the hits until a coach checked it: only who scans it gets it. */
  async find(q: string): Promise<Food[] | null> {
    const k = plain(q), had = this.asked.get(k); if (had) return had;
    const r = (await this.ask("nutri_catalog_find", { words: wordsOf(q) }))?.filter((f) => !isLookedUp(f)) ?? null;
    if (r) { this.asked.set(k, r); if (this.asked.size > 60) this.asked.delete(this.asked.keys().next().value!); }
    return r;
  }
  /** The product, null when nobody has it, "offline" when we can't know, "away" when it isn't in our list and the place outside gives no answer. `outside` is called when the search goes there. */
  async scan(code: string, outside?: () => void): Promise<Food | null | "offline" | "away"> {
    const had = this.byBarcode(code); if (had) return had;
    const r = await this.ask("nutri_catalog_scan", { code }); if (!r) return "offline"; if (r[0]) return r[0];
    if (this.look) outside?.();
    return this.further(code);
  }
  private async further(code: string): Promise<Food | null | "away"> {
    const x = this.look ? await this.look(code) : null; if (!x || x === "away") return x;
    if ("food" in x) { this.learned.set(x.food.id, this.learn(code, x.food)); return x.food; }
    this.half.set(code, x.half); return null;
  }
  /** Saved in our list for everyone. Without 0034, or when it fails, it is only on this phone and the next scan tries again. */
  private async learn(code: string, f: Food): Promise<boolean> {
    const { name, brand, category, unit, serving_size, serving_label, kcal, protein, carbs, fat, sat_fat, sugars, fiber, salt } = f;
    try { const { data, error } = await this.sb.rpc("nutri_catalog_learn", { code, product: { name, brand, category, unit, serving_size, serving_label, kcal, protein, carbs, fat, sat_fat, sugars, fiber, salt, search: plain(`${name} ${brand}`) } }); return !error && data === true; } catch { return false; }
  }
  /** What came in by scanning, for the coaches. Null = no connection. */
  recent() { return this.ask("nutri_catalog_recent", {}); }
  /** Favourites that were picked on another device. True when something came in. */
  async fetch(ids: string[]): Promise<boolean> {
    const un = ids.filter((i) => isCatalogId(i) && !this.picked.has(i)); if (!un.length) return false;
    const r = await this.ask("nutri_catalog_get", { ids: un }); r?.forEach((f) => this.keep(f)); if (!r) return false;
    let got = r.length > 0; // scanned on the other device, and not in the list
    for (const id of un.filter((i) => !this.picked.has(i)).slice(0, 10)) { const code = codeOfId(id), f = code ? await this.further(code) : null; if (f === "away") break; if (f) { this.keep(f); got = true; } }
    return got;
  }
}

/* ------------------------------------------------------------------ the sheet --- */
const PREFIX = "ca7a1090-0000-4000-8000-";
/** The id is the main barcode itself, so the same product has the same id after every update. */
export const catalogId = (code: string) => PREFIX + Number(code).toString(16).padStart(12, "0");
const codeOfId = (id: string) => { const s = String(parseInt(id.slice(PREFIX.length), 16)); return normalizeEan(s.padStart(s.length <= 8 ? 8 : 13, "0")); };
export const isCatalogId = (id: string) => id.startsWith(PREFIX);

export const CATEGORY: Record<string, string> = Object.fromEntries(([
  ["Bread & cereals", "brood en crackers,ontbijtgranen,bakproducten,belegde broodjes"], ["Dairy & eggs", "kaas,melk en yoghurt,eieren,plantaardige zuivel"], ["Drinks", "frisdranken,sappen en smoothies,koffie en thee,alcoholische dranken,water"],
  ["Fats & oils", "olie boter en vetten"], ["Fish", "vis en zeevruchten"], ["Fruit", "fruit"], ["Legumes & nuts", "noten en zaden,peulvruchten"], ["Meat & poultry", "vleeswaren,vlees en gevogelte,vleesvervangers"],
  ["Pasta, rice & potatoes", "pasta rijst en granen,aardappelen"], ["Ready meals", "maaltijden,soepen,pizza en hartige taart,babyvoeding"], ["Sauces & spreads", "sauzen en dressings,zoet broodbeleg,hartig broodbeleg en dips,kruiden zout en bouillon,suiker zoetstof en siroop"],
  ["Snacks & sweets", "koek en gebak,snoep,chocolade,chips en zoutjes,ijs,desserts"], ["Supplements", "sport en dieetvoeding"], ["Vegetables", "groenten"], ["Other", "overig"],
] as [string, string][]).flatMap(([to, l]) => l.split(",").map((x) => [x, to])));
const LIQUID = /^(frisdranken|sappen en smoothies|alcoholische dranken|water)$/;

/** "1 portion (150 g)", "330ml", "25 cl" → amount and unit. */
export function readServing(s: string): { size: number; unit: "g" | "ml"; label: string } | null {
  const all = [...s.toLowerCase().matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|kg|gram|gr|g|l)(?![a-z])/g)], m = all.at(-1); if (!m) return null;
  const v = +m[1].replace(",", ".") * ({ cl: 10, dl: 100, l: 1000, kg: 1000 }[m[2]] ?? 1), size = Math.round(v * 10) / 10;
  if (!(size >= 1 && size <= 1000)) return null;
  const word = s.toLowerCase().match(/^\s*(?:1|een|une?)\s+(slice|tranche|snee|sneetje|biscuit|koek|koekje|stuk|piece|reep|bar|glas|glass|cup|scoop|blik|can|flesje|bottle|pot|plak|plakje)\b/)?.[1];
  return { size, unit: /l$/.test(m[2]) ? "ml" : "g", label: word ? ({ tranche: "slice", snee: "slice", sneetje: "slice", plak: "slice", plakje: "slice", koek: "biscuit", koekje: "biscuit", stuk: "piece", reep: "bar", glas: "glass", blik: "can", flesje: "bottle" }[word] ?? word) : "serving" };
}

const COLS: Record<string, string[]> = {
  code: ["code", "barcode", "ean"], name: ["product name", "name", "naam", "product"], brand: ["brands", "brand", "merk"], category: ["categorie", "category"], serving: ["serving size", "portie"], other: ["alternatieve codes", "other barcodes"], verified: ["verificatie", "verified"],
  kcal: ["energy kcal 100g", "kcal"], fat: ["fat 100g", "fat", "vet"], sat_fat: ["saturated fat 100g", "sat fat"], carbs: ["carbohydrates 100g", "carbs"], sugars: ["sugars 100g", "sugars"], fiber: ["fiber 100g", "fiber"], protein: ["proteins 100g", "protein"], salt: ["salt 100g", "salt"],
};
const codeOf = (c: string) => { let s = c.replace(/[\s'-]/g, ""); if (/^0\d{13}$/.test(s)) s = s.slice(1); return normalizeEan(s) ?? (/^\d{14}$/.test(s) ? s : null); };
const hashOf = (s: string) => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

export type CatalogPut = CatalogRow & { id: string; hash: string; search: string };
export type Prepared = { rows: CatalogPut[]; read: number; skipped: { line: number; name: string; why: string }[]; joined: CatalogRow[][]; doubt: CatalogRow[][]; problem?: string };
/** The sheet as rows of text (first row = the names of the columns) → what goes in the database, one row per product. */
export function prepareCatalog(table: string[][]): Prepared {
  const none: Prepared = { rows: [], read: 0, skipped: [], joined: [], doubt: [] }, head = (table[0] ?? []).map((h) => plain(h));
  const at = Object.fromEntries(Object.entries(COLS).map(([k, l]) => [k, l.map((x) => head.indexOf(x)).find((i) => i >= 0) ?? -1])), miss = ["code", "name", "kcal", "protein", "carbs", "fat"].filter((k) => at[k] < 0);
  if (miss.length) return { ...none, problem: `This doesn't look like the product list: no column for ${miss.join(", ")}.` };
  const rows: CatalogRow[] = [], skipped: Prepared["skipped"] = [], seen = new Map<string, number>();
  for (let i = 1; i < table.length; i++) {
    const r = table[i], s = (k: string) => (at[k] < 0 ? "" : (r[at[k]] ?? "").trim()), v = (k: string, d = 1) => { const t = s(k).replace(",", "."); if (!t) return null; const x = +t; return Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : NaN; };
    const name = s("name").replace(/\s+/g, " ").slice(0, 160), no = (why: string) => { skipped.push({ line: i + 1, name, why }); };
    if (!name && !s("code")) continue;
    const kcal = v("kcal"), m = { protein: v("protein"), carbs: v("carbs"), fat: v("fat"), sat_fat: v("sat_fat"), sugars: v("sugars"), fiber: v("fiber"), salt: v("salt", 2) };
    const codes = [...new Set([s("code"), ...s("other").split(/[\s,;]+/)].filter(Boolean).map(codeOf).filter((c): c is string => !!c))];
    if (!name) { no("no name"); continue; }
    if (!codes.length) { no("no valid barcode"); continue; }
    if (kcal == null || !(kcal >= 0 && kcal <= 950)) { no("no valid calories"); continue; }
    if (Object.values(m).some((x) => x != null && !(x >= 0 && x <= 100))) { no("a value above 100 g"); continue; }
    // A barcode belongs to one product: the first row that has it keeps it.
    const free = codes.filter((c) => !seen.has(c)); if (!free.length) { no(`same barcode as line ${seen.get(codes[0])}`); continue; }
    free.forEach((c) => seen.set(c, i + 1));
    const cat = plain(s("category")), given = readServing(s("serving"));
    // A whole jar or bottle is often filled in as "the serving": then none is better than 1870 kcal of Nutella with one tap.
    const size = given && (given.size * kcal) / 100 > (CATEGORY[cat] === "Ready meals" ? 1100 : 600) ? null : given;
    rows.push({ codes: free, name, brand: s("brand").replace(/\s+/g, " ").slice(0, 120), category: cat, unit: LIQUID.test(cat) ? "ml" : given?.unit ?? "g", serving_size: size?.size ?? null, serving_label: size?.label ?? "", kcal, ...m, protein: m.protein ?? 0, carbs: m.carbs ?? 0, fat: m.fat ?? 0, verified: /^(geverifieerd|verified|yes|ja|true|1)$/.test(plain(s("verified"))) });
  }
  const m = mergeCatalog(rows);
  // "Coca-Cola Vanilla" with 1 kcal, next to the one with sugar: then the name has to say which one it is.
  const say = new Set(m.doubt.filter((g) => g.some((r) => LIQUID.test(r.category) && r.kcal >= 15)).flat().filter((r) => r.category !== "water" && LIQUID.test(r.category) && r.kcal <= 5 && (r.sugars ?? 1) < 0.5 && !/zero|zéro|light|sugar|sucre|suiker/i.test(r.name)).map((r) => r.codes[0]));
  return {
    read: rows.length + skipped.length, skipped, joined: m.joined, doubt: m.doubt,
    rows: m.products.map((p) => {
      const r = { ...p, name: say.has(p.codes[0]) ? `${p.name} (no sugar)`.slice(0, 160) : p.name, category: CATEGORY[p.category] ?? "Other" };
      return { ...r, id: catalogId(p.codes[0]), search: plain(`${p.name} ${p.brand}`).replace(/%/g, " "), hash: hashOf(JSON.stringify([r.name, r.brand, r.codes, r.category, r.unit, r.serving_size, r.serving_label, r.kcal, r.protein, r.carbs, r.fat, r.sat_fat, r.sugars, r.fiber, r.salt, r.verified])) };
    }),
  };
}
/** Only what is different from what the database has. What came in by scanning stays, unless the sheet has that barcode now. */
export function catalogDiff(rows: CatalogPut[], now: Record<string, string>) {
  const ids = new Set(rows.map((r) => r.id)), codes = new Set(rows.flatMap((r) => r.codes)), stays = (id: string) => now[id] === LOOKED_UP && !codes.has(codeOfId(id) ?? "");
  return { fresh: rows.filter((r) => !(r.id in now)), changed: rows.filter((r) => r.id in now && now[r.id] !== r.hash), gone: Object.keys(now).filter((id) => !ids.has(id) && !stays(id)) };
}
