/**
 * The phone's own copy against the real database: several devices, no internet, changes
 * at the same time. Goes through supabase-js and http, exactly like the app.
 */
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { memoryKv } from "../src/lib/nutrition/kv.ts";
import { NutriStore } from "../src/lib/nutrition/store.ts";
import { addDays, localIso } from "../src/lib/nutrition/calc.ts";
import { createBackend } from "./backend.mjs";
import { PASSWORD, seed } from "./seed.mjs";

let api, server, url, id, online = true, requests = 0;
const today = localIso();
beforeAll(async () => {
  api = await createBackend(); id = await seed(api.db);
  await api.db.query("insert into nutri_settings (user_id, checkin_on) values ($1, true)", [id.get("NOOR")]); // check-ins are off until a coach says so
  server = createServer((q, s) => { requests++; if (!online) return q.socket.destroy(); void api.handle(q, s, () => s.writeHead(404).end()); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok)); url = `http://127.0.0.1:${server.address().port}`;
}, 60_000);
afterAll(async () => { server.closeAllConnections(); server.close(); await api.close(); });

async function device(code, kv = memoryKv()) {
  const sb = createClient(url, "sandbox", { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.signInWithPassword({ email: `${code.toLowerCase()}@ssc.app`, password: PASSWORD });
  if (error) throw error;
  const s = new NutriStore(sb, id.get(code), kv); await s.open(); return s;
}
const entry = (code, over = {}) => ({ id: randomUUID(), user_id: id.get(code), date: today, meal: "lunch", sort: 1, food_id: null, recipe_id: null, name: "Soup", brand: "", amount: 100, unit: "g", basis: 100, nutrients: { kcal: 50, protein: 2, carbs: 5, fat: 2 }, serving_size: null, serving_label: "", deleted: false, ...over });
const inDb = async (e) => (await api.db.query("select * from nutri_entries where id = $1", [e.id])).rows[0];

describe("the phone and the cloud", () => {
  it("signs in with the right code only", async () => { const sb = createClient(url, "x", { auth: { persistSession: false } }); expect((await sb.auth.signInWithPassword({ email: "lena@ssc.app", password: "wrong" })).error).toBeTruthy(); });
  it("reads everything of the last 100 days, more than one page of it", async () => {
    const s = await device("LENA"); await s.sync();
    const n = (await api.db.query("select count(*)::int as n from nutri_entries where user_id = $1", [id.get("LENA")])).rows[0].n;
    expect(n).toBeGreaterThan(1000); expect(s.all("nutri_entries").length).toBe(n); expect(s.all("nutri_plans").length).toBe(2); expect(s.all("nutri_notes").every((x) => x.kind === "message")).toBe(true); s.close();
  });
  it("a second sync only asks for what is new", async () => {
    const s = await device("LENA"); await s.sync(); const seen = [], from = s.sb.from.bind(s.sb);
    s.sb = { ...s.sb, rpc: s.sb.rpc, from: (t) => { const q = from(t), sel = q.select.bind(q); q.select = (c) => { const r = sel(c), gte = r.gte.bind(r); r.gte = (k, v) => { seen.push([t, k]); return gte(k, v); }; return r; }; return q; } };
    await s.pull(); expect(seen).toContainEqual(["nutri_entries", "updated_at"]); expect(seen.some(([, k]) => k === "date")).toBe(false); s.close();
  });
  it("two devices add to the same day without losing a line", async () => {
    const a = await device("NOOR"), b = await device("NOOR"); await a.sync(); await b.sync();
    a.put("nutri_entries", entry("NOOR", { name: "A" })); b.put("nutri_entries", entry("NOOR", { name: "B" }));
    await Promise.all([a.push(), b.push()]); await a.pull(); await b.pull();
    for (const s of [a, b]) expect(s.all("nutri_entries").map((e) => e.name).sort()).toEqual(["A", "B"]); a.close(); b.close();
  });
  it("offline: kept on the phone, also after closing the app, and sent later", async () => {
    const kv = memoryKv(), a = await device("NOOR", kv); await a.sync(); const e = entry("NOOR", { name: "Offline" });
    online = false; a.put("nutri_entries", e); await a.push(); expect(a.state).toBe("offline"); expect(a.waiting).toBe(1); expect(await inDb(e)).toBeUndefined(); a.close(); await new Promise((r) => setTimeout(r, 20));
    online = true; const again = await device("NOOR", kv); expect(again.get("nutri_entries", e.id).name).toBe("Offline"); await again.push(); expect(again.waiting).toBe(0); expect((await inDb(e)).name).toBe("Offline"); again.close();
  });
  it("the last change wins, an old phone never undoes it", async () => {
    const a = await device("NOOR"), b = await device("NOOR"), e = entry("NOOR"); a.put("nutri_entries", e); await a.push(); await b.pull();
    online = false; b.put("nutri_entries", { ...e, amount: 111 }); await b.push(); online = true;
    await new Promise((r) => setTimeout(r, 15)); a.put("nutri_entries", { ...e, amount: 222 }); await a.push(); await b.sync(); await a.sync();
    expect(+(await inDb(e)).amount).toBe(222); expect(+a.get("nutri_entries", e.id).amount).toBe(222); expect(+b.get("nutri_entries", e.id).amount).toBe(222); a.close(); b.close();
  });
  it("something removed stays removed on every device", async () => {
    const a = await device("NOOR"), b = await device("NOOR"), e = entry("NOOR"); a.put("nutri_entries", e); await a.push(); await b.pull();
    a.put("nutri_entries", { ...e, deleted: true }); await a.push(); await b.sync(); expect(b.get("nutri_entries", e.id).deleted).toBe(true); await b.push(); expect((await inDb(e)).deleted).toBe(true); a.close(); b.close();
  });
  it("a row the database refuses doesn't hold up the others", async () => {
    const a = await device("NOOR"), bad = entry("NOOR", { amount: -1 }), good = entry("NOOR", { name: "Good" });
    a.putAll("nutri_entries", [bad, good]); await a.push(); expect((await inDb(good)).name).toBe("Good"); expect(a.waiting).toBe(1); a.close();
  });
  it("many quick taps become one save", async () => {
    const a = await device("NOOR"); await a.sync(); const before = requests; for (let i = 1; i <= 8; i++) a.setDay(today, { water_ml: i * 250 });
    await new Promise((r) => setTimeout(r, 1300)); expect(requests - before).toBe(2) /* read the day, save it */; expect((await api.db.query("select water_ml from nutri_days where user_id = $1 and date = $2", [id.get("NOOR"), today])).rows[0].water_ml).toBe(2000); a.close();
  });
  it("settings and days keep what was already in them", async () => {
    const a = await device("NOOR"); a.setSettings({ favorites: ["x"] }); a.setSettings({ startedAt: "now" }); a.setDay(today, { checkin: { sleep: 4 } }); await a.push(); const b = await device("NOOR"); await b.sync();
    expect(b.get("nutri_settings", id.get("NOOR")).data).toEqual({ favorites: ["x"], startedAt: "now" }); expect(b.get("nutri_days", today)).toMatchObject({ water_ml: 2000, checkin: { sleep: 4 } }); a.close(); b.close();
  });
  it("water on one device and a check-in on the other both stay", async () => {
    const a = await device("NOOR"), b = await device("NOOR"); await a.sync(); await b.sync();
    a.setDay(today, { water_ml: 2250 }); b.setDay(today, { checkin: { energy: 5, sleep: null } }); await a.push(); await b.push(); await a.sync();
    for (const s of [a, b]) expect(s.get("nutri_days", today)).toMatchObject({ water_ml: 2250, checkin: { energy: 5 } }); expect(a.get("nutri_days", today).checkin.sleep).toBeUndefined(); a.close(); b.close();
  });
  it("older days come in when asked for", async () => {
    const old = addDays(today, -150), e = entry("NOOR", { date: old, name: "Long ago" });
    await api.db.query("insert into nutri_entries (id, user_id, date, meal, name, amount, unit, nutrients) values ($1,$2,$3,'lunch','Long ago',10,'g',$4::text::jsonb)", [e.id, e.user_id, old, JSON.stringify(e.nutrients)]);
    const a = await device("NOOR"); await a.sync(); expect(a.get("nutri_entries", e.id)).toBeUndefined(); expect(await a.ensureFrom(addDays(today, -200))).toBe(true); expect(a.get("nutri_entries", e.id).name).toBe("Long ago"); a.close();
  });
  it("reading a coach's message is remembered", async () => {
    const a = await device("LENA"); await a.sync(); const m = a.all("nutri_notes").find((n) => !n.from_athlete); await a.markSeen([m.id]); const b = await device("LENA"); await b.sync(); expect(b.get("nutri_notes", m.id).seen_at).toBeTruthy(); a.close(); b.close();
  });
  it("delete everything empties phone and cloud", async () => {
    const kv = memoryKv(), a = await device("NOOR", kv); await a.sync(); expect(await a.deleteEverything()).toBe(true); expect(a.all("nutri_entries").length).toBe(0);
    expect((await api.db.query("select count(*)::int as n from nutri_entries where user_id = $1", [id.get("NOOR")])).rows[0].n).toBe(0); a.close(); const b = await device("NOOR", kv); await b.sync(); expect(b.all("nutri_entries").length).toBe(0); b.close();
  });
  it("a phone with someone else's session gets nothing of the first person", async () => {
    const kv = memoryKv(), a = await device("LENA", kv); await a.sync(); a.close(); await new Promise((r) => setTimeout(r, 20)); const b = await device("NOOR", kv); expect(b.all("nutri_entries").length).toBe(0); b.close();
  });
});
