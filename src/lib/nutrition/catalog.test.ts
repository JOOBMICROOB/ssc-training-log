import { describe, expect, it } from "vitest";
import { asFood, Catalog, catalogDiff, catalogId, isCatalogId, prepareCatalog, readServing, wordsOf } from "./catalog";
import { isVerified } from "./foods";
import { eanCheckDigit } from "./ean";
import { memoryKv } from "./kv";
import { readXlsx } from "./xlsx";
import type { Sb } from "./store";

const HEAD = ["code", "product_name", "verificatie", "brands", "categorie", "serving_size", "energy-kcal_100g", "fat_100g", "saturated-fat_100g", "carbohydrates_100g", "sugars_100g", "fiber_100g", "proteins_100g", "salt_100g", "alternatieve_codes"];
let next = 100;
const ean = () => { const b = `54${String(next++).padStart(10, "0")}`; return b + eanCheckDigit(b); };
/** name, brand, [kcal, fat, carbs, sugars, protein] */
const line = (name: string, brand: string, v: number[], over: Partial<Record<string, string>> = {}) => { const o: Record<string, string> = { code: ean(), product_name: name, brands: brand, categorie: "Frisdranken", "energy-kcal_100g": `${v[0]}`, fat_100g: `${v[1]}`, carbohydrates_100g: `${v[2]}`, sugars_100g: `${v[3]}`, proteins_100g: `${v[4]}`, ...over } as Record<string, string>; return HEAD.map((h) => o[h] ?? ""); };
const names = (rows: string[][]) => prepareCatalog([HEAD, ...rows]).rows.map((r) => `${r.name} (${r.codes.length})`).sort();
const COLA = [42, 0, 10.6, 10.6, 0], ZERO = [0.3, 0, 0, 0, 0], JAR = { categorie: "Zoet broodbeleg" };

