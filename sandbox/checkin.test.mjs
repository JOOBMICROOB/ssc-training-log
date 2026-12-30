/** Check-in switch, sessions, week notes and meal plans: rights in the database and the way through both apps. */
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { memoryKv } from "../src/lib/nutrition/kv.ts";
import { CoachNutri } from "../src/lib/nutrition/coach.ts";
import { NutriStore } from "../src/lib/nutrition/store.ts";
import { addDays, foodItem, localIso } from "../src/lib/nutrition/calc.ts";
import { freshPlan, planItems } from "../src/lib/nutrition/mealPlans.ts";
import { asUser, createBackend } from "./backend.mjs";
import { PASSWORD, STAFF, addSamples, seed } from "./seed.mjs";

let api, server, url, id;
const today = localIso();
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
const as = (who, sql, args = []) => asUser(api.db, id.get(who), (tx) => tx.query(sql, args));
const refused = (p) => expect(p).rejects.toThrow();
const on = (s, who) => !!s.get("nutri_settings", id.get(who))?.checkin_on;
const session = (who, over = {}) => ({ id: randomUUID(), user_id: id.get(who), date: today, kind: "endurance", sort: 1, activity: "running", minutes: 30, speed_kmh: 10, heart_rate: 150, kcal: 300, deleted: false, ...over });
const sweat = (who, over = {}) => ({ id: randomUUID(), user_id: id.get(who), date: today, kind: "sweat", sort: 1, training: "strength", kg_before: 80, kg_after: 79.2, fluid_ml: 500, deleted: false, ...over });
const mealPlan = (who, over = {}) => ({ id: randomUUID(), user_id: id.get(who), name: "Test version", note: "", sort: 9, meals: [], deleted: false, client_at: 0, ...over });

describe("the check-in switch", () => {
  it("is off to begin with, and only a coach of this athlete can change it", async () => {
    const s = await phone("NOOR"); expect(on(s, "NOOR")).toBe(false);
    for (const who of ["NOOR", "LENA", "TRAIN", "FOOD"]) await refused(as(who, "select nutri_set_checkin($1, true)", [id.get("NOOR")]));
    const c = await coach("HEAD"); expect(await c.setCheckin(id.get("NOOR"), true)).toBeNull(); await s.pull(); expect(on(s, "NOOR")).toBe(true);
    const again = await coach("HEAD"); await again.open(id.get("NOOR")); expect(again.person(id.get("NOOR")).checkinOn).toBe(true); // it stays
    expect(await (await coach("TRAIN")).setCheckin(id.get("YUNA"), true)).toBe("Your account may not change this."); s.close();
  });
  it("an athlete can't turn it on or off, also not straight in the database", async () => {
    await as("OSCAR", "update nutri_settings set checkin_on = false, client_at = client_at + 5");
    expect((await as("OSCAR", "select checkin_on from nutri_settings")).rows[0].checkin_on).toBe(true);
    const s = await phone("OSCAR"); s.setSettings({ favorites: [] }); s.put("nutri_settings", { ...s.get("nutri_settings", id.get("OSCAR")), checkin_on: false }); await s.sync();
    expect((await as("OSCAR", "select checkin_on from nutri_settings")).rows[0].checkin_on).toBe(true); s.close();
  });
  it("switching keeps the athlete's own settings, and their changes keep the switch", async () => {
    const c = await coach("HEAD"), s = await phone("LENA"), favs = s.get("nutri_settings", id.get("LENA")).data.favorites; expect(favs.length).toBeGreaterThan(0);
    await c.setCheckin(id.get("LENA"), false); s.setSettings({ mealPlan: "x" }); await s.sync();
    expect(on(s, "LENA")).toBe(false); expect(s.get("nutri_settings", id.get("LENA")).data).toMatchObject({ favorites: favs, mealPlan: "x" });
    await c.setCheckin(id.get("LENA"), true); await s.pull(); expect(on(s, "LENA")).toBe(true); expect(s.get("nutri_settings", id.get("LENA")).data.favorites).toEqual(favs); s.close();
  });
  it("off: answers and sessions are refused, water still saves, nothing from before is lost", async () => {
    const c = await coach("NUTRI"), d = addDays(today, -1), u = id.get("MILAN"), row = async () => (await api.db.query("select water_ml, checkin from nutri_days where user_id = $1 and date = $2", [u, d])).rows[0];
    let s = await phone("MILAN"); s.setDay(d, { checkin: { mood: 4, supp_note: "All good" } }); await s.push(); const before = (await row()).checkin; expect(before).toMatchObject({ mood: 4, supp_note: "All good" });
    await c.setCheckin(u, false);
    s.setDay(d, { water_ml: 1234, checkin: { mood: 1 } }); await s.sync();
    expect(await row()).toEqual({ water_ml: 1234, checkin: before }); expect(s.get("nutri_days", d).checkin.mood).toBe(4);
    await refused(as("MILAN", "insert into nutri_sessions (id, user_id, date, kind, activity, minutes) values ($1, $2, $3, 'endurance', 'running', 10)", [randomUUID(), u, today]));
    await c.setCheckin(u, true); s.close();
  });
});

