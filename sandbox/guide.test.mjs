/** Guidelines per athlete and the recipe library (0024): rights in the database and the way through both apps. */
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { memoryKv } from "../src/lib/nutrition/kv.ts";
import { CoachNutri } from "../src/lib/nutrition/coach.ts";
import { NutriStore } from "../src/lib/nutrition/store.ts";
import { SharedRecipes } from "../src/lib/nutrition/sharedFoods.ts";
import { foodItem } from "../src/lib/nutrition/calc.ts";
import { asUser, createBackend } from "./backend.mjs";
import { PASSWORD, STAFF, addGuides, seed } from "./seed.mjs";

let api, server, url, id;
beforeAll(async () => {
  api = await createBackend(); id = await seed(api.db);
  server = createServer((q, s) => void api.handle(q, s, () => s.writeHead(404).end()));
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok)); url = `http://127.0.0.1:${server.address().port}`;
}, 60_000);
afterAll(async () => { server.closeAllConnections(); server.close(); await api.close(); });
const sign = async (email) => { const sb = createClient(url, "sandbox", { auth: { persistSession: false, autoRefreshToken: false } }), { error } = await sb.auth.signInWithPassword({ email, password: PASSWORD }); if (error) throw error; return sb; };
const coach = async (code) => { const s = STAFF.find((x) => x.code === code), c = new CoachNutri(await sign(s.email), memoryKv(), { userId: id.get(code), name: s.name }); await c.foods.open(); await c.foods.sync(true); await c.load();
  // Here every change is saved and published in one go; drafts have their own tests (coach.test.mjs).
  for (const k of ["saveMealPlan", "saveGuide", "setCheckin"]) { const save = c[k].bind(c); c[k] = async (x, ...r) => { const u = x.user_id ?? x; await c.open(u); return (await save(x, ...r)) ?? c.publish(u); }; }
  return c; };
const phone = async (code) => { const s = new NutriStore(await sign(`${code.toLowerCase()}@ssc.app`), id.get(code), memoryKv()); await s.open(); await s.sync(); return s; };
const as = (who, sql, args = []) => asUser(api.db, id.get(who), (tx) => tx.query(sql, args)), refused = (p) => expect(p).rejects.toThrow();
const guide = (s, who) => s.get("nutri_settings", id.get(who))?.coach;
const recipe = (c, over = {}) => ({ id: randomUUID(), name: "Test bowl", category: "Lunch", servings: 2, minutes: 15, items: [foodItem(c.foods.list()[0], 100)], steps: "Mix.", archived: false, ...over });

describe("the guidelines", () => {
  it("reach the phone of that athlete only, one part at a time", async () => {
    const c = await coach("HEAD"), u = id.get("OSCAR"), s = await phone("OSCAR"), milan = await phone("MILAN"), was = JSON.stringify(guide(milan, "MILAN"));
    expect(await c.saveGuide(u, { rpe: { rpe8: { from: 40, timing: "Before training" } } })).toBeNull(); expect(await c.saveGuide(u, { supplements: [{ id: "1", name: "Creatine", dose: 5, unit: "g", timing: "", frequency: "Every day", note: "" }] })).toBeNull();
    await s.pull(); expect(guide(s, "OSCAR")).toMatchObject({ rpe: { rpe8: { from: 40 } }, supplements: [{ name: "Creatine", dose: 5 }] });
    await milan.pull(); expect(JSON.stringify(guide(milan, "MILAN"))).toBe(was);
    const other = await coach("HEAD"); await other.open(u); expect(other.person(u).guide.rpe.rpe8.from).toBe(40);
    await c.saveGuide(u, { rpe: {} }); await s.pull(); expect(guide(s, "OSCAR").rpe).toEqual({}); expect(guide(s, "OSCAR").supplements.length).toBe(1); s.close(); milan.close();
  });
  it("only a nutrition coach of this athlete can change them", async () => {
    const val = JSON.stringify({ rpe: {} }); for (const who of ["OSCAR", "LENA", "TRAIN", "FOOD"]) await refused(as(who, "select nutri_set_coach($1, $2::text::jsonb)", [id.get("OSCAR"), val]));
    await refused(as("HEAD", "select nutri_set_coach($1, $2::text::jsonb)", [id.get("OSCAR"), JSON.stringify({ favorites: [] })])); await refused(as("HEAD", "select nutri_set_coach($1, '[]'::jsonb)", [id.get("OSCAR")]));
    expect((await as("MILAN", "select 1 from nutri_settings where user_id = $1", [id.get("LENA")])).rows.length).toBe(0);
  });
  it("an athlete's own settings never touch them, and the other way round", async () => {
    const s = await phone("LENA"), u = id.get("LENA"), was = JSON.stringify(guide(s, "LENA")), row = s.get("nutri_settings", u); expect(guide(s, "LENA").supplements.length).toBe(3);
    s.setSettings({ options: { a: "b" } }); s.put("nutri_settings", { ...s.get("nutri_settings", u), coach: { rpe: { rpe8: { from: 999 } } } }); await s.sync(); await as("LENA", "update nutri_settings set coach = '{}'::jsonb, client_at = client_at + 5");
    const now = (await as("LENA", "select coach, data from nutri_settings")).rows[0]; expect(now.coach).toEqual(JSON.parse(was)); expect(now.data).toMatchObject({ favorites: row.data.favorites, options: { a: "b" } });
    const c = await coach("HEAD"); await c.saveGuide(u, { checkin: { off: ["hrv"] } }); await s.pull(); expect(guide(s, "LENA").checkin.off).toEqual(["hrv"]); expect(s.get("nutri_settings", u).data).toMatchObject({ favorites: row.data.favorites, options: { a: "b" } }); s.close();
  });
});

