import { asFood, catalogId, LOOKED_UP, readServing } from "./catalog";
import { emptyFood, foodErrors, type FoodDraft } from "./foods";
import type { Food } from "./types";

/**
 * A barcode that isn't in our own products or in the big list is asked at Open Food Facts itself, one at a time and only
 * when somebody scans it. Only the barcode goes there, nothing about the athlete. What comes back was typed in by people all over the
 * world: when a value is missing or can't be right it is never logged by itself, it only fills in the form (`half`).
 */
export type Found = { food: Food } | { half: Partial<FoodDraft> } | null | "away";
const FIELDS = "code,product_name,product_name_nl,product_name_en,product_name_fr,brands,serving_size,nutrition_data_per,nutriments,categories_tags";
type Raw = { code?: string; product_name?: string; product_name_nl?: string; product_name_en?: string; product_name_fr?: string; brands?: string; serving_size?: string; nutrition_data_per?: string; nutriments?: Record<string, unknown>; categories_tags?: string[] };

const KINDS: [string, RegExp][] = [
  ["Supplements", /dietary-supplements|protein-powders|bodybuilding/], ["Ready meals", /:(meals|soups|pizzas|sandwiches|prepared-)/], ["Drinks", /:(beverages|waters|sodas|juices|beers|wines)$/], ["Dairy & eggs", /:(dairies|yogurts|cheeses|milks|eggs)/],
  ["Fish", /:(seafood|fishes)/], ["Meat & poultry", /:(meats|meat-|poultries)/], ["Bread & cereals", /:(breads|breakfast-cereals|flours)/], ["Pasta, rice & potatoes", /:(pastas|rices|potatoes)/], ["Fats & oils", /:(fats|vegetable-oils|butters)/],
  ["Sauces & spreads", /:(sauces|spreads|condiments)/], ["Snacks & sweets", /:(snacks|sweet-snacks|desserts|confectioneries|biscuits|chocolates)/], ["Legumes & nuts", /:(legumes|nuts)/], ["Fruit", /:fruits$/], ["Vegetables", /:vegetables$/],
];
const text = (s: unknown, max: number) => (typeof s === "string" ? s : "").replace(/\s+/g, " ").trim().slice(0, max);

/** What Open Food Facts says about a barcode → a food of ours. */
export function readProduct(p: Raw, code: string): Found {
  const v = (k: string, d = 1) => { const x = p.nutriments?.[`${k}_100g`]; const y = x === "" || x == null ? NaN : +(x as number); return Number.isFinite(y) ? Math.round(y * 10 ** d) / 10 ** d : null; };
  const name = [p.product_name_nl, p.product_name, p.product_name_en, p.product_name_fr].map((s) => text(s, 160)).find(Boolean) ?? "", brand = text((p.brands ?? "").split(",")[0], 120);
  const tags = p.categories_tags ?? [], category = KINDS.find(([, re]) => tags.some((t) => re.test(t)))?.[0] ?? "Other", kj = v("energy-kj") ?? v("energy");
  const kcal = v("energy-kcal") ?? (kj == null ? null : Math.round(kj / 4.184)), given = readServing(p.serving_size ?? "");
  const unit = given?.unit ?? (/ml/i.test(p.nutrition_data_per ?? "") || category === "Drinks" ? "ml" : "g");
  const size = given && kcal != null && (given.size * kcal) / 100 > (category === "Ready meals" ? 1100 : 600) ? null : given; // a whole jar is not a serving
  const extra = (k: string, d = 1) => { const x = v(k, d); return x != null && x >= 0 && x <= 100 ? x : null; };
  const m = { kcal: kcal ?? NaN, protein: v("proteins") ?? NaN, carbs: v("carbohydrates") ?? NaN, fat: v("fat") ?? NaN };
  const row = { name, brand, unit, category, serving_size: size?.size ?? null, serving_label: size?.label ?? "", ...m, sat_fat: extra("saturated-fat"), sugars: extra("sugars"), fiber: extra("fiber"), salt: extra("salt", 2) } as const;
  if (!name && !brand && kcal == null) return null;
  const calc = 4 * m.protein + 4 * m.carbs + 9 * m.fat, alcohol = tags.some((t) => /alcoholic-beverages|beers|wines|spirits/.test(t));
  const odd = (m.kcal > 40 && !alcohol && m.kcal > calc * 1.8) || calc > m.kcal * 1.7 + 40; // kJ typed in as kcal, a point in the wrong place
  if (foodErrors({ ...emptyFood(), ...row }).length || odd) return { half: { ...row, barcode: code, source: "Scanned label" } };
  return { food: asFood({ ...row, id: catalogId(code), codes: [code], verified: false, hash: LOOKED_UP }) };
}

/** Null = nobody has it, "away" = no answer: no internet, too slow, or too many questions in a row. */
export async function lookUp(code: string, get: typeof fetch = fetch, ms = 8000): Promise<Found> {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), ms);
  try {
    const r = await get(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}?fields=${FIELDS}`, { signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (r.status === 404) return null;
    if (!r.ok) return "away";
    const j = (await r.json()) as { product?: Raw }; return j.product ? readProduct(j.product, code) : null;
  } catch { return "away"; } finally { clearTimeout(t); }
}
