import { T } from "../i18n";
import { macroKcal, parseNum, uid } from "./calc";
import { eanProblem, normalizeEan } from "./ean";
import { fits, partsOf, plain } from "./foodWords";
import type { Food } from "./types";

/** The food database: checking a product, finding doubles, CSV in and out. */
export type FoodDraft = Omit<Food, "client_at" | "updated_at" | "owner">;
export const CATEGORIES = ["Bread & cereals", "Dairy & eggs", "Drinks", "Fats & oils", "Fish", "Fruit", "Legumes & nuts", "Meat & poultry", "Pasta, rice & potatoes", "Ready meals", "Sauces & spreads", "Snacks & sweets", "Supplements", "Vegetables", "Other"];
export const emptyFood = (): FoodDraft => ({
  id: uid(), name: "", brand: "", barcode: null, other_barcodes: [], category: "", image: null, unit: "g", package_size: null, package_label: "",
  serving_size: null, serving_label: "", kcal: NaN, protein: NaN, carbs: NaN, fat: NaN, sat_fat: null, sugars: null, fiber: null, salt: null,
  micros: {}, source: "", is_test: false, archived: false,
});

/**
 * Verified = a coach held the values next to the label. It is written in `source`, where the list of products already had it
 * ("Open Food Facts, checked against the label"); nothing gets it by itself, and what an athlete typed in never has it.
 */
const CHECKED = "checked against the label";
export const isVerified = (f?: Pick<Food, "source" | "is_test"> & { owner?: string | null } | null) => !!f && !f.owner && !f.is_test && (f.source === CHECKED || f.source.endsWith(`, ${CHECKED}`));
export function withVerified(source: string, on: boolean): string {
  const base = source.split(", ").filter((x) => x !== CHECKED && x !== `not ${CHECKED}`).join(", ");
  return on ? [base.slice(0, 118 - CHECKED.length), CHECKED].filter(Boolean).join(", ") : base;
}

/** Things that must be right before a product can be saved. */
export function foodErrors(f: FoodDraft): string[] {
  const out: string[] = [];
  if (!f.name.trim()) out.push(T("Give the product a name."));
  for (const [k, label, max] of [["kcal", T("Calories"), 950], ["protein", T("Protein"), 100], ["carbs", T("Carbs"), 100], ["fat", T("Fat"), 100]] as const) {
    if (!Number.isFinite(f[k])) out.push(T`${label} per 100 ${f.unit} is missing.`);
    else if (f[k] < 0 || f[k] > max) out.push(T`${label} per 100 ${f.unit} has to be between 0 and ${max}.`);
  }
  if (f.protein + f.carbs + f.fat > 105) out.push(T`Protein, carbs and fat add up to more than 100 ${f.unit}.`);
  for (const [k, label] of [["sat_fat", T("Saturated fat")], ["sugars", T("Sugar")], ["fiber", T("Fiber")], ["salt", T("Salt")]] as const) if (f[k] != null && (!(f[k]! >= 0) || f[k]! > 100)) out.push(T`${label} has to be between 0 and 100.`);
  for (const [k, label] of [["package_size", T("Pack size")], ["serving_size", T("Serving size")]] as const) if (f[k] != null && !(f[k]! > 0)) out.push(T`${label} has to be more than 0.`);
  if (f.barcode && !normalizeEan(f.barcode)) out.push(T`Barcode: ${eanProblem(f.barcode) ?? T("not right.")}`);
  for (const c of f.other_barcodes ?? []) if (!normalizeEan(c)) out.push(T`Other barcode ${c}: ${eanProblem(c) ?? T("not right.")}`);
  return out;
}
/** Things that look odd but can be true. */
export function foodWarnings(f: FoodDraft): string[] {
  if (![f.kcal, f.protein, f.carbs, f.fat].every(Number.isFinite)) return [];
  const out: string[] = [], calc = macroKcal(f);
  if (f.kcal > calc * 3 && f.kcal > 60 && calc > 0) out.push(T("The calories look like kJ. Use the kcal number on the label."));
  else if (Math.abs(f.kcal - calc) > Math.max(25, f.kcal * 0.2)) out.push(T`The macros add up to about ${Math.round(calc)} kcal, the label says ${Math.round(f.kcal)}. Check the numbers. Alcohol and sweeteners can explain it.`);
  if ((f.sat_fat ?? 0) > f.fat + 0.1) out.push(T("Saturated fat is higher than total fat."));
  if ((f.sugars ?? 0) > f.carbs + 0.1) out.push(T("Sugar is higher than total carbs."));
  return out;
}