describe("endurance and sweat tests", () => {
  it("several a day, each changed and removed on its own, and the coach reads them", async () => {
    const s = await phone("LENA"), a = session("LENA"), b = session("LENA", { activity: "swimming", speed_kmh: null, heart_rate: null, kcal: null }), t = sweat("LENA");
    s.putAll("nutri_sessions", [a, b, t]); await s.push(); s.put("nutri_sessions", { ...a, minutes: 42 }); s.put("nutri_sessions", { ...b, deleted: true }); await s.push(); expect(s.waiting).toBe(0);
    const c = await coach("HEAD"); await c.open(id.get("LENA")); const got = c.person(id.get("LENA")).sessions;
    expect(+got.find((x) => x.id === a.id).minutes).toBe(42); expect(got.some((x) => x.id === b.id)).toBe(false); expect(+got.find((x) => x.id === t.id).fluid_ml).toBe(500);
    for (const who of ["MILAN", "TRAIN"]) expect((await as(who, "select 1 from nutri_sessions where user_id = $1", [id.get("LENA")])).rows.length).toBe(0);
    expect((await as("HEAD", "update nutri_sessions set minutes = 1 where user_id = $1", [id.get("LENA")])).affectedRows).toBe(0); s.close();
  });
  it("impossible numbers are refused", async () => {
    const add = (o) => { const r = { ...o }, k = Object.keys(r); return as("LENA", `insert into nutri_sessions (${k.join(",")}) values (${k.map((_, i) => `$${i + 1}`).join(",")})`, k.map((x) => r[x])); };
    await add(session("LENA")); await add(sweat("LENA"));
    for (const bad of [session("LENA", { minutes: 0 }), session("LENA", { minutes: null }), session("LENA", { activity: "flying" }), session("LENA", { heart_rate: 900 }), sweat("LENA", { kg_after: null }), sweat("LENA", { fluid_ml: -1 }), session("MILAN")]) await refused(add(bad));
  });
});

describe("notes for the week", () => {
  it("reach the coach with their week, can be changed, and then count as new again", async () => {
    const s = await phone("OSCAR"), week = addDays(today, 5), u = id.get("OSCAR"), n = { id: `${u.slice(0, 24)}${week.replace(/-/g, "")}0000`, user_id: u, author: u, author_name: "Oscar", from_athlete: true, kind: "message", text: "Travel: Monday", created_at: new Date().toISOString(), seen_at: null, deleted: false, week };
    s.put("nutri_notes", n); await s.push(); expect(s.waiting).toBe(0);
    const c = await coach("HEAD"); await c.load(); const mine = () => c.person(u).notes.find((x) => x.id === n.id); expect(mine()).toMatchObject({ week, text: "Travel: Monday" });
    await c.seen(u); await s.pull(); expect(s.get("nutri_notes", n.id).seen_at).toBeTruthy();
    s.put("nutri_notes", { ...s.get("nutri_notes", n.id), text: "Travel: Tuesday", seen_at: null }); await s.push(); await c.load(true); expect(mine()).toMatchObject({ text: "Travel: Tuesday", seen_at: null });
    await refused(as("HEAD", "update nutri_notes set week = current_date, client_at = client_at + 1 where id = $1", [n.id])); s.close();
  });
  it("only an athlete's note has a week", async () => { await refused(as("HEAD", "insert into nutri_notes (id, user_id, author, kind, text, week) values ($1, $2, $3, 'message', 'x', current_date)", [randomUUID(), id.get("LENA"), id.get("HEAD")])); });
});