describe("the recipe library", () => {
  it("a coach's recipe is there for everyone with Nutrition, and gone when archived", async () => {
    const c = await coach("FOOD"), r = recipe(c); expect(await c.saveRecipe({ ...r, image: "data:image/jpeg;base64,xx" })).toBeNull();
    const lib = new SharedRecipes(await sign("milan@ssc.app"), memoryKv()); await lib.open(); expect(await lib.sync(true)).toBe(true); expect(lib.get(r.id)).toMatchObject({ name: "Test bowl", minutes: 15, image: null }); expect(await lib.image(r.id)).toContain("base64");
    expect(await c.saveRecipe({ ...r, name: "Test bowl 2" })).toBeNull(); await lib.sync(true); expect(lib.get(r.id).name).toBe("Test bowl 2"); expect(await lib.image(r.id)).toContain("base64"); // the photo stays
    await c.saveRecipe({ ...r, archived: true }); await lib.sync(true); expect(lib.list().some((x) => x.id === r.id)).toBe(false);
  });
  it("athletes, training coaches and people without Nutrition can't change or see more than they should", async () => {
    const all = (await api.db.query("select count(*)::int as n from nutri_library")).rows[0].n;
    for (const who of ["LENA", "TRAIN"]) await refused(as(who, "insert into nutri_library (id, name) values ($1, 'Mine')", [randomUUID()]));
    expect((await as("LENA", "update nutri_library set name = 'x'")).affectedRows).toBe(0); expect((await as("HEAD", "delete from nutri_library").catch(() => ({ affectedRows: 0 }))).affectedRows).toBe(0);
    expect((await as("LENA", "select 1 from nutri_library")).rows.length).toBe(all); expect((await as("TESS", "select 1 from nutri_library")).rows.length).toBe(0);
  });
  it("impossible numbers are refused", async () => { for (const [k, v] of [["servings", 0], ["minutes", 0], ["name", " "], ["servings", 1000]]) await refused(as("HEAD", `insert into nutri_library (id, name${k === "name" ? "" : `, ${k}`}) values ($1, ${k === "name" ? "$2" : "'x', $2"})`, [randomUUID(), v])); });
});

describe("the migration", () => {
  it("only adds and runs twice", async () => {
    const sql = readFileSync(new URL("../supabase/migrations/0024_guidelines_recipes.sql", import.meta.url), "utf8"), state = async () => JSON.stringify((await api.db.query("select (select count(*) from nutri_library) as l, (select jsonb_agg(coach order by user_id) from nutri_settings) as c")).rows);
    expect(sql.replace(/--.*$/gm, "").toLowerCase()).not.toMatch(/drop (table|column|schema|function)|truncate|alter column|drop constraint|delete from/);
    const before = await state(); await api.db.exec(sql); expect(await state()).toBe(before); expect(await addGuides(api.db)).toBe(false);
  });
});