export const foodKey = (f: Pick<Food, "name" | "brand">) => `${plain(f.name).split(" ").sort().join(" ")}|${plain(f.brand)}`;
/** One product, many barcodes: a can, a large bottle and a Christmas edition are the same product. */
export const codesOf = (f: Pick<Food, "barcode" | "other_barcodes">) => [...(f.barcode ? [f.barcode] : []), ...(f.other_barcodes ?? [])];
export const splitCodes = (s: string) => s.split(/[\s,;]+/).filter(Boolean);
/** `f` with these barcodes added to it. */
export function withCodes<T extends Pick<Food, "barcode" | "other_barcodes">>(f: T, codes: string[]): T {
  const all = [...new Set([...codesOf(f), ...codes].map((c) => normalizeEan(c.length === 14 && c[0] === "0" ? c.slice(1) : c)).filter((c): c is string => !!c))];
  return { ...f, barcode: all[0] ?? null, other_barcodes: all.slice(1) };
}
/** The same product already in the list: same barcode, or same name and brand. */
export function findDouble(f: Pick<Food, "id" | "name" | "brand" | "barcode" | "other_barcodes">, list: Food[]): { food: Food; by: "barcode" | "name" } | null {
  const active = list.filter((x) => !x.archived && x.id !== f.id), codes = new Set(codesOf(f).map((c) => normalizeEan(c)).filter(Boolean));
  const same = codes.size ? active.find((x) => codesOf(x).some((c) => codes.has(c))) : undefined;
  if (same) return { food: same, by: "barcode" };
  const k = foodKey(f), named = active.find((x) => foodKey(x) === k);
  return named ? { food: named, by: "name" } : null;
}

