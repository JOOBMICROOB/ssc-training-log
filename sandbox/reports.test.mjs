/** "Values not right?" (0035): who may report, what a report may say, and that it never changes a product by itself. */
import { readFileSync } from "node:fs";
import { asUser, openDb } from "./backend.mjs";
import { seed } from "./seed.mjs";

let db, id, oats;
const as = (who, sql, args = []) => asUser(db, who ? id.get(who) : null, (tx) => tx.query(sql, args));
const report = (who, food, val, note = "") => as(who, "select nutri_report_food($1, $2::text::jsonb, $3)", [food, JSON.stringify(val), note]);
const open = async (who) => (await as(who, "select nutri_reports_open() as r")).rows[0].r;
const refused = (p) => expect(p).rejects.toThrow();
const BIG = { id: "ca7a1090-0000-4000-8000-000000000001", name: "Proefcola", brand: "Merk", codes: ["5400000000010"], category: "Drinks", unit: "ml", kcal: 42, protein: 0, carbs: 10, fat: 0, verified: false, hash: "h1", search: "proefcola merk" };
beforeAll(async () => { db = await openDb(); id = await seed(db); oats = (await db.query("select * from nutri_foods where name = 'Rolled oats'")).rows[0]; await as("HEAD", "select nutri_catalog_put($1::text::jsonb)", [JSON.stringify([BIG])]); }, 60_000);
afterAll(() => db.close());

it("an athlete reports; only what differs is kept, and the product stays as it is", async () => {
  await report("LENA", oats.id, { kcal: 350, protein: +oats.protein, hack: 1 }, "  Label says 350 ");
  const [r] = await open("HEAD"); expect(r).toMatchObject({ food_id: oats.id, name: "Rolled oats", val: { kcal: 350 }, note: "Label says 350", big: null }); expect(+r.was.kcal).toBe(+oats.kcal); expect("hack" in r.val).toBe(false);
  expect(+(await db.query("select kcal from nutri_foods where id = $1", [oats.id])).rows[0].kcal).toBe(+oats.kcal);
});
it("again from the same person replaces their own; from someone else it is a second one", async () => {
  await report("LENA", oats.id, { kcal: 360 }); expect(await open("HEAD")).toHaveLength(1); await report("OSCAR", oats.id, {}, "Other bag"); expect((await open("HEAD")).map((r) => r.val.kcal)).toEqual([360, undefined]);
});
it("who sent it is only for a coach who may see that athlete", async () => {
  const head = await open("HEAD"); expect(head.every((r) => r.who)).toBe(true);
  for (const r of await open("NUTRI")) expect([null, id.get("LENA"), id.get("OSCAR")]).toContain(r.who);
});
it("not for others, not with impossible values, and nobody reads the table", async () => {
  for (const who of ["TESS", "TRAIN", null]) await refused(report(who, oats.id, { kcal: 1 }));
  for (const v of [{ kcal: 5000 }, { protein: -1 }, { carbs: 101 }, { protein: 60, carbs: 60 }, { kcal: "350" }, {}, { kcal: +oats.kcal }]) await refused(report("LENA", oats.id, v));
  await refused(report("LENA", "00000000-0000-4000-8000-000000000000", { kcal: 1 }));
  for (const who of ["LENA", "TRAIN", null]) { await refused(open(who)); await refused(as(who, "select nutri_report_done($1, 'right')", [oats.id])); }
  for (const who of ["LENA", "HEAD", null]) await refused(as(who, "select * from nutri_reports"));
  const mine = (await as("OSCAR", "insert into nutri_foods (owner, name, kcal, protein, carbs, fat, client_at) values ($1, 'Van Oscar', 1, 0, 0, 0, 1) returning id", [id.get("OSCAR")])).rows[0].id; await refused(report("LENA", mine, { kcal: 2 }));
});
it("a product of the big list; once it is ours, a report on the old id is about ours", async () => {
  await report("LENA", BIG.id, { kcal: 45 }); expect((await open("HEAD")).find((r) => r.food_id === BIG.id).big).toMatchObject({ name: "Proefcola", codes: BIG.codes });
  const own = (await as("HEAD", "insert into nutri_foods (owner, name, barcode, kcal, protein, carbs, fat, client_at) values (null, 'Onze cola', '5400000000010', 45, 0, 10, 0, 1) returning id")).rows[0].id;
  await report("OSCAR", BIG.id, { kcal: 44 }); expect((await open("HEAD")).find((r) => r.name === "Onze cola")).toMatchObject({ food_id: own });
});
it("settled: all of that product at once, and it can be reported again later", async () => {
  expect((await as("HEAD", "select nutri_report_done($1, 'changed') as n", [oats.id])).rows[0].n).toBe(2); expect((await open("HEAD")).some((r) => r.food_id === oats.id)).toBe(false);
  await report("LENA", oats.id, { kcal: 340 }); expect((await open("HEAD")).some((r) => r.food_id === oats.id)).toBe(true); await refused(as("HEAD", "select nutri_report_done($1, 'x')", [oats.id]));
});
it("at most 30 a day, and the migration twice changes nothing", async () => {
  const all = (await db.query("select id from nutri_foods where owner is null and name <> 'Rolled oats' limit 40")).rows; let n = 0; for (const f of all) try { await report("YUNA", f.id, {}, "x"); n++; } catch { /* the limit */ } expect(n).toBeLessThanOrEqual(30);
  const had = (await open("HEAD")).length; await db.exec(readFileSync(new URL("../supabase/migrations/0035_food_reports.sql", import.meta.url), "utf8")); expect(await open("HEAD")).toHaveLength(had);
});
