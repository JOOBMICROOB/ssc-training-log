import { plain } from "./foodWords";
import type { Food, Item, Unit } from "./types";

/**
 * Spoons, glasses and hands for who doesn't weigh. What fits on a spoon depends on the food: a tablespoon of oil is 14 g, of oats
 * 6 g. So every measure is a volume, times how heavy this kind of food is. These are averages of usual kitchen sizes, for a level
 * spoon, and the app says so; a coach can change a number here.
 */
export type Measure = { label: string; size: number };
const ML = { teaspoon: 5, tablespoon: 15, "serving spoon": 60, handful: 50, bowl: 250, glass: 200, "large glass": 250, can: 330, bottle: 500 };
type Name = keyof typeof ML;

/** Grams per ml, the first line that fits the name. English, Dutch and French, the languages of the product lists. */
const HEAVY: [RegExp, number][] = [
  [/\b(peanut butter|pindakaas|(almond|nut|cashew) butter|notenpasta|beurre de cacahuetes?|tahin\w*|nutella|\w*choco ?pasta|(hazelnut|chocolate) spread|speculoos ?pasta)\b/, 1.07],
  [/\b(honey|honing|miel|syrup|siroop|sirop|stroop|agave)\b/, 1.4],
  [/\b(jam|confituur|confiture|marmalade|marmelade)\b/, 1.3],
  [/\b(oil|\w*olie|huile)\b/, 0.92],
  [/\b(butter|\w*boter|beurre|margarine)\b/, 0.95],
  [/\b(grated|geraspte?|rapee?|parmesan|parmigiano)\b/, 0.45],
  [/\b(whey|casein\w*|isolate|protein powder|eiwitpoeder|proteine ?poeder)\b/, 0.45],
  [/\bcreatine?\b/, 0.8],
  [/\b(cocoa|cacao)( powder|poeder)?$/, 0.38],
  [/\b(flour|\w*bloem|farine|\w*meel)\b/, 0.53],
  [/^(\w+ )?(sugar|\w*suiker|sucre)$/, 0.85],
  [/\b(oats?|oatmeal|haver\w*|flocons)\b/, 0.37],
  [/\b(granola|muesli|cruesli)\b/, 0.4],
  [/\b(corn ?flakes|cereals?|flakes|puffed|gepofte?|krispies)\b/, 0.15],
  [/\b(chia\w*|seeds?|\w*zaad|\w*zaden|pitten)\b/, 0.65],
  [/\b(crisps|chips|nachos|tortilla)\b/, 0.2],
  [/\b(rice|\w*rijst|riz|couscous|bulgur|quinoa)\b.*\b(cooked|boiled|gekookte?|cuit)\b/, 0.67],
  [/\b(rice|\w*rijst|riz|couscous|bulgur|quinoa)\b/, 0.8],
  [/\b(pasta|penne|macaroni|spaghetti|fusilli)\b.*\b(cooked|boiled|gekookte?|cuit\w*)\b/, 0.58],
  [/\b(pasta|penne|macaroni|fusilli)\b/, 0.4],
];
const USUAL: Record<string, number> = { "Bread & cereals": 0.4, "Dairy & eggs": 1.03, Drinks: 1, "Fats & oils": 0.92, Fish: 0.7, Fruit: 0.62, "Legumes & nuts": 0.6, "Meat & poultry": 0.75, "Pasta, rice & potatoes": 0.7, "Ready meals": 0.95, "Sauces & spreads": 1.05, "Snacks & sweets": 0.65, Supplements: 0.5, Vegetables: 0.5 };

