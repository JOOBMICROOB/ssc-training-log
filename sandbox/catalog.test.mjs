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
