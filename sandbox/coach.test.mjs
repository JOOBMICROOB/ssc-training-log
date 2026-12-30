/** The coach's side against the real database: who sees whom, plans, notes, products. */
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { memoryKv } from "../src/lib/nutrition/kv.ts";
import { CoachNutri } from "../src/lib/nutrition/coach.ts";
import { NutriStore } from "../src/lib/nutrition/store.ts";
import { addDays, localIso, planOn, sum } from "../src/lib/nutrition/calc.ts";
import { emptyFood, readFoods, writeFoods } from "../src/lib/nutrition/foods.ts";
import { eanCheckDigit } from "../src/lib/nutrition/ean.ts";
import { createBackend } from "./backend.mjs";
import { PASSWORD, STAFF, seed } from "./seed.mjs";

let api, server, url, id, requests = [];
const today = localIso(), T = { kcal: 2000, protein: 150, carbs: 200, fat: 66, water: 2500 };
beforeAll(async () => {
  api = await createBackend(); id = await seed(api.db);
  server = createServer((q, s) => { requests.push(q.url); void api.handle(q, s, () => s.writeHead(404).end()); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok)); url = `http://127.0.0.1:${server.address().port}`;
}, 60_000);
afterAll(async () => { server.closeAllConnections(); server.close(); await api.close(); });

const sign = async (email) => { const sb = createClient(url, "sandbox", { auth: { persistSession: false, autoRefreshToken: false } }), { error } = await sb.auth.signInWithPassword({ email, password: PASSWORD }); if (error) throw error; return sb; };
const coach = async (code) => { const s = STAFF.find((x) => x.code === code), c = new CoachNutri(await sign(s.email), memoryKv(), { userId: id.get(code), name: s.name }); await c.foods.open(); await c.foods.sync(true); return c; };
const phone = async (code) => { const s = new NutriStore(await sign(`${code.toLowerCase()}@ssc.app`), id.get(code), memoryKv()); await s.open(); await s.sync(); return s; };
const plan = (who, over = {}) => ({ id: randomUUID(), user_id: id.get(who), valid_from: today, phase: "maintain", label: "", targets: { base: T }, schedule: {}, goal: {}, message: "", deleted: false, client_at: 0, ...over });
const note = (who, by, over = {}) => ({ id: randomUUID(), user_id: id.get(who), author: id.get(by), author_name: by, from_athlete: false, kind: "message", text: "Hi", created_at: new Date().toISOString(), seen_at: null, deleted: false, client_at: 0, ...over });

describe("the coach's overview", () => {
  it("holds exactly the athletes this coach may see", async () => {
    const has = async (c) => { expect(await c.load()).toBe(true); return ["LENA", "MILAN", "TESS", "OSCAR", "NOOR", "YUNA"].filter((a) => c.person(id.get(a)).totals.size); };
    expect(await has(await coach("HEAD"))).toEqual(["LENA", "MILAN", "OSCAR"]);
    expect(await has(await coach("FOOD"))).toEqual(["LENA", "MILAN"]);
    expect(await has(await coach("NUTRI"))).toEqual(["MILAN", "YUNA"]);
    expect(await has(await coach("TRAIN"))).toEqual([]);
  });
  it("never reads diary lines for the overview, and does not ask twice", async () => {
    const c = await coach("HEAD"); requests = []; await c.load(); await c.load();
    expect(requests.length).toBeLessThanOrEqual(11); expect(requests.some((u) => u.includes("nutri_entries"))).toBe(false);
  });
  it("day totals equal the diary lines of that day", async () => {
    const c = await coach("HEAD"), u = id.get("LENA"), d = addDays(today, -3); await c.open(u); await c.lines(u, addDays(d, -3), addDays(d, 3));
    const t = c.person(u).totals.get(d), s = sum(c.person(u).entries.get(d));
    expect(t.items).toBe(c.person(u).entries.get(d).length); for (const k of ["kcal", "protein", "carbs", "fat"]) expect(Math.abs(t[k] - s[k])).toBeLessThan(0.05);
  });
});