/** Drinks weigh what they measure: a glass is simply 200 g. */
const liquid = (name: string, category: string) => category === "Drinks" || (category === "Dairy & eggs" && /milk|melk|lait\b|drink/.test(name));
const SPOONS: Name[] = ["teaspoon", "tablespoon"];
/** Which ones make sense for this food, and what is simply a piece of it. */
function kind(name: string, category: string): { names: Name[]; pieces?: Measure[] } {
  if (/\b(eggs?|eieren|ei|oeufs?)\b/.test(name) && category === "Dairy & eggs") return { names: ["tablespoon"], pieces: [{ label: "medium egg", size: 50 }] };
  if (category === "Dairy & eggs" && /\b(cheese|kaas|fromage|gouda|emmental\w*)\b/.test(name) && !/\b(cottage|cream|grated|geraspte?|rapee?|huttenkase|spread|smeer\w*|room\w*)\b/.test(name)) return { names: ["tablespoon"], pieces: [{ label: "slice", size: 25 }, { label: "small cube", size: 5 }] };
  if (category === "Bread & cereals") return /\b(bread|\w*brood|pain|toast|loaf)\b/.test(name) ? { names: [], pieces: [{ label: "slice", size: 35 }, { label: "small roll", size: 50 }] } : /\b(wrap\w*|cakes?|crackers?|wafels?|biscottes?|beschuit\w*)\b/.test(name) ? { names: ["handful"] } : { names: [...SPOONS, "handful"] };
  if (category === "Meat & poultry" || category === "Fish") return { names: ["tablespoon"], pieces: [{ label: "palm of a hand", size: 120 }, { label: "thin slice", size: 20 }] };
  if (category === "Fruit") return { names: ["tablespoon"], pieces: [{ label: "small piece", size: 75 }, { label: "medium piece", size: 130 }, { label: "handful", size: 60 }] };
  if (category === "Vegetables") return { names: ["tablespoon", "serving spoon"], pieces: [{ label: "handful", size: 40 }, { label: "half a plate", size: 200 }] };
  if (category === "Legumes & nuts") return { names: [...SPOONS, "handful", "serving spoon"] };
  if (category === "Pasta, rice & potatoes") return { names: ["tablespoon", "serving spoon", "bowl"] };
  if (category === "Ready meals") return { names: ["tablespoon", "serving spoon", "bowl"], pieces: [{ label: "plate", size: 400 }] };
  if (category === "Snacks & sweets") return { names: ["tablespoon", "handful", "bowl"] };
  if (category === "Supplements") return { names: SPOONS, pieces: [{ label: "scoop", size: 30 }] };
  if (category === "Fats & oils" || category === "Sauces & spreads") return { names: [...SPOONS, "serving spoon"] };
  if (category === "Drinks" || liquid(name, category)) return { names: [...SPOONS, "glass", "large glass"] };
  if (category === "Dairy & eggs") return { names: [...SPOONS, "bowl"] };
  return { names: [...SPOONS, "serving spoon", "glass", "large glass", "bowl"] };
}
const round = (n: number) => (n < 15 ? Math.max(1, Math.round(n)) : n < 100 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10);

export function measuresOf(f: { name: string; category?: string; unit: Unit; serving_label?: string; serving_size?: number | null }): Measure[] {
  if (f.unit === "serving") return [];
  const other = (m: Measure) => !(m.label === f.serving_label?.trim().toLowerCase() && m.size === +(f.serving_size ?? 0)); // exactly the serving of the product: that one is there already
  if (f.unit === "ml") return (["teaspoon", "tablespoon", "glass", "large glass", "can", "bottle"] as Name[]).map((label) => ({ label, size: ML[label] })).filter(other);
  const name = plain(f.name), category = f.category ?? "", { names, pieces = [] } = kind(name, category);
  const heavy = liquid(name, category) ? 1 : (/saus\b|\bsauce|\b(pudding|pap|soup|soep)\b/.test(name) ? undefined : HEAVY.find(([r]) => r.test(name))?.[1]) ?? USUAL[category] ?? 0.8;
  return [...names.map((label) => ({ label: label as string, size: round(ML[label] * heavy) })), ...pieces].filter(other).sort((a, b) => a.size - b.size);
}
const LABELS = new Set([...Object.keys(ML), "medium egg", "slice", "small cube", "small roll", "palm of a hand", "thin slice", "small piece", "medium piece", "half a plate", "plate", "scoop"]);

type Ours = Pick<Food, "name" | "category" | "unit" | "serving_label" | "serving_size">;
/** The measure an amount was chosen with, kept in the line of the diary; null when that is the serving of the product itself. */
export function measureIn(it: Pick<Item, "serving_size" | "serving_label">, food?: Ours | null): Measure | null {
  const label = it.serving_label, size = +(it.serving_size ?? 0); if (!label || !size || !LABELS.has(label)) return null;
  // The same word as the serving of the product ("glass"): only a measure when it is one of ours, else it is the serving from before.
  return label !== food?.serving_label || (size !== +(food.serving_size ?? 0) && measuresOf(food).some((m) => m.label === label && m.size === size)) ? { label, size } : null;
}
/** The product as it is now, in the amount (and the measure) of `last`. */
export function again(now: Item, last?: Item | null, food?: Ours | null): Item {
  if (!last || last.unit !== now.unit) return now;
  const m = measureIn(last, food); return { ...now, amount: last.amount, ...(m ? { serving_size: m.size, serving_label: m.label } : {}) };
}