describe("one product with all its barcodes", () => {
  it("a can, a bottle and a Christmas can are the same cola", () => {
    expect(names([line("Coca-Cola Original", "Coca-Cola", COLA, { alternatieve_codes: `${ean()}, ${ean()}` }), line("Coca-Cola blik 330 ml", "Coca-Cola", COLA), line("Coca-Cola kerst editie", "Coca-Cola", COLA), line("Coca-Cola fles 1,5 l", "The Coca-Cola Company", COLA)])).toEqual(["Coca-Cola Original (6)"]);
  });
  it("Zero under all its names is one product, never together with cola, light or another flavour", () => {
    expect(names([line("Coca-Cola", "Coca-Cola", COLA), line("Coca-Cola Zero", "Coca-Cola", ZERO, { alternatieve_codes: ean() }), line("Coke Zero", "Coca-Cola", ZERO), line("Coca-Cola zéro sucres", "Coca-Cola, Coke ZERO", ZERO), line("Coca-Cola Zero Sugar", "COCA-COLA SERVICES SA/NV", ZERO),
      line("Coca-Cola Light", "Coca-Cola", ZERO), line("Coca-Cola Zero cafeïnevrij", "Coca-Cola", ZERO), line("Coca-Cola Sans sucre sans caféine", "Coca-Cola", ZERO), line("Cherry Coke", "Coca-Cola", COLA), line("Coca-Cola Zero Cherry", "Coca-Cola", ZERO), line("Coca-Cola Energy", "Coca-Cola", COLA)]))
      .toEqual(["Cherry Coke (1)", "Coca-Cola (1)", "Coca-Cola Energy (1)", "Coca-Cola Light (1)", "Coca-Cola Zero (5)", "Coca-Cola Zero Cherry (1)", "Coca-Cola Zero cafeïnevrij (2)"]);
  });
  it("every jar of Nutella is Nutella; the biscuits and the plant-based one are not", () => {
    const N = [539, 30.9, 57.5, 56.3, 6.3];
    expect(names([line("Nutella", "Ferrero, Nutella", N, { ...JAR, alternatieve_codes: ean() }), line("Hazelnootpasta met cacao", "Ferrero, Nutella", N, JAR), line("Pâte à tartiner aux noisettes et au cacao", "Nutella, Ferrero", [546, 31.6, 57.6, 56.8, 6], JAR), line("Hazelnut spread with cocoa", "Nutella", N, JAR),
      line("Nutella Biscuits", "Nutella, Ferrero", [515, 24.8, 62, 35.8, 7.9], JAR), line("Nutella Plant-Based", "Ferrero", [534, 31.8, 53, 45.4, 6.8], JAR)])).toEqual(["Nutella (5)", "Nutella Biscuits (1)", "Nutella Plant-Based (1)"]);
  });
  it("the same name of another brand, or with other values, stays apart and is on the list to check", () => {
    const p = prepareCatalog([HEAD, line("Cornetto", "Gelatelli", [278, 13, 36, 25, 3.8]), line("Cornetto", "Boni", [281, 13, 36, 25, 3.5]), line("Aioli", "Jumbo", [740, 80, 3, 2.1, 1]), line("Jumbo Aioli", "Jumbo", [350, 35, 8, 3, 1])]);
    expect(p.rows).toHaveLength(4); expect(p.doubt).toHaveLength(1); expect(p.joined).toHaveLength(0);
  });
  it("other flavours with the same values stay apart, the same flavour in two languages doesn't", () => {
    const E = [45, 0, 11, 11, 0];
    expect(names([line("Red Bull Energy Drink", "Red Bull", E), line("Red Bull", "Red Bull", E), line("The Cherry Edition", "Red Bull", E), line("Red Bull Summer Edition", "Red Bull", E), line("Ice Tea Peach", "Lipton", [19, 0, 4.5, 4.5, 0]), line("Lipton Ice Tea saveur pêche", "Lipton", [19, 0, 4.4, 4.3, 0]), line("Lipton Ice Tea Lemon", "Lipton", [19, 0, 4.5, 4.5, 0])]))
      .toEqual(["Ice Tea Peach (2)", "Lipton Ice Tea Lemon (1)", "Red Bull (2)", "Red Bull Summer Edition (1)", "The Cherry Edition (1)"]);
  });
  it("no added sugar is not the same as sugar free", () => { expect(names([line("Cola zonder suiker", "Huis", ZERO), line("Cola zonder toegevoegde suikers", "Huis", ZERO)])).toHaveLength(2); });
  it("a flavour without sugar says so next to the one with sugar", () => { expect(names([line("Coca-Cola Vanilla", "Coca-Cola", [45, 0, 11, 11, 0]), line("Coca-Cola Vanilla", "Coca-Cola", [1, 0, 0, 0, 0])])).toEqual(["Coca-Cola Vanilla (1)", "Coca-Cola Vanilla (no sugar) (1)"]); });
});

