/** The big product list (0033): who may ask, who may fill, and our own products always win. Real migrations, in memory. */
import { readFileSync } from "node:fs";
import { asUser, openDb } from "./backend.mjs";
import { seed } from "./seed.mjs";

let db, id;
const as = (who, sql, args = []) => asUser(db, who ? id.get(who) : null, (tx) => tx.query(sql, args));
const P = (n, name, codes, over = {}) => ({ id: `ca7a1090-0000-4000-8000-${String(n).padStart(12, "0")}`, name, brand: "Merk", codes, category: "Drinks", unit: "ml", kcal: 42, protein: 0, carbs: 10, fat: 0, verified: false, hash: `h${n}`, search: `${name.toLowerCase()} merk`, ...over });
const put = (who, rows) => as(who, "select nutri_catalog_put($1::text::jsonb) as n", [JSON.stringify(rows)]);
const find = async (who, ...words) => (await as(who, "select name from nutri_catalog_find($1::text::jsonb)", [JSON.stringify(words)])).rows.map((r) => r.name);
const scan = async (who, code) => (await as(who, "select name from nutri_catalog_scan($1)", [code])).rows[0]?.name;
const refused = (p) => expect(p).rejects.toThrow();
const A = P(1, "Proefcola", ["5400000000010", "5400000000027"]), B = P(2, "Proefcola zero", ["5400000000034"], { kcal: 0.3 });
beforeAll(async () => { db = await openDb(); id = await seed(db); await put("HEAD", [A, B]); }, 60_000);
afterAll(() => db.close());

it("an athlete with Nutrition finds and scans, by any barcode of the product", async () => {
  expect(await find("LENA", ["proefcola"])).toEqual(["Proefcola", "Proefcola zero"]); expect(await find("LENA", ["proefcola"], ["zero"])).toEqual(["Proefcola zero"]); expect(await find("LENA", ["xx", "proefcola"], ["merk"])).toHaveLength(2);
  expect(await scan("LENA", "5400000000027")).toBe("Proefcola"); expect(await scan("LENA", "5400000000099")).toBeUndefined();
});
it("nobody else reads it, and nobody reads the table itself", async () => {
  await refused(find("TESS", ["proefcola"])); await refused(scan("TRAIN", "5400000000010")); await refused(find(null, ["proefcola"]));
  for (const who of ["LENA", "HEAD", null]) await refused(as(who, "select * from nutri_catalog"));
});
it("only a nutrition coach fills it", async () => {
  for (const who of ["LENA", "TRAIN", null]) { await refused(put(who, [A])); await refused(as(who, "select nutri_catalog_drop('[]')")); await refused(as(who, "select nutri_catalog_index()")); }
  expect((await put("NUTRI", [A])).rows[0].n).toBe(1);
  await refused(put("HEAD", [P(3, "Fout", ["5400000000041"], { kcal: 5000 })]));
});
it("strange typing is only text", async () => { expect(await find("LENA", ["' or 1=1 --"])).toEqual([]); expect(await find("LENA", ["%%%"])).toEqual([]); expect(await find("LENA", ["ab"])).toEqual([]); });
it("a product of our own wins from the big list", async () => {
  await as("HEAD", "insert into nutri_foods (owner, name, barcode, kcal, protein, carbs, fat, client_at) values (null, 'Onze proefcola', '5400000000027', 42, 0, 10, 0, 1)");
  expect(await find("LENA", ["proefcola"])).toEqual(["Proefcola zero"]);
});
it("what left the sheet is not found any more, but a favourite still opens; coming back works", async () => {
  await as("HEAD", "select nutri_catalog_drop($1::text::jsonb)", [JSON.stringify([B.id])]);
  expect(await find("LENA", ["proefcola"])).toEqual([]); expect((await as("LENA", "select name from nutri_catalog_get($1::text::jsonb)", [JSON.stringify([B.id])])).rows).toHaveLength(1);
  expect((await as("HEAD", "select nutri_catalog_index() as i")).rows[0].i).toEqual({ [A.id]: "h1" });
  await put("HEAD", [B]); expect(await find("LENA", ["zero"])).toEqual(["Proefcola zero"]);
});
it("running the migration again changes nothing", async () => { await db.exec(readFileSync(new URL("../supabase/migrations/0033_food_catalog.sql", import.meta.url), "utf8")); expect(await find("LENA", ["zero"])).toEqual(["Proefcola zero"]); });

