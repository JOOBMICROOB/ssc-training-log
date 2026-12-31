import { describe, expect, it } from "vitest";
import { Catalog, catalogDiff, catalogId, isLookedUp, LOOKED, LOOKED_UP } from "./catalog";
import { memoryKv } from "./kv";
import { lookUp, readProduct, type Found } from "./lookup";
import { SharedFoods } from "./sharedFoods";
import type { Sb } from "./store";
import type { Food } from "./types";

const CODE = "5449000000996", N = (kcal: number | null, p: number, c: number, f: number, more = {}) => ({ "energy-kcal_100g": kcal, proteins_100g: p, carbohydrates_100g: c, fat_100g: f, ...more });
const food = (x: Found) => (x && x !== "away" && "food" in x ? x.food : null), half = (x: Found) => (x && x !== "away" && "half" in x ? x.half : null);
const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("a barcode that isn't in our lists", () => {
  it("becomes an ordinary food, never with the tick", () => {
    expect(food(readProduct({ product_name: "Skyr", product_name_nl: "Skyr natuur", brands: "Milbona,Lidl", serving_size: "150 g", categories_tags: ["en:dairies", "en:yogurts"], nutriments: N(62, 11, 4, 0.2, { sugars_100g: 4, salt_100g: 0.13 }) }, CODE)))
      .toMatchObject({ id: catalogId(CODE), name: "Skyr natuur", brand: "Milbona", barcode: CODE, kcal: 62, protein: 11, carbs: 4, fat: 0.2, sugars: 4, salt: 0.13, fiber: null, serving_size: 150, unit: "g", category: "Dairy & eggs", source: LOOKED });
  });
  it("a drink is in ml, only kJ is turned into kcal", () => { expect(food(readProduct({ product_name: "Cola", categories_tags: ["en:beverages"], nutriments: { ...N(null, 0, 10.6, 0), "energy-kj_100g": 180 } }, CODE))).toMatchObject({ unit: "ml", kcal: 43 }); });
  it("a missing value is never logged as 0: it only fills in the form", () => {
    const h = half(readProduct({ product_name: "Reep", nutriments: { "energy-kcal_100g": 400, proteins_100g: 30 } }, CODE)); expect(h).toMatchObject({ name: "Reep", barcode: CODE, kcal: 400, protein: 30 }); expect(h!.fat).toBeNaN();
    expect(half(readProduct({ brands: "Merk", nutriments: N(400, 30, 40, 12) }, CODE))).toMatchObject({ brand: "Merk", kcal: 400 });
  });
  it("values that can't be right are to be checked: kJ as kcal, more than 100 g", () => {
    expect(half(readProduct({ product_name: "Rijst", nutriments: N(1480, 7, 78, 1) }, CODE))).toBeTruthy(); expect(half(readProduct({ product_name: "Soep", nutriments: N(190, 1.5, 6, 1.5) }, CODE))).toBeTruthy(); expect(half(readProduct({ product_name: "X", nutriments: N(500, 60, 60, 10) }, CODE))).toBeTruthy();
  });
  it("beer and sugar-free sweets are odd, but right", () => {
    expect(food(readProduct({ product_name: "Pils", categories_tags: ["en:beverages", "en:beers"], nutriments: N(43, 0.5, 3.5, 0) }, CODE))).toBeTruthy(); expect(food(readProduct({ product_name: "Drop", nutriments: N(235, 0, 97, 0.2) }, CODE))).toBeTruthy();
  });
  it("nobody has it, or we can't know", async () => {
    expect(await lookUp(CODE, answer(404, { status: 0 }))).toBeNull(); expect(await lookUp(CODE, answer(200, { status: 0 }))).toBeNull(); expect(await lookUp(CODE, answer(503, {}))).toBe("away"); expect(await lookUp(CODE, answer(429, {}))).toBe("away");
    expect(await lookUp(CODE, (async (_: unknown, o: RequestInit) => new Promise((_r, no) => o.signal!.addEventListener("abort", () => no(new Error("stop"))))) as unknown as typeof fetch, 30)).toBe("away");
  });
});

