import { plain } from "./foodWords";

/**
 * One product, all its barcodes: a can, a bottle, a big jar and the Christmas edition are the same product. Zero, light,
 * another flavour or another recipe never are. Two rows are only the same when the brand AND the name AND the values agree;
 * what looks alike but doesn't pass goes to a list to check (`doubt`), never together by itself.
 */
export type CatalogRow = {
  codes: string[]; name: string; brand: string; category: string; unit: "g" | "ml"; serving_size: number | null; serving_label: string;
  kcal: number; protein: number; carbs: number; fat: number; sat_fat: number | null; sugars: number | null; fiber: number | null; salt: number | null; verified: boolean;
};

/** The same thing in Dutch, French, German and English. Longest first; what stands in capitals is a variant and always counts. */
const SAME: [RegExp, string][] = ([
  ["(zonder|sans|no|ohne) (toegevoegde?|added) suikers?|sans sucres? ajoutes?|no added sugars?|ohne zuckerzusatz|(zonder|no) (toegevoegde?|added) (suikers?|sugars?)", "NOADDED"],
  ["(zero|no|sans|zonder|ohne) (caffeine?|cafeine|koffein)|(caffeine?|cafeine|koffein) ?(free|vrij|frei|vrije)|decaf\\w*|cafeinevrije?|sans cafeine", "NOCAF"],
  ["(zero|zeros?|no|sans|zonder|ohne|0) (sugars?|sucres?|suikers?|zucker)|(sugar|suiker|zucker) ?(free|vrij|vrije|frei)|sugarfree|suikervrije?|zuckerfrei|zero (calories?|kcal)|zeros?", "ZERO"],
  ["light|leger|lite", "LIGHT"],
  ["citron vert|limoen(en)?|limes?|limette", "lime"], ["citroen(en)?|citrons?|lemons?|zitrone", "lemon"], ["cerises?|kers(en)?|cherry|cherries|kirsche?n?", "cherry"], ["vanille|vanilla", "vanilla"],
  ["fraises?|aardbei(en)?|strawberr(y|ies)|erdbeere?n?", "strawberry"], ["framboises?|frambozen|framboos|raspberr(y|ies)|himbeere?n?", "raspberry"], ["myrtilles?|bosbes(sen)?|blueberr(y|ies)", "blueberry"],
  ["peches?|perziken?|peach(es)?|pfirsich", "peach"], ["oranges?|sinaasappels?|orangen?", "orange"], ["pommes? de terre|aardappel(en|tjes)?|kartoffeln?|potato(es)?", "potato"], ["pommes?|appels?|apples?|apfel", "apple"], ["poires?|peer|peren|pears?", "pear"],
  ["mangue|mango", "mango"], ["ananas|pineapple", "pineapple"], ["bananes?|bana(an|nen)|bananas?", "banana"], ["noix de coco|kokos(noot)?|coconut", "coconut"],
  ["chocolat au lait|melkchocolade?|milk chocolate|vollmilch", "milkchoc"], ["chocolat noir|pure chocolade?|dark chocolate|zartbitter", "darkchoc"], ["chocolat blanc|witte chocolade?|white chocolate", "whitechoc"], ["chocolat|chocolade?|chocolate|schokolade", "chocolate"],
  ["noisettes?|hazelnoten|hazelnoot|hazelnuts?|haselnuss?", "hazelnut"], ["amandes?|amandelen|amandel|almonds?", "almond"], ["cacahuetes?|pinda s|pindas?|peanuts?", "peanut"], ["poulet|kip|chicken", "chicken"], ["fromage|kaas|cheese", "cheese"], ["jambon|ham", "ham"], ["miel|honing|honey", "honey"],
  // Packaging, editions for a holiday, and words that say nothing about what is in it.
  ["(limited|special|kerst|christmas|xmas|noel|pasen|paas|easter) ?(edition|editie)|edition (limitee|noel)|kerst(mis)?|christmas|xmas|noel", " "],
  ["blik(je|jes|ken)?|cans?|canettes?|fles(je|jes)?|flessen|bottles?|bouteilles?|petfles|pet|potje|multipack|megapack|family ?pack|\\d+ ?(x|stuks|pack|pieces|st)", " "],
  ["\\d+ (\\d+ )?(ml|cl|l|liter|litre|g|gr|gram|kg)", " "], ["(gout|smaak|taste|flavou?r|saveur|geschmack)( original| van)?|(original|origineel|originale?|classic|classique|regular)( taste| smaak| gout)?", " "],
  ["(the|de|het|een|le|la|les|l|d|du|des|aux?|a|et|en|and|und|met|mit|with|van|of|di|al|alla|s|n)", " "],
] as [string, string][]).map(([a, b]) => [new RegExp(`(?<= )(${a})(?= )`, "g"), b]);
/** Brands of which the plain description IS the product itself: a jar that is only called "hazelnut spread with cocoa". */
const ITSELF: Record<string, RegExp> = {
  nutella: /(?<= )(hazelnootpasta|pate|tartiner|spread|hazelnut|cacao|cocoa|kakao|hazelnootspread)(?= )/g,
  "red bull": /(?<= )(energy|drink|energiedrank|energydrink|boisson|energisante)(?= )/g,
  monster: /(?<= )(energy|drink|energiedrank|energydrink|boisson|energisante)(?= )/g,
  "coca cola": /(?<= )(cola|soft|drink|frisdrank|boisson|gazeuse|soda|rafraichissante)(?= )/g,
};
const ALIAS: Record<string, string> = { coke: "coca cola", coca: "coca cola", "coke zero": "coca cola", "coca cola light": "coca cola", "coca cola zero": "coca cola", cocacola: "coca cola", "monster energy": "monster", "monster energy company": "monster", "nutella go": "nutella", "nutella biscuits": "nutella", "nutella b ready": "nutella", redbull: "red bull" };
const LEGAL = /(?<= )(the|company|companies|co|services?|sa|nv|bv|gmbh|ag|srl|spa|ltd|inc|llc|plc|kg|europacific|european|partners?|international|group|groupe|belgium|nederland|netherlands|belgique|deutschland|france|de|be|lux)(?= )/g;
const swap = (s: string) => { let t = ` ${s} `; for (const [re, to] of SAME) t = t.replace(re, to); return t.replace(/ +/g, " "); };
export function brandsOf(brand: string): string[] {
  const out = new Set<string>();
  for (const b of brand.split(",")) { const p = plain(b).trim(); if (!p) continue; const s = (` ${p} `).replace(LEGAL, " ").replace(/ +/g, " ").trim() || p; out.add(ALIAS[s] ?? (/^coca cola/.test(s) ? "coca cola" : s)); }
  return [...out];
}
const near = (a: CatalogRow, b: CatalogRow) => {
  const ok = (x: number | null, y: number | null, floor: number) => x == null || y == null || Math.abs(x - y) <= Math.max(floor, 0.1 * Math.max(x, y));
  return ok(a.kcal, b.kcal, 5) && ok(a.protein, b.protein, 0.6) && ok(a.carbs, b.carbs, 0.6) && ok(a.fat, b.fat, 0.6) && ok(a.sugars, b.sugars, 0.8) && ok(a.sat_fat, b.sat_fat, 0.6) && ok(a.salt, b.salt, 0.25);
};
const best = (a: CatalogRow, b: CatalogRow) => +b.verified - +a.verified || b.codes.length - a.codes.length || a.name.length - b.name.length || (a.codes[0] < b.codes[0] ? -1 : 1);