/* 0034: what is scanned and found outside */
const OUT = { name: "Van buiten", brand: "Merk", category: "Drinks", unit: "ml", kcal: 42, protein: 0, carbs: 10, fat: 0, search: "van buiten merk" };
const learn = async (who, code, over = {}) => (await as(who, "select nutri_catalog_learn($1, $2::text::jsonb) as ok", [code, JSON.stringify({ ...OUT, ...over })])).rows[0].ok;
const C1 = "5449000000996", C2 = "3017624010701";
it("a scanned product is in the list for everyone, marked and never verified, whatever the phone says", async () => {
  expect(await learn("LENA", C1, { verified: true, hash: "h", id: A.id, codes: ["5400000000010"], gone: true })).toBe(true); expect(await scan("NUTRI", C1)).toBe("Van buiten"); expect(await find("LENA", ["buiten"])).toEqual(["Van buiten"]);
  const r = (await as("LENA", "select id, verified, hash, codes from nutri_catalog_scan($1)", [C1])).rows[0]; expect(r).toMatchObject({ verified: false, hash: "looked-up", codes: [C1], id: `ca7a1090-0000-4000-8000-${Number(C1).toString(16).padStart(12, "0")}` });
});
it("it never changes what is there: in the list, in our own products, or taken out of the sheet", async () => {
  expect(await learn("OSCAR", C1, { name: "Iets anders" })).toBe(false); expect(await scan("LENA", C1)).toBe("Van buiten"); expect(await learn("LENA", "5400000000027")).toBe(false);
  await put("HEAD", [P(Number(C2).toString(16), "Weg", [C2])]); const wid = `ca7a1090-0000-4000-8000-${Number(C2).toString(16).padStart(12, "0")}`; await as("HEAD", "select nutri_catalog_drop($1::text::jsonb)", [JSON.stringify([wid])]);
  expect(await learn("LENA", C2)).toBe(false); expect(await scan("LENA", C2)).toBeUndefined();
});
it("not for others, not without a real barcode, not with impossible values", async () => {
  for (const who of ["TESS", "TRAIN", null]) await refused(learn(who, "20692285"));
  for (const code of ["123", "5449000000997", "abc", "' or 1=1"]) await refused(learn("LENA", code));
  for (const over of [{ kcal: 5000 }, { protein: 60, carbs: 60 }, { fat: null }, { name: "" }, { name: null }]) await refused(learn("LENA", "20692285", over));
  for (const who of ["LENA", "HEAD", null]) await refused(as(who, "select * from nutri_catalog_added"));
});
it("the coaches see what came in, without who; at most 60 a day per person", async () => {
  expect((await as("NUTRI", "select * from nutri_catalog_recent()")).rows.map((r) => [r.name, "by" in r])).toEqual([["Van buiten", false]]); await refused(as("LENA", "select * from nutri_catalog_recent()"));
  const ean = (n) => { const b = `54${String(n).padStart(10, "0")}`; let s = 0; for (let i = 0; i < 12; i++) s += +b[11 - i] * (i % 2 ? 1 : 3); return b + ((10 - (s % 10)) % 10); };
  let yes = 0; for (let i = 0; i < 65; i++) if (await learn("LENA", ean(900 + i))) yes++; expect(yes).toBe(59); expect(await learn("OSCAR", ean(990))).toBe(true);
});
it("0034 twice changes nothing", async () => { await db.exec(readFileSync(new URL("../supabase/migrations/0034_catalog_lookups.sql", import.meta.url), "utf8")); expect(await scan("LENA", C1)).toBe("Van buiten"); });