describe("saved, then published", () => {
  it("the athlete only gets it with Publish, the other devices of the coach get the draft", async () => {
    const c = await coach("HEAD"), u = id.get("LENA"); await c.load(); await c.open(u); const m = { id: randomUUID(), user_id: u, name: "Later", note: "", sort: 9, meals: [], deleted: false, client_at: 0 }, day = c.person(u).guide.checkin?.day === 2 ? 3 : 2;
    expect(await c.saveMealPlan(m)).toBeNull(); expect(await c.saveGuide(u, { checkin: { ...c.person(u).guide.checkin, day, since: "2020-01-01" } })).toBeNull(); expect(await c.savePlan(plan("LENA", { valid_from: addDays(today, 3) }))).toBeNull();
    const s = await phone("LENA"), has = () => [s.all("nutri_meal_plans").some((x) => x.id === m.id && !x.deleted), s.get("nutri_settings", u).coach.checkin?.day === day, s.all("nutri_plans").some((x) => x.valid_from === addDays(today, 3) && !x.deleted)];
    expect(has()).toEqual([false, false, false]);
    const other = await coach("HEAD"); await other.load(); expect(Object.keys(other.person(u).drafts).sort()).toEqual(Object.keys(c.person(u).drafts).sort()); expect(Object.keys(other.person(u).drafts).length).toBe(3);
    expect(await other.publish(u)).toBeNull(); await s.pull(); expect(has()).toEqual([true, true, true]); expect(s.get("nutri_settings", u).coach.checkin.since).toBe(today); // no earlier week is late
    await c.open(u, true); expect(c.person(u).drafts).toEqual({}); s.close();
    await c.saveMealPlan({ ...m, deleted: true }); await c.savePlan({ ...c.person(u).plans.find((x) => x.valid_from === addDays(today, 3)) ?? plan("LENA"), deleted: true }); expect(await c.publish(u)).toBeNull();
  });
  it("changed back, or thrown away, is no draft", async () => {
    const c = await coach("HEAD"), u = id.get("LENA"); await c.load(); await c.open(u); const was = c.person(u).guide.hydration ?? {}, m = { id: randomUUID(), user_id: u, name: "Never", note: "", sort: 9, meals: [], deleted: false, client_at: 0 };
    await c.saveGuide(u, { hydration: { general: { from: 9 } } }); await c.saveMealPlan(m); expect(Object.keys(c.person(u).drafts).length).toBe(2);
    await c.saveGuide(u, { hydration: was }); await c.saveMealPlan({ ...m, deleted: true }); expect(c.person(u).drafts).toEqual({});
    await c.setCheckin(u, false); expect(await c.discard(u)).toBeNull(); const again = await coach("HEAD"); await again.load(); expect(again.person(u).drafts).toEqual({}); expect(again.person(u).checkinOn).toBe(true);
  });
  it("what didn't get through stays a draft and can go again", async () => {
    const c = await coach("HEAD"), u = id.get("LENA"); await c.load(); await c.open(u); await c.saveGuide(u, { hydration: { general: { from: 7 } } }); await c.setCheckin(u, false);
    const rpc = c.sb.rpc; c.sb.rpc = (f, a) => (f === "nutri_set_checkin" ? Promise.reject(new Error("Failed to fetch")) : rpc.call(c.sb, f, a));
    expect(await c.publish(u)).toBeTruthy(); expect(Object.keys(c.person(u).drafts)).toEqual(["checkin_on"]); c.sb.rpc = rpc; await c.discard(u);
  });
});

describe("plans", () => {
  it("a new plan reaches the phone and leaves the old one in the history", async () => {
    const c = await coach("HEAD"), u = id.get("LENA"); await c.load(); const before = planOn(c.person(u).plans, today), p = plan("LENA", { valid_from: addDays(today, 1), phase: "prep" });
    expect(await c.savePlan(p)).toBeNull(); expect(await c.publish(p.user_id)).toBeNull(); const s = await phone("LENA"), plans = s.all("nutri_plans");
    expect(planOn(plans, today).id).toBe(before.id); expect(planOn(plans, addDays(today, 1)).id).toBe(p.id);
    expect(await c.savePlan({ ...p, deleted: true })).toBeNull(); expect(await c.publish(p.user_id)).toBeNull(); s.close();
  });
  it("a plan that already ran stays as it was: its new version follows it up from today", async () => {
    const c = await coach("HEAD"), u = id.get("LENA"); await c.load(); const old = [...c.person(u).plans].sort((a, b) => a.valid_from.localeCompare(b.valid_from))[0];
    expect(await c.savePlan({ ...old, targets: { base: T } })).toBeNull(); expect(await c.publish(u)).toBeNull();
    const s = await phone("LENA"), plans = s.all("nutri_plans").filter((p) => !p.deleted); s.close();
    expect(plans.find((p) => p.id === old.id).targets).toEqual(old.targets); expect(planOn(plans, today)).toMatchObject({ valid_from: today, targets: { base: T } });
  });
  it("a coach without the right, or of someone else, is refused in plain words", async () => {
    expect(await (await coach("TRAIN")).savePlan(plan("YUNA"))).toBe("Your account may not change this.");
    expect(await (await coach("FOOD")).savePlan(plan("OSCAR"))).toBe("Your account may not change this.");
  });
});