export type Merged = { products: CatalogRow[]; joined: CatalogRow[][]; doubt: CatalogRow[][] };
export function mergeCatalog(rows: CatalogRow[]): Merged {
  // A brand that stands beside many others is the company behind them (Coca-Cola on Fanta): then the other one says what it is.
  const beside = new Map<string, Set<string>>(), size = new Map<string, number>(), lists = rows.map((r) => brandsOf(r.brand));
  for (const l of lists) for (const b of l) { size.set(b, (size.get(b) ?? 0) + 1); const s = beside.get(b) ?? beside.set(b, new Set()).get(b)!; for (const o of l) if (o !== b) s.add(o); }
  const parts = new Map<string, number[]>();
  rows.forEach((r, i) => {
    const name = ` ${plain(r.name)} `.replace(/^ (coke|coca)(?! cola)(?= )/, " coca cola"), words = name.trim().split(" ");
    const own = lists[i].filter((b) => (beside.get(b)?.size ?? 0) < 8 || b === "nutella");
    // The brand the name starts with, when the list beside it is empty or only names the company behind it ("Fanta orange", Coca-Cola).
    let first = ""; for (let n = Math.min(3, words.length); n && !first; n--) { const w = words.slice(0, n).join(" "), b = ALIAS[w] ?? w; if (lists[i].includes(b) || (!own.length && (size.get(b) ?? 0) >= 4)) first = b; }
    const mine = first ? [first] : own.length ? own : lists[i];
    let t = name; for (const b of [...new Set([...mine, ...lists[i]])]) t = t.replaceAll(` ${b} `, " ");
    t = swap(t); for (const b of mine) if (ITSELF[b]) t = t.replace(ITSELF[b], " ");
    const key = [...new Set(t.trim().split(/ +/).filter(Boolean))].sort().join(" ");
    for (const b of mine) { const k = `${b}|${key}`; const l = parts.get(k); if (l) l.push(i); else parts.set(k, [i]); }
  });
  const root = rows.map((_, i) => i), find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]))), doubt: CatalogRow[][] = [];
  for (const l of parts.values()) {
    if (l.length < 2) continue;
    const heads: number[] = [];
    // Held next to the best one of the group, not next to each other: ten small steps must not become one big one.
    for (const i of [...l].sort((a, b) => best(rows[a], rows[b]))) { const h = heads.find((x) => near(rows[x], rows[i])); if (h === undefined) heads.push(i); else if (find(h) !== find(i)) root[find(i)] = find(h); }
    if (heads.length > 1) doubt.push(heads.map((i) => rows[i]));
  }
  const groups = new Map<number, CatalogRow[]>(); rows.forEach((r, i) => { const k = find(i), g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); });
  const joined: CatalogRow[][] = [], products = [...groups.values()].map((g) => {
    if (g.length === 1) return g[0];
    g.sort(best); joined.push(g);
    const codes = [...new Set(g.flatMap((r) => r.codes))], size = g.find((r) => r.serving_size);
    return { ...g[0], codes, brand: g[0].brand || (g.find((r) => r.brand)?.brand ?? ""), ...(g[0].serving_size || !size ? {} : { serving_size: size.serving_size, serving_label: size.serving_label, unit: size.unit }) };
  });
  return { products, joined, doubt };
}