describe("meal plans", () => {
  it("the coach writes, the athlete only reads their own", async () => {
    const c = await coach("HEAD"), m = mealPlan("LENA"); expect(await c.saveMealPlan(m)).toBeNull();
    expect((await as("LENA", "update nutri_meal_plans set name = 'Mine'")).affectedRows).toBe(0);
    await refused(as("LENA", "insert into nutri_meal_plans (id, user_id, name) values ($1, $2, 'x')", [randomUUID(), id.get("LENA")]));
    expect((await as("MILAN", "select distinct user_id from nutri_meal_plans")).rows).toEqual([{ user_id: id.get("MILAN") }]);
    expect(await (await coach("FOOD")).saveMealPlan(mealPlan("OSCAR"))).toBe("Your account may not change this."); await c.saveMealPlan({ ...m, deleted: true });
  });
  it("a change by the coach is on the phone, and what was logged stays as it was eaten", async () => {
    const c = await coach("HEAD"), food = c.foods.list()[0], m = mealPlan("LENA", { meals: [{ id: randomUUID(), name: "Pre-workout", slot: "", items: [foodItem(food, 50)] }] }); await c.saveMealPlan(m);
    const s = await phone("LENA"), at = () => freshPlan(s.get("nutri_meal_plans", m.id), (x) => c.foods.get(x)).meals[0], line = { ...planItems(at())[0], id: randomUUID(), user_id: id.get("LENA"), date: today, meal: m.meals[0].id, sort: 1, deleted: false };
    s.put("nutri_entries", line); await s.push(); expect(s.waiting).toBe(0);
    await c.saveMealPlan({ ...m, meals: [{ ...m.meals[0], items: [foodItem(food, 80)] }] }); await s.pull();
    expect(at().items[0].amount).toBe(80); expect(+s.get("nutri_entries", line.id).amount).toBe(50); expect(s.get("nutri_entries", line.id).plan_meal).toBe(m.meals[0].id); s.close();
  });
});

describe("the migration", () => {
  it("only adds, runs twice, and wiping covers the new tables", async () => {
    const sql = readFileSync(new URL("../supabase/migrations/0023_checkin_mealplans.sql", import.meta.url), "utf8"), count = async (t, u) => (await api.db.query(`select count(*)::int as n from ${t} where user_id = $1`, [u])).rows[0].n;
    expect(sql.replace(/--.*$/gm, "").toLowerCase()).not.toMatch(/drop (table|column|schema|function)|truncate|alter column|drop constraint/);
    const before = [await count("nutri_sessions", id.get("LENA")), await count("nutri_meal_plans", id.get("LENA"))]; await api.db.exec(sql);
    expect([await count("nutri_sessions", id.get("LENA")), await count("nutri_meal_plans", id.get("LENA"))]).toEqual(before); expect(await addSamples(api.db)).toBe(false);
    await as("LENA", "select nutri_delete_my_data()"); for (const t of ["nutri_sessions", "nutri_meal_plans", "nutri_settings"]) expect(await count(t, id.get("LENA"))).toBe(0);
    expect(await count("nutri_meal_plans", id.get("MILAN"))).toBeGreaterThan(0);
  });
});