describe("notes", () => {
  it("messages reach the athlete, private notes never do", async () => {
    const c = await coach("HEAD"), a = note("LENA", "HEAD", { text: "Visible" }), b = note("LENA", "HEAD", { kind: "private", text: "Hidden" });
    expect(await c.saveNote(a)).toBeNull(); expect(await c.saveNote(b)).toBeNull(); const s = await phone("LENA"), ids = s.all("nutri_notes").map((n) => n.id);
    expect(ids).toContain(a.id); expect(ids).not.toContain(b.id);
    const other = await coach("FOOD"); await other.open(id.get("LENA")); expect(other.person(id.get("LENA")).notes.map((n) => n.id)).toContain(b.id); // shared: same team
    s.close();
  });
  it("opening a message marks it as seen for the athlete", async () => {
    const s = await phone("OSCAR"), n = note("OSCAR", "OSCAR", { from_athlete: true, text: "Question" }); s.put("nutri_notes", n); await s.push();
    const c = await coach("HEAD"); await c.load(); await c.seen(id.get("OSCAR")); await s.pull(); expect(s.get("nutri_notes", n.id).seen_at).toBeTruthy(); s.close();
  });
});

describe("the food database", () => {
  const code = (body) => body + eanCheckDigit(body), food = (over = {}) => ({ ...emptyFood(), name: "Oat bar", brand: "Fictional", kcal: 400, protein: 10, carbs: 60, fat: 12, ...over });
  it("a new product is on the phones, a barcode can't be used twice", async () => {
    const c = await coach("HEAD"), ean = code("200000001111"), a = food({ barcode: ean }); expect(await c.saveFood(a)).toBeNull();
    expect(await c.saveFood(food({ name: "Other", barcode: ean }))).toMatch(/already has this barcode/);
    expect(await c.saveFood({ ...a, archived: true })).toBeNull(); expect(await c.saveFood(food({ name: "Successor", barcode: ean }))).toBeNull(); // archived frees the code
  });
  it("keeps the photo when a product is saved without touching it", async () => {
    const c = await coach("HEAD"), a = food({ name: "With photo", image: "data:image/jpeg;base64,AAAA" }); await c.saveFood(a); const { image: _i, ...rest } = a; await c.saveFood({ ...rest, kcal: 401 });
    expect(await c.foods.image(a.id)).toBe(a.image); expect(+c.foods.get(a.id).kcal).toBe(401);
  });
  it("changing a product leaves diaries as they were", async () => {
    const c = await coach("HEAD"), u = id.get("LENA"), from = addDays(today, -6); await c.lines(u, from, today); const line = [...c.person(u).entries.values()].flat().find((e) => e.food_id), f = c.foods.get(line.food_id);
    expect(await c.saveFood({ ...f, image: undefined, kcal: 1, protein: 0, carbs: 0, fat: 0 })).toBeNull(); const again = await coach("HEAD"); await again.lines(u, from, today);
    expect([...again.person(u).entries.values()].flat().find((e) => e.id === line.id).nutrients).toEqual(line.nutrients);
  });
  it("a training coach and an athlete can't change it", async () => {
    expect(await (await coach("TRAIN")).saveFood(food())).toBe("Your account may not change this.");
  });
  it("export and import again: nothing changes, nothing doubles", async () => {
    const c = await coach("HEAD"), n = c.foods.list().length, { rows, problem } = readFoods(writeFoods(c.foods.list()), c.foods.every());
    expect(problem).toBeNull(); expect(rows.flatMap((r) => r.errors)).toEqual([]); expect(rows.every((r) => r.double)).toBe(true);
    expect((await c.importFoods(rows.map((r) => ({ ...r.food, id: r.double.food.id })))).problem).toBeNull(); expect(c.foods.list().length).toBe(n);
  });
  it("imports a few hundred products in a few requests", async () => {
    const c = await coach("HEAD"), csv = ["naam;merk;kcal;eiwit;koolhydraten;vet", ...Array.from({ length: 450 }, (_, i) => `Product ${i};Merk ${i % 7};${100 + i % 50};10,5;8;3`)].join("\n"), { rows } = readFoods(csv, c.foods.every());
    expect(rows.every((r) => !r.errors.length && !r.double)).toBe(true); requests = []; const r = await c.importFoods(rows.map((x) => x.food)); expect(r).toEqual({ saved: 450, problem: null }); expect(requests.length).toBeLessThan(8);
    expect(+c.foods.list().find((f) => f.name === "Product 3").protein).toBe(10.5);
  });
  it("shows what athletes typed in themselves, only of their own athletes", async () => {
    const mine = await (await coach("FOOD")).athleteFoods([id.get("LENA"), id.get("OSCAR"), id.get("YUNA")]); expect(new Set(mine.map((f) => f.owner)).has(id.get("OSCAR"))).toBe(false); expect(mine.every((f) => f.owner)).toBe(true);
  });
});