describe("the sheet", () => {
  it("leaves out what can't be right, and one barcode is never in two products", () => {
    const c = ean(), p = prepareCatalog([HEAD, line("Goed", "A", COLA, { code: c }), line("Dubbel", "B", COLA, { code: c }), line("Geen code", "C", COLA, { code: "123" }), line("Te veel", "D", [2000, 0, 0, 0, 0]), line("Boven 100", "E", [500, 120, 0, 0, 0])]);
    expect(p.rows.map((r) => r.name)).toEqual(["Goed"]); expect(p.skipped.map((s) => s.line)).toEqual([3, 4, 5, 6]);
    expect(prepareCatalog([["a", "b"], ["1", "2"]]).problem).toMatch(/no column for code/);
  });
  it("only sends what changed", () => {
    const a = line("Een", "A", COLA), b = line("Twee", "B", COLA), c = line("Drie", "C", COLA), was = Object.fromEntries(prepareCatalog([HEAD, a, b]).rows.map((r) => [r.id, r.hash]));
    const b2 = [...b]; b2[HEAD.indexOf("energy-kcal_100g")] = "40"; const d = catalogDiff(prepareCatalog([HEAD, b2, c]).rows, was);
    expect([d.fresh.map((r) => r.name), d.changed.map((r) => r.name), d.gone]).toEqual([["Drie"], ["Twee"], [catalogId(a[0])]]);
  });
  it("reads a serving", () => {
    expect([readServing("1 portion (150 g)"), readServing("25 cl"), readServing("1 slice (8 g)"), readServing("250"), readServing("0.2 g")]).toEqual([{ size: 150, unit: "g", label: "serving" }, { size: 250, unit: "ml", label: "serving" }, { size: 8, unit: "g", label: "slice" }, null, null]);
  });
  it("a whole jar is not a serving, a pizza is", () => {
    const jar = [539, 31, 57, 56, 6], r = prepareCatalog([HEAD, line("Pasta", "A", jar, { ...JAR, serving_size: "350 g" }), line("Pasta klein", "A", jar, { ...JAR, serving_size: "15 g" }), line("Pizza", "B", [240, 9, 30, 3, 10], { categorie: "Pizza en hartige taart", serving_size: "1 pizza (345 g)" })]).rows;
    expect(r.map((x) => x.serving_size)).toEqual([null, 15, 345]);
  });
  it("opens an Excel file and takes the right sheet", async () => {
    const f: [string, string][] = [["xl/workbook.xml", '<workbook><sheets><sheet name="Info" sheetId="1" r:id="rId1"/><sheet name="Producten" sheetId="2" r:id="rId2"/></sheets></workbook>'], ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'],
      ["xl/sharedStrings.xml", "<sst><si><t>code</t></si><si><r><t>M&amp;M</t></r><r><t>&#39;s é</t></r></si></sst>"], ["xl/worksheets/sheet1.xml", "<worksheet/>"], ["xl/worksheets/sheet2.xml", '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>x</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="1"/><c r="C2"><v>4.5</v></c></row></sheetData></worksheet>']];
    const e = new TextEncoder(), parts: Uint8Array[] = [], dir: Uint8Array[] = []; let at = 0;
    for (const [n, t] of f) { const name = e.encode(n), data = e.encode(t), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46)); h.setUint32(0, 0x04034b50, true); h.setUint16(26, name.length, true); d.setUint32(0, 0x02014b50, true); d.setUint32(20, data.length, true); d.setUint16(28, name.length, true); d.setUint32(42, at, true); parts.push(new Uint8Array(h.buffer), name, data); dir.push(new Uint8Array(d.buffer), name); at += 30 + name.length + data.length; }
    const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(10, f.length, true); end.setUint32(16, at, true);
    expect(await readXlsx(await new Blob([...parts, ...dir, new Uint8Array(end.buffer)] as BlobPart[]).arrayBuffer(), /^producten$/i)).toEqual([["code", "", "x"], ["M&M's é", "", "4.5"]]);
  });
});

describe("on the phone", () => {
  const row = { ...prepareCatalog([HEAD, line("Skyr", "Merk", [62, 0, 4, 4, 11], { verificatie: "Geverifieerd", categorie: "Melk en yoghurt" })]).rows[0] };
  const cloud = (answer: unknown, error: unknown = null) => { const asked: string[] = []; return { asked, sb: { rpc: async (f: string) => { asked.push(f); return { data: answer, error }; } } as unknown as Sb }; };
  it("a product from the list is an ordinary food, with the tick only when the sheet says so", () => {
    expect(isVerified(asFood(row))).toBe(true); expect(isVerified(asFood({ ...row, verified: false }))).toBe(false); expect(isCatalogId(row.id)).toBe(true); expect(asFood(row).category).toBe("Dairy & eggs");
  });
  it("what was picked works without internet, also after closing the app", async () => {
    const kv = memoryKv(), a = new Catalog(cloud([row]).sb, kv), f = (await a.scan(row.codes[0])) as ReturnType<typeof asFood>; a.keep(f);
    const off = cloud(null, { message: "Failed to fetch" }), b = new Catalog(off.sb, kv); await b.open();
    expect(await b.scan(row.codes[0])).toMatchObject({ name: "Skyr" }); expect(off.asked).toEqual([]);
    expect(await b.scan(ean())).toBe("offline"); expect(await b.find("skyr")).toBeNull();
  });
  it("a database without the list (0033) simply has no hits", async () => { expect(await new Catalog(cloud(null, { message: "x", code: "PGRST202" }).sb, memoryKv()).find("skyr")).toEqual([]); });
  it("asks for the Dutch word and the English one", () => { const w = wordsOf("kwark alpro"); expect(w[0][0]).toBe("kwark"); expect(w[0]).toContain("quark"); expect(w[1]).toEqual(["alpro"]); });
});