/** Best match first: every typed word has to be there, or its English name (foodWords.ts); the start of the name wins. */
export function searchFoods(list: Food[], q: string, boost: Map<string, number> = new Map(), limit = 40): Food[] {
  const words = plain(q).split(" ").filter(Boolean), parts = partsOf(q);
  if (!words.length) return [];
  const scored: [number, Food][] = [];
  for (const f of list) {
    if (f.archived) continue;
    const name = plain(f.name), all = `${name} ${plain(f.brand)}`;
    const how = parts.map((p) => fits(all, p));
    if (how.includes(0)) continue;
    // By its English name: "kwark" starts with Quark, just like "quark" does.
    const first = how[0] === 1 ? parts[0].english.some((e) => ` ${name} `.startsWith(` ${e.join(" ")}`)) : name.startsWith(words[0]), same = how.includes(1) ? parts.length === 1 && parts[0].english.some((e) => name === e.join(" ")) : name === words.join(" ");
    scored.push([(same ? 60 : 0) + (first ? 40 : 0) + (parts.every((p, i) => how[i] === 1 || p.typed.every((w) => ` ${all}`.includes(` ${w}`))) ? 20 : 0) + Math.min(30, (boost.get(f.id) ?? 0) * 6) + (f.owner ? 5 : 0) - name.length / 20, f]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map(([, f]) => f);
}

/* ------------------------------------------------------------------------------ CSV --- */
const COLUMNS: [keyof FoodDraft, string[]][] = [
  ["id", ["id"]], ["name", ["name", "product", "productnaam", "naam", "product name"]], ["brand", ["brand", "merk", "brands"]], ["barcode", ["barcode", "ean", "code", "gtin"]], ["other_barcodes", ["other_barcodes", "other barcodes", "andere barcodes", "alternatieve_codes", "alternatieve codes", "alternatieve barcodes"]],
  ["category", ["category", "categorie", "productcategorie"]], ["unit", ["unit", "eenheid"]],
  ["package_size", ["package_size", "pack size", "verpakkingsgrootte", "inhoud"]], ["package_label", ["package_label", "pack", "verpakking", "verpakkingseenheid"]],
  ["serving_size", ["serving_size", "serving size", "portie", "portiegrootte"]], ["serving_label", ["serving_label", "serving", "portienaam"]],
  ["kcal", ["kcal", "calories", "calorieen", "energie kcal", "energy kcal"]], ["protein", ["protein", "eiwit", "eiwitten", "proteins"]],
  ["carbs", ["carbs", "carbohydrates", "koolhydraten"]], ["fat", ["fat", "vet", "vetten"]], ["sat_fat", ["sat_fat", "saturated fat", "verzadigd", "verzadigde vetten", "verzadigd vet"]],
  ["sugars", ["sugars", "sugar", "suikers", "suiker"]], ["fiber", ["fiber", "fibre", "vezels", "vezel"]], ["salt", ["salt", "zout"]], ["image", ["image", "afbeelding"]],
  ["source", ["source", "bron"]], ["archived", ["archived", "gearchiveerd"]],
];
const NUMBERS = new Set<keyof FoodDraft>(["package_size", "serving_size", "kcal", "protein", "carbs", "fat", "sat_fat", "sugars", "fiber", "salt"]);

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, ""), head = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].map((c) => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export type ImportRow = { line: number; food: FoodDraft; errors: string[]; warnings: string[]; double: { food: Food; by: "barcode" | "name" } | null };
/** Read a CSV (Dutch or English headers, comma or point decimals) into checked products. */
export function readFoods(text: string, existing: Food[]): { rows: ImportRow[]; problem: string | null } {
  const [head, ...lines] = parseCsv(text);
  if (!head) return { rows: [], problem: "This file is empty." };
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\(.*?\)|per 100.*$/g, "").replace(/\s+/g, " ").trim();
  const at = new Map<keyof FoodDraft, number>();
  head.forEach((h, i) => { const c = COLUMNS.find(([, names]) => names.includes(norm(h))); if (c && !at.has(c[0])) at.set(c[0], i); });
  const missing = (["name", "kcal", "protein", "carbs", "fat"] as const).filter((k) => !at.has(k));
  if (missing.length) return { rows: [], problem: `These columns are missing: ${missing.join(", ")}.` };
  const codes = new Map<string, number>();
  const read = lines.map((cells, i): ImportRow => {
    const f = emptyFood(), errors: string[] = [], line = i + 2;
    for (const [k, col] of at) {
      const v = (cells[col] ?? "").trim();
      if (!v) continue;
      if (NUMBERS.has(k)) { const n = parseNum(v.replace(/\s*(g|ml|kcal)$/i, "")); if (n == null) errors.push(`"${v}" isn't a number (${k}).`); else (f as Record<string, unknown>)[k] = n; }
      else if (k === "unit") f.unit = /^m/i.test(v) ? "ml" : "g";
      else if (k === "other_barcodes") f.other_barcodes = splitCodes(v);
      else if (k === "archived") f.archived = /^(true|1|yes|ja)$/i.test(v);
      else if (k === "id") { if (/^[0-9a-f-]{36}$/i.test(v)) f.id = v.toLowerCase(); }
      else (f as Record<string, unknown>)[k] = v;
    }
    f.other_barcodes = codesOf(withCodes({ barcode: null, other_barcodes: [] }, f.other_barcodes ?? [])); // shop codes and the like are left out
    errors.push(...foodErrors(f));
    if (f.barcode) f.barcode = normalizeEan(f.barcode) ?? f.barcode;
    if (f.barcode && codes.has(f.barcode)) errors.push(`Same barcode as line ${codes.get(f.barcode)}.`);
    else if (f.barcode) codes.set(f.barcode, line);
    const known = existing.find((x) => x.id === f.id);
    return { line, food: f, errors, warnings: errors.length ? [] : foodWarnings(f), double: known ? { food: known, by: "name" } : findDouble(f, existing) };
  });
  // A barcode belongs to one product: the main one first, then whoever is first in the list.
  const taken = new Map(existing.filter((x) => !x.archived).flatMap((x) => codesOf(x).map((c) => [c, x.id] as const)));
  const rows = read.map((r) => {
    if (r.errors.length) return r;
    const me = r.double?.food.id ?? r.food.id, free = r.food.other_barcodes!.filter((c) => c !== r.food.barcode && !codes.has(c) && (taken.get(c) ?? me) === me);
    free.forEach((c) => taken.set(c, me));
    return { ...r, food: withCodes({ ...r.food, other_barcodes: free }, r.double ? codesOf(r.double.food).filter((c) => (codes.get(c) ?? r.line) === r.line) : []) }; // what was known stays known
  });
  return { rows, problem: null };
}
/** Opens straight in Excel (Belgian settings: semicolons and decimal commas), and reads back in here. */
export function writeFoods(list: Food[]): string {
  const keys = COLUMNS.map(([k]) => k).filter((k) => k !== "image");
  // A cell that starts like a formula is written as plain text, so a spreadsheet never runs it.
  const cell = (v: unknown) => { const s = v == null ? "" : Array.isArray(v) ? v.join(" ") : typeof v === "number" ? String(v).replace(".", ",") : String(v).replace(/^(?=[=+@-])/, "'"); return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return `\uFEFF${[keys.join(";"), ...list.map((f) => keys.map((k) => cell(NUMBERS.has(k) && f[k] != null ? +f[k]! : f[k])).join(";"))].join("\r\n")}\r\n`;
}