describe("where a scan looks", () => {
  const FOUND = readProduct({ product_name: "Van buiten", nutriments: N(100, 10, 10, 2) }, CODE);
  const make = (rows: unknown, error: unknown = null, found: Found = FOUND) => { const asked: string[] = []; return { asked, c: new Catalog({ rpc: async () => ({ data: rows, error }) } as unknown as Sb, memoryKv(), async (x) => { asked.push(x); return found; }) }; };
  it("our list first, and only then outside", async () => {
    const own = make([{ ...food(FOUND)!, name: "Uit de lijst", codes: [CODE] }]); expect(await own.c.scan(CODE)).toMatchObject({ name: "Uit de lijst" }); expect(own.asked).toEqual([]);
    const out = make([]); expect(await out.c.scan(CODE)).toMatchObject({ name: "Van buiten" }); expect(out.asked).toEqual([CODE]);
    const off = make(null, { message: "Failed to fetch" }); expect(await off.c.scan(CODE)).toBe("offline"); expect(off.asked).toEqual([]);
  });
  it("says when it goes outside, and when there comes no answer", async () => {
    let n = 0; const said = () => { n++; }; await make([{ ...food(FOUND)!, codes: [CODE] }]).c.scan(CODE, said); expect(n).toBe(0);
    expect(await make([], null, "away").c.scan(CODE, said)).toBe("away"); expect(n).toBe(1);
  });
  it("what is found outside is saved for everyone, and says whether that worked", async () => {
    const asked: [string, Record<string, unknown>][] = [], c = (ok: boolean) => new Catalog({ rpc: async (f: string, a: Record<string, unknown>) => { asked.push([f, a]); return f === "nutri_catalog_learn" ? { data: ok || null, error: ok ? null : { message: "x", code: "PGRST202" } } : { data: [], error: null }; } } as unknown as Sb, memoryKv(), async () => FOUND);
    const a = c(true), b = c(false); await a.scan(CODE); expect(await a.learned.get(catalogId(CODE))).toBe(true); expect(asked.at(-1)).toMatchObject(["nutri_catalog_learn", { code: CODE, product: { name: "Van buiten", kcal: 100, search: "van buiten" } }]);
    await b.scan(CODE); expect(await b.learned.get(catalogId(CODE))).toBe(false);
  });
  it("a new sheet leaves what came in by scanning alone, until it has that barcode itself", () => {
    const now = { [catalogId(CODE)]: LOOKED_UP, [catalogId("3017624010701")]: "h" }, row = (codes: string[]) => ({ id: catalogId(codes[0]), codes, hash: "n" }) as never;
    expect(catalogDiff([row(["20692285"])], now).gone).toEqual([catalogId("3017624010701")]);
    expect(catalogDiff([row(["20692285", CODE])], now).gone).toContain(catalogId(CODE)); expect(catalogDiff([row([CODE])], now).changed).toHaveLength(1);
  });
  it("what nobody checked is not among the hits of a search", async () => {
    const r = { ...food(FOUND)!, codes: [CODE] }, c = new Catalog({ rpc: async () => ({ data: [{ ...r, name: "Uit de sheet", hash: "x" }, { ...r, hash: LOOKED_UP }], error: null }) } as unknown as Sb, memoryKv()); expect((await c.find("buiten"))!.map((f) => f.name)).toEqual(["Uit de sheet"]);
  });
  it("checked by a coach: the phone that scanned it shows ours from then on, under the same id", () => {
    const f = new SharedFoods({ rpc: async () => ({ data: [], error: null }) } as unknown as Sb, memoryKv()), x = food(FOUND)!; f.catalog.keep(x); expect(isLookedUp(f.get(x.id))).toBe(true);
    (f as unknown as { codes: Map<string, Food> }).codes.set(CODE, { ...x, id: "own", kcal: 111, source: "Open Food Facts, checked against the label" }); expect(f.get(x.id)).toMatchObject({ id: x.id, kcal: 111 }); expect(isLookedUp(f.get(x.id))).toBe(false);
  });
  it("half a product is kept for the form", async () => { const m = make([], null, { half: { name: "Half" } }); expect(await m.c.scan(CODE)).toBeNull(); expect(m.c.half.get(CODE)).toEqual({ name: "Half" }); });
  it("a favourite that was scanned on another phone comes back", async () => { const m = make([]); expect(await m.c.fetch([catalogId(CODE)])).toBe(true); expect(m.asked).toEqual([CODE]); expect(m.c.get(catalogId(CODE))).toMatchObject({ name: "Van buiten" }); });
});
