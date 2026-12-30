/**
 * Who can see and change what: the REAL migrations with the REAL row-level security, on
 * a throwaway Postgres in memory. Each check runs as that signed-in person.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { asUser, openDb } from "./backend.mjs";
import { seed } from "./seed.mjs";

let db, id;
const today = new Date().toISOString().slice(0, 10);
const shift = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const as = (who, sql, args = []) => asUser(db, who ? id.get(who) : null, (tx) => tx.query(sql, args));
const rows = async (who, sql, args) => (await as(who, sql, args)).rows;
const count = async (who, table, of) => (await rows(who, `select count(*)::int as n from ${table} where user_id = $1`, [id.get(of)]))[0].n;
const refused = (p) => expect(p).rejects.toThrow();
const N = { kcal: 100, protein: 10, carbs: 10, fat: 2 };
const addEntry = (who, forWho, over = {}) => { const e = { id: randomUUID(), date: today, meal: "lunch", name: "Test", amount: 100, unit: "g", nutrients: N, client_at: 10, ...over };
  return as(who, "insert into nutri_entries (id, user_id, date, meal, name, amount, unit, nutrients, client_at) values ($1,$2,$3,$4,$5,$6,$7,$8::text::jsonb,$9)", [e.id, id.get(forWho), e.date, e.meal, e.name, e.amount, e.unit, JSON.stringify(e.nutrients), e.client_at]).then(() => e.id); };
const addPlan = (who, forWho, from, over = {}) => { const pid = randomUUID(); return as(who, "insert into nutri_plans (id, user_id, valid_from, phase, targets, client_at) values ($1,$2,$3,'maintain',$4::text::jsonb,1)", [pid, id.get(forWho), from, JSON.stringify(over.targets ?? { base: { kcal: 2000 } })]).then(() => pid); };
const addNote = (who, forWho, kind, fromAthlete, author = who) => { const nid = randomUUID(); return as(who, "insert into nutri_notes (id, user_id, author, from_athlete, kind, text) values ($1,$2,$3,$4,$5,'hi')", [nid, id.get(forWho), id.get(author), fromAthlete, kind]).then(() => nid); };

beforeAll(async () => { db = await openDb(); id = await seed(db); }, 60_000);
afterAll(() => db.close());

describe("the diary", () => {
  it("an athlete reads and writes only their own", async () => {
    expect(await count("LENA", "nutri_entries", "LENA")).toBeGreaterThan(300);
    expect(await count("LENA", "nutri_entries", "MILAN")).toBe(0);
    await addEntry("LENA", "LENA");
    await refused(addEntry("LENA", "MILAN"));
  });
  it("nobody reads anything without signing in", async () => {
    for (const t of ["nutri_entries", "nutri_days", "nutri_foods", "nutri_plans", "nutri_notes", "nutri_recipes", "nutri_settings", "app_state", "app_profiles"]) expect((await rows(null, `select count(*)::int as n from ${t}`))[0].n).toBe(0);
  });
  it("a coach's private notes are for that coach alone", async () => {
    const put = (who, of) => as(who, "insert into coach_private (user_id, data) values ($1, '{\"X\":{\"note\":\"secret\"}}') on conflict (user_id) do update set data = excluded.data", [id.get(of)]);
    await put("TRAIN", "TRAIN");
    expect(await count("TRAIN", "coach_private", "TRAIN")).toBe(1);
    for (const who of ["HEAD", "FOOD", "NUTRI", "LENA"]) expect(await count(who, "coach_private", "TRAIN")).toBe(0);
    await refused(put("HEAD", "TRAIN")); // not even the head coach
    await refused(put("LENA", "LENA")); // an athlete has no use for it
    await refused(put("NUTRI", "NUTRI"));
    await refused(as(null, "select * from coach_private"));
  });
  it("a strength coach gets the average sleep, stress and recovery of their own athletes, and nothing more", async () => {
    const from = (await rows("LENA", "select (current_date - 6)::text as d"))[0].d, ask = async (who, of) => (await rows(who, "select * from nutri_recovery($1, $2)", [id.get(of), from]))[0];
    const own = await ask("TRAIN", "YUNA");
    expect(Object.keys(own).sort()).toEqual(["days", "recovery", "sleep", "sleep_hours", "stress"]); // no food, no weight
    expect((await ask("HEAD", "LENA")).days).toBeGreaterThan(0);
    for (const [who, of] of [["TRAIN", "LENA"], ["HEAD", "YUNA"], ["LENA", "MILAN"], ["FOOD", "OSCAR"], ["HEAD", "TESS"]]) expect(await ask(who, of)).toMatchObject({ days: 0, sleep: null, stress: null, recovery: null, sleep_hours: null });
    await refused(as(null, "select * from nutri_recovery($1, $2)", [id.get("LENA"), from]));
  });
  it("without the Nutrition module nothing can be added", async () => { await refused(addEntry("TESS", "TESS")); });
  it("Save and Verify: an athlete's product becomes ours with the same id, only by a nutrition coach of theirs", async () => {
    const f = (await rows("LENA", "select * from nutri_foods where owner = $1 limit 1", [id.get("LENA")]))[0], val = JSON.stringify({ ...f, name: "Banana bread", source: "athlete, checked against the label", owner: id.get("MILAN"), id: randomUUID() });
    const verify = (who, target = f.id) => as(who, "select nutri_verify_food($1, $2::text::jsonb)", [target, val]);
    for (const who of ["LENA", "TRAIN", null]) await refused(verify(who));
    const other = (await rows("OSCAR", "select id from nutri_foods where owner = $1 limit 1", [id.get("OSCAR")]))[0]; await refused(verify("FOOD", other.id)); // not shared with Sam
    await refused(verify("HEAD", randomUUID()));
    await verify("HEAD");
    const now = await rows("MILAN", "select id, owner, name, source, created_by from nutri_foods where id = $1", [f.id]);
    expect(now).toEqual([{ id: f.id, owner: null, name: "Banana bread", source: "athlete, checked against the label", created_by: f.created_by }]);
    await refused(verify("HEAD")); // already done
    expect((await as("LENA", "update nutri_foods set name = 'x' where id = $1", [f.id])).affectedRows).toBe(0); // no longer the athlete's to change
  });
  it("a nutrition coach reads their own and shared athletes, and can't write for them", async () => {
    expect(await count("HEAD", "nutri_entries", "LENA")).toBeGreaterThan(300);
    expect(await count("FOOD", "nutri_entries", "LENA")).toBeGreaterThan(300);
    expect(await count("FOOD", "nutri_entries", "OSCAR")).toBe(0); // not shared
    expect(await count("HEAD", "nutri_entries", "YUNA")).toBe(0); // another coach's athlete
    await refused(addEntry("HEAD", "LENA"));
    const r = await as("HEAD", "update nutri_entries set amount = 1 where user_id = $1", [id.get("LENA")]);
    expect(r.affectedRows).toBe(0);
  });
  it("a Training-only coach sees no food data, not even of their own athlete", async () => {
    for (const t of ["nutri_entries", "nutri_days", "nutri_plans", "nutri_notes", "nutri_recipes"]) expect(await count("TRAIN", t, "YUNA")).toBe(0);
  });
  it("the nutritionist reads who was given to them, and nobody else", async () => {
    for (const a of ["MILAN", "YUNA"]) expect(await count("NUTRI", "nutri_entries", a)).toBeGreaterThan(0);
    for (const a of ["LENA", "OSCAR"]) expect(await count("NUTRI", "nutri_entries", a)).toBe(0);
  });
  it("day totals follow the same rights", async () => {
    const of = async (who) => new Set((await rows(who, "select distinct user_id from nutri_day_totals($1, $2)", [shift(-14), today])).map((r) => r.user_id));
    expect(await of("LENA")).toEqual(new Set([id.get("LENA")]));
    expect(await of("FOOD")).toEqual(new Set([id.get("LENA"), id.get("MILAN")]));
    expect((await of("TRAIN")).size).toBe(0);
  });
  it("wrong numbers are refused", async () => {
    for (const over of [{ amount: 0 }, { amount: -5 }, { nutrients: { kcal: 100 } }, { nutrients: { ...N, fat: -1 } }, { nutrients: { ...N, kcal: "100" } }, { name: "  " }]) await refused(addEntry("LENA", "LENA", over));
  });
  it("an old version of a line never undoes a newer one", async () => {
    const e = await addEntry("LENA", "LENA", { client_at: 100 });
    const amount = async () => +(await rows("LENA", "select amount from nutri_entries where id = $1", [e]))[0].amount;
    await as("LENA", "update nutri_entries set amount = 200, client_at = 300 where id = $1", [e]);
    await as("LENA", "update nutri_entries set amount = 50, client_at = 200 where id = $1", [e]);
    expect(await amount()).toBe(200);
  });
  it("turning the module off stops writing but loses nothing, and the coach no longer looks along", async () => {
    const before = await count("MILAN", "nutri_entries", "MILAN");
    await as("HEAD", "select app_set_access($1, 'training', true)", [id.get("MILAN")]);
    await as("HEAD", "select app_set_access($1, 'tracking', false)", [id.get("MILAN")]);
    await refused(addEntry("MILAN", "MILAN"));
    expect(await count("MILAN", "nutri_entries", "MILAN")).toBe(before);
    expect(await count("HEAD", "nutri_entries", "MILAN")).toBe(0);
    await as("HEAD", "select app_set_access($1, 'tracking', true)", [id.get("MILAN")]);
    await as("HEAD", "select app_set_access($1, 'training', false)", [id.get("MILAN")]);
    expect(await count("HEAD", "nutri_entries", "MILAN")).toBe(before);
  });
});

describe("plans", () => {
  it("the coach sets them, the athlete only reads", async () => {
    const p = await addPlan("HEAD", "NOOR", today);
    expect(await count("NOOR", "nutri_plans", "NOOR")).toBe(1);
    await refused(addPlan("NOOR", "NOOR", shift(5)));
    expect((await as("NOOR", "update nutri_plans set message = 'x' where id = $1", [p])).affectedRows).toBe(0);
    await refused(addPlan("TRAIN", "YUNA", shift(5)));
    await refused(addPlan("HEAD", "YUNA", shift(5)));
  });
  it("one plan per start date, and never in the past", async () => {
    await refused(addPlan("HEAD", "NOOR", today));
    await refused(addPlan("HEAD", "NOOR", shift(-5)));
  });
  it("a plan that already ran can't be changed, so history stays true", async () => {
    const [old] = await rows("HEAD", "select id from nutri_plans where user_id = $1 order by valid_from limit 1", [id.get("LENA")]);
    await refused(as("HEAD", "update nutri_plans set targets = '{\"base\":{\"kcal\":1}}' where id = $1", [old.id]));
    await refused(as("HEAD", "update nutri_plans set deleted = true where id = $1", [old.id]));
  });
});

describe("with the nutritionist", () => {
  const give = (who, of, on) => as(who, "select app_set_nutrition($1, $2)", [id.get(of), on]);
  const meal = (who, of) => { const m = randomUUID(); return as(who, "insert into nutri_meal_plans (id, user_id, name, meals, client_at) values ($1, $2, $3, '[]', 1)", [m, id.get(of), "V" + m.slice(0, 8)]); };
  const guide = (who, of) => as(who, "select nutri_set_coach($1, '{\"rpe\": {}}')", [id.get(of)]), checkin = (who, of) => as(who, "select nutri_set_checkin($1, true)", [id.get(of)]);
  it("only the nutritionist changes anything; the coaches see all of it and can write a note", async () => {
    for (const who of ["HEAD", "FOOD"]) { // the own coach (also the head coach), and one it is shared with
      await refused(addPlan(who, "MILAN", shift(40))); await refused(meal(who, "MILAN")); await refused(guide(who, "MILAN")); await refused(checkin(who, "MILAN"));
      const p = (await rows(who, "select id, targets from nutri_plans where user_id = $1 and not deleted", [id.get("MILAN")])); expect(p.length).toBeGreaterThan(0);
      expect((await as(who, "update nutri_meal_plans set note = 'x' where user_id = $1", [id.get("MILAN")])).affectedRows).toBe(0);
      expect(await count(who, "nutri_entries", "MILAN")).toBeGreaterThan(0); expect(await count(who, "nutri_meal_plans", "MILAN")).toBeGreaterThan(0);
      await addNote(who, "MILAN", "private", false);
    }
    const made = await addPlan("NUTRI", "MILAN", shift(40)); await meal("NUTRI", "MILAN"); await guide("NUTRI", "MILAN"); await checkin("NUTRI", "MILAN");
    expect((await as("HEAD", "update nutri_plans set message = 'x' where id = $1", [made])).affectedRows).toBe(0);
    expect((await as("NUTRI", "update nutri_plans set deleted = true where id = $1", [made])).affectedRows).toBe(1);
    expect((await rows("NUTRI", "select 1 from nutri_notes where user_id = $1 and kind = 'private'", [id.get("MILAN")])).length).toBeGreaterThan(1);
  });
  it("giving and taking back moves the right to change along, not the data", async () => {
    const plans = await count("HEAD", "nutri_plans", "OSCAR");
    await refused(addPlan("NUTRI", "OSCAR", shift(41))); await give("HEAD", "OSCAR", true);
    await refused(addPlan("HEAD", "OSCAR", shift(41))); await addPlan("NUTRI", "OSCAR", shift(41));
    await give("HEAD", "OSCAR", false);
    await refused(addPlan("NUTRI", "OSCAR", shift(42))); await addPlan("HEAD", "OSCAR", shift(42));
    expect(await count("HEAD", "nutri_plans", "OSCAR")).toBe(plans + 2);
  });
  it("their own coach or the head coach gives and takes back, nobody else", async () => {
    for (const [who, of] of [["TRAIN", "LENA"], ["NUTRI", "LENA"], ["NUTRI", "MILAN"], ["LENA", "LENA"], ["YUNA", "YUNA"]]) await refused(give(who, of, who !== "NUTRI" || of !== "MILAN"));
    await give("HEAD", "YUNA", false); expect(await count("NUTRI", "nutri_entries", "YUNA")).toBe(0);
    await give("TRAIN", "YUNA", true); expect(await count("NUTRI", "nutri_entries", "YUNA")).toBeGreaterThan(0);
    await give("HEAD", "NUTRI", true); expect((await db.query("select nutrition from app_profiles where code = 'NUTRI'")).rows[0].nutrition).toBe(false); // athletes only
  });
  it("0029 can be run again and touches no data", async () => {
    const snap = async () => JSON.stringify([(await db.query("select * from app_profiles order by code")).rows, (await db.query("select * from nutri_plans order by id")).rows, (await db.query("select * from nutri_settings order by user_id")).rows, (await db.query("select user_id, md5(data::text) m from app_state order by 1")).rows]), before = await snap();
    const sql = readFileSync(new URL("../supabase/migrations/0029_nutritionist_leads.sql", import.meta.url), "utf8"); await db.exec(sql); await db.exec(sql); expect(await snap()).toBe(before);
    expect(sql.replace(/--.*$/gm, "").toLowerCase()).not.toMatch(/drop (table|column|schema|function)|truncate|delete from|alter (table|column)/);
  });
});

describe("notes", () => {
  it("an athlete never sees private notes; every nutrition coach of theirs does", async () => {
    const seen = await rows("LENA", "select kind from nutri_notes where week is null"); expect(seen.length).toBe(2); expect(seen.every((n) => n.kind === "message")).toBe(true);
    expect((await rows("FOOD", "select 1 from nutri_notes where kind = 'private' and user_id = $1", [id.get("LENA")])).length).toBe(1);
  });
  it("nobody writes in someone else's name", async () => {
    await refused(addNote("LENA", "LENA", "message", false)); // pretending to be the coach
    await refused(addNote("LENA", "LENA", "private", true));
    await refused(addNote("HEAD", "LENA", "message", true)); // pretending to be the athlete
    await refused(addNote("HEAD", "LENA", "message", false, "FOOD"));
    await addNote("LENA", "LENA", "message", true); await addNote("HEAD", "LENA", "private", false);
  });
  it("the other side can mark a message as seen, not change its words", async () => {
    const [n] = await rows("LENA", "select id from nutri_notes where not from_athlete");
    expect((await as("LENA", "update nutri_notes set seen_at = now(), client_at = 5 where id = $1", [n.id])).affectedRows).toBe(1);
    await refused(as("LENA", "update nutri_notes set text = 'changed', client_at = 6 where id = $1", [n.id]));
  });
});

describe("the food database", () => {
  const add = (who, owner, over = {}) => { const f = { name: "X", barcode: null, kcal: 100, protein: 5, ...over }; return as(who, "insert into nutri_foods (owner, name, barcode, kcal, protein, carbs, fat) values ($1,$2,$3,$4,$5,5,5)", [owner ? id.get(owner) : null, f.name, f.barcode, f.kcal, f.protein]); };
  it("only nutrition coaches keep the shared list", async () => {
    await add("HEAD", null, { name: "Shared" }); await add("NUTRI", null, { name: "Shared 2" });
    await refused(add("TRAIN", null)); await refused(add("LENA", null));
    expect((await as("LENA", "update nutri_foods set kcal = 1 where owner is null")).affectedRows).toBe(0);
  });
  it("an athlete's own food stays between them and their nutrition coach", async () => {
    await add("LENA", "LENA", { name: "Mine" });
    await refused(add("LENA", "MILAN"));
    const sees = async (who) => (await rows(who, "select 1 from nutri_foods where name = 'Mine'")).length;
    expect([await sees("LENA"), await sees("HEAD"), await sees("MILAN"), await sees("TRAIN")]).toEqual([1, 1, 0, 0]);
  });
  it("one barcode belongs to one active product; archiving frees it", async () => {
    const code = "4006381333931";
    await add("HEAD", null, { name: "First", barcode: code });
    await refused(add("HEAD", null, { name: "Second", barcode: code }));
    await as("HEAD", "update nutri_foods set archived = true where barcode = $1", [code]);
    await add("HEAD", null, { name: "Second", barcode: code });
  });
  it("refuses impossible barcodes and values, and can't be deleted from the app", async () => {
    await refused(add("HEAD", null, { barcode: "4006381333932" })); await refused(add("HEAD", null, { barcode: "123" }));
    await refused(add("HEAD", null, { kcal: 2000 })); await refused(add("HEAD", null, { protein: 120 }));
    expect((await as("HEAD", "delete from nutri_foods")).affectedRows).toBe(0);
  });
});

describe("rights themselves", () => {
  const set = (who, target, what, val) => as(who, "select app_set_access($1, $2, $3)", [id.get(target), what, val]);
  it("nobody can give themself anything", async () => {
    for (const who of ["TRAIN", "FOOD", "LENA", "NUTRI"]) {
      expect((await as(who, "update app_profiles set admin = true, nutrition_coach = true, training = true where user_id = $1", [id.get(who)])).affectedRows).toBe(0);
      await refused(set(who, "TRAIN", "nutrition_coach", true));
    }
    await refused(set("LENA", "LENA", "tracking", false)); await refused(set("HEAD", "TESS", "admin", true));
  });
  it("a coach manages their own athletes, the head coach also the staff", async () => {
    await refused(set("TRAIN", "LENA", "tracking", false));
    await refused(set("TRAIN", "YUNA", "tracking", false)); await set("HEAD", "YUNA", "tracking", true);
    await set("TRAIN", "YUNA", "training", true);
    await set("HEAD", "TRAIN", "nutrition_coach", true);
    expect(await count("TRAIN", "nutri_entries", "YUNA")).toBeGreaterThan(0);
    await set("HEAD", "TRAIN", "nutrition_coach", false);
    expect(await count("TRAIN", "nutri_entries", "YUNA")).toBe(0);
  });
  it("only the head coach gives an athlete the module, and the nutritionist's tick doesn't", async () => {
    await refused(set("TRAIN", "YUNA", "tracking", false)); await refused(set("NUTRI", "TESS", "tracking", true)); await refused(set("TESS", "TESS", "tracking", true)); await refused(set("HEAD", "TESS", "nutrition", true));
    await as("HEAD", "select app_set_nutrition($1, true)", [id.get("TESS")]); // followed by the nutritionist, as before
    expect((await rows("TESS", "select nutrition, tracking from app_profiles where user_id = $1", [id.get("TESS")]))[0]).toEqual({ nutrition: true, tracking: false });
    await refused(addEntry("TESS", "TESS"));
    expect((await rows("NUTRI", "select 1 from app_state where user_id = $1", [id.get("TESS")])).length).toBe(1);
    await set("HEAD", "TESS", "tracking", true); await addEntry("TESS", "TESS");
    expect(await count("NUTRI", "nutri_entries", "TESS")).toBe(1);
    await as("HEAD", "select app_set_nutrition($1, false)", [id.get("TESS")]); // the nutritionist stops, the module stays
    expect(await count("NUTRI", "nutri_entries", "TESS")).toBe(0); expect(await count("HEAD", "nutri_entries", "TESS")).toBe(1);
    await set("HEAD", "TESS", "tracking", false); await refused(addEntry("TESS", "TESS"));
    expect(await count("TESS", "nutri_entries", "TESS")).toBe(1); // off = hidden, never deleted
  });
  it("an athlete keeps at least one module", async () => { await refused(set("HEAD", "TESS", "training", false)); await refused(set("HEAD", "MILAN", "tracking", false)); });
  it("a Nutrition-only coach can't change training data, others still can", async () => {
    const upd = (who, of) => as(who, "update app_state set data = data where user_id = $1", [id.get(of)]);
    await refused(upd("FOOD", "LENA").then((r) => { if (!r.affectedRows) throw new Error("0 rows"); }));
    expect((await upd("HEAD", "LENA")).affectedRows).toBe(1);
    expect((await upd("LENA", "LENA")).affectedRows).toBe(1);
    expect((await upd("FOOD", "FOOD")).affectedRows).toBe(1);
    expect((await rows("FOOD", "select 1 from app_state where user_id = $1", [id.get("LENA")])).length).toBe(1);
  });
});

describe("giving an athlete to another coach", () => {
  const move = (who, of, to) => as(who, "select app_move_athlete($1, $2)", [id.get(of), id.get(to)]);
  const coachOf = async (code) => (await db.query("select c.code from app_profiles a join app_profiles c on c.user_id = a.coach_user_id where a.code = $1", [code])).rows[0].code;
  const row = async (code) => (await db.query("select data from app_state where user_id = $1", [id.get(code)])).rows[0]?.data ?? {};
  const put = (code, data) => db.query("insert into app_state (user_id, data) values ($1, $2) on conflict (user_id) do update set data = excluded.data", [id.get(code), JSON.stringify(data)]);
  const entry = (n, updatedAt) => ({ program: { athleteId: "TESS", name: n, mesocycles: [] }, updatedAt });

  it("only their own coach or the head coach can, and only to a coach", async () => {
    await refused(move("TRAIN", "TESS", "TRAIN")); // taking someone
    await refused(move("TESS", "TESS", "TRAIN"));
    await refused(move("NUTRI", "TESS", "TRAIN"));
    await refused(as(null, "select app_move_athlete($1, $2)", [id.get("TESS"), id.get("TRAIN")]));
    await refused(move("HEAD", "TESS", "LENA"));
    await refused(move("HEAD", "TRAIN", "HEAD"));
    expect(await coachOf("TESS")).toBe("HEAD");
  });
  it("takes the program along, keeps the athlete's data and the old copy, and never drops the other version", async () => {
    const own = JSON.stringify(await row("TESS")), headBefore = await row("HEAD"), trainBefore = await row("TRAIN");
    await put("HEAD", { ...headBefore, coachPrograms: { ...headBefore.coachPrograms, TESS: entry("new", "2026-12-20T10:00:00.000Z") } });
    await put("TRAIN", { keep: 1, coachPrograms: { YUNA: entry("yuna", "2026-12-01T00:00:00.000Z"), TESS: entry("older", "2026-11-01T00:00:00.000Z") } });
    await as("HEAD", "insert into app_shared_athletes (athlete_user_id, coach_user_id) values ($1, $2) on conflict do nothing", [id.get("TESS"), id.get("TRAIN")]);
    await move("HEAD", "TESS", "TRAIN");
    expect(await coachOf("TESS")).toBe("TRAIN");
    const t = await row("TRAIN");
    expect([t.keep, t.coachPrograms.YUNA.program.name, t.coachPrograms.TESS.program.name, t.coachProgramsConflicts.TESS.map((e) => e.program.name)]).toEqual([1, "yuna", "new", ["older"]]);
    expect((await row("HEAD")).coachPrograms.TESS.program.name).toBe("new");
    expect(JSON.stringify(await row("TESS"))).toBe(own);
    expect((await db.query("select count(*)::int n from app_shared_athletes where athlete_user_id = $1 and coach_user_id = $2", [id.get("TESS"), id.get("TRAIN")])).rows[0].n).toBe(0);
    // The old coach can look, not write; the new one can.
    expect((await as("HEAD", "update app_state set data = data where user_id = $1", [id.get("TESS")])).affectedRows ?? 0).toBe(0);
    expect((await as("TRAIN", "update app_state set data = data where user_id = $1", [id.get("TESS")])).affectedRows).toBe(1);
    // And back, by the new coach: a newer program on the other side stays.
    await put("HEAD", { ...(await row("HEAD")), coachPrograms: { TESS: entry("newest", "2026-12-25T00:00:00.000Z") } });
    await move("TRAIN", "TESS", "HEAD");
    expect([await coachOf("TESS"), (await row("HEAD")).coachPrograms.TESS.program.name]).toEqual(["HEAD", "newest"]);
    await put("HEAD", headBefore); await put("TRAIN", trainBefore);
  });

  describe("when the new coach already writes a program (0030)", () => {
    const to = (who, of, coach, keep) => as(who, "select app_move_athlete_to($1, $2, $3)", [id.get(of), id.get(coach), keep]);
    const look = async (who, of, coach) => (await as(who, "select app_move_look($1, $2) r", [id.get(of), id.get(coach)])).rows[0].r;
    const prog = (n, starts, updatedAt) => ({ program: { athleteId: "TESS", name: n, mesocycles: [{ weeks: [...starts.map((startDate) => ({ startDate, days: [{ exercises: [{ name: "SQUAT" }] }] })), { startDate: "2027-05-03", days: [{ rest: true, exercises: [] }] }] }] }, updatedAt });
    let headBefore, trainBefore;
    const start = async () => {
      headBefore = await row("HEAD"); trainBefore = await row("TRAIN");
      // The old coach's copy is the last one changed, but the new coach has the weeks that are still to come.
      await put("HEAD", { ...headBefore, coachPrograms: { ...headBefore.coachPrograms, TESS: prog("old coach", ["2026-12-07"], "2026-12-30T10:00:00.000Z") } });
      await put("TRAIN", { keep: 1, coachPrograms: { YUNA: entry("yuna", "2026-12-01T00:00:00.000Z"), TESS: prog("in use", ["2026-12-07", "2026-12-28", "2027-01-04"], "2026-12-28T10:00:00.000Z") } });
    };
    const end = async () => { await db.query("update app_profiles set coach_user_id = $1 where code = 'TESS'", [id.get("HEAD")]); await put("HEAD", headBefore); await put("TRAIN", trainBefore); };

    it("only who may move can look or move, and looking changes nothing", async () => {
      await start();
      for (const who of ["TRAIN", "TESS", "NUTRI", null]) { await refused(look(who, "TESS", "TRAIN")); await refused(to(who, "TESS", "TRAIN", true)); }
      await refused(to("HEAD", "TESS", "LENA", true)); await refused(to("HEAD", "TESS", "TRAIN", null));
      await refused(as("HEAD", "select app_program_sum('{}'::jsonb)"));
      expect(await look("HEAD", "TESS", "TRAIN")).toEqual({ old: { at: "2026-12-30T10:00:00.000Z", weeks: 1, last: "2026-12-07" }, new: { at: "2026-12-28T10:00:00.000Z", weeks: 3, last: "2027-01-04" } });
      expect((await look("HEAD", "TESS", "FOOD")).new).toMatchObject({ weeks: 0, last: null });
      expect(await coachOf("TESS")).toBe("HEAD");
      await end();
    });
    it("keep: the program of the new coach stays to the letter, also when the other copy was changed later", async () => {
      await start(); const own = JSON.stringify(await row("TESS")), head = JSON.stringify(await row("HEAD")), train = JSON.stringify(await row("TRAIN"));
      await to("HEAD", "TESS", "TRAIN", true);
      expect([await coachOf("TESS"), JSON.stringify(await row("TRAIN")) === train, JSON.stringify(await row("HEAD")) === head, JSON.stringify(await row("TESS")) === own]).toEqual(["TRAIN", true, true, true]);
      await end();
    });
    it("don't keep: the old coach's goes along and the other one is put aside", async () => {
      await start(); await to("HEAD", "TESS", "TRAIN", false);
      const t = await row("TRAIN");
      expect([t.keep, t.coachPrograms.YUNA.program.name, t.coachPrograms.TESS.program.name, t.coachProgramsConflicts.TESS.map((e) => e.program.name)]).toEqual([1, "yuna", "old coach", ["in use"]]);
      await end();
    });
    it("keep without anything to keep: the program goes along", async () => {
      await start(); await put("TRAIN", {}); await to("HEAD", "TESS", "TRAIN", true);
      expect((await row("TRAIN")).coachPrograms.TESS.program.name).toBe("old coach");
      await end();
    });
    it("can be run again and touches no data", async () => {
      const all = async () => JSON.stringify((await db.query("select user_id, data from app_state order by user_id")).rows), before = await all();
      await db.exec(readFileSync(new URL("../supabase/migrations/0030_move_keeps_program.sql", import.meta.url), "utf8"));
      expect(await all()).toBe(before);
    });
  });
});

describe("leaving", () => {
  it("wiping removes all of my food data, nobody else's, and keeps training and weight", async () => {
    const other = await count("LENA", "nutri_entries", "LENA");
    await as("OSCAR", "select nutri_delete_my_data()");
    for (const t of ["nutri_entries", "nutri_days", "nutri_plans", "nutri_notes", "nutri_recipes", "nutri_settings"]) expect((await db.query(`select count(*)::int as n from ${t} where user_id = $1`, [id.get("OSCAR")])).rows[0].n).toBe(0);
    expect(await count("LENA", "nutri_entries", "LENA")).toBe(other);
    expect((await rows("OSCAR", "select jsonb_array_length(data->'bwEntries') as n from app_state"))[0].n).toBeGreaterThan(5);
  });
});

describe("drafts of the coach (0032)", () => {
  const put = (who, of, item = "guide:food") => as(who, "insert into nutri_drafts (user_id, item, data) values ($1, $2, '{}') on conflict (user_id, item) do update set data = excluded.data", [id.get(of), item]);
  it("only who may change the nutrition writes them, and the athlete never sees one", async () => {
    await put("HEAD", "LENA"); expect(await count("HEAD", "nutri_drafts", "LENA")).toBe(1); expect(await count("LENA", "nutri_drafts", "LENA")).toBe(0); expect((await as("LENA", "delete from nutri_drafts")).affectedRows).toBe(0);
    for (const [who, of] of [["LENA", "LENA"], ["TRAIN", "LENA"], ["FOOD", "OSCAR"], ["HEAD", "MILAN"], [null, "LENA"]]) await refused(put(who, of)); // MILAN is with the nutritionist
    await put("NUTRI", "MILAN"); expect(await count("HEAD", "nutri_drafts", "MILAN")).toBe(0); await refused(put("HEAD", "LENA", "guide:else")); await refused(put("HEAD", "LENA", "anything"));
    expect((await as("HEAD", "delete from nutri_drafts")).affectedRows).toBe(1); await as("NUTRI", "delete from nutri_drafts");
  });
});

describe("the migration itself", () => {
  it("changes nothing for existing accounts and can be run twice", async () => {
    const old = await openDb({ upTo: "0020_lock_roles" });
    const uid = randomUUID(), coach = randomUUID();
    await old.query("insert into auth.users (id, email) values ($1, 'a@x'), ($2, 'b@x')", [uid, coach]);
    await old.query("insert into app_profiles (user_id, role, code, name, coach_user_id) values ($2, 'coach', 'C', 'Noa Test', null), ($1, 'athlete', 'A', 'A', $2)", [uid, coach]);
    await old.query("insert into app_state (user_id, data) values ($1, '{\"programLogs\": {\"2026-01-01\": {\"sets\": {\"0_0\": {\"weightKg\": 100}}}}}')", [uid]);
    const snap = async () => JSON.stringify((await old.query("select user_id, role, code, name, coach_user_id, nutrition from app_profiles order by code")).rows) + JSON.stringify((await old.query("select * from app_state")).rows);
    const before = await snap(), sql = readFileSync(new URL("../supabase/migrations/0021_nutrition.sql", import.meta.url), "utf8");
    await old.exec(sql); expect(await snap()).toBe(before);
    await old.exec(sql); expect(await snap()).toBe(before);
    expect((await old.query("select training, nutrition_coach, admin from app_profiles order by code")).rows).toEqual([{ training: true, nutrition_coach: false, admin: false }, { training: true, nutrition_coach: true, admin: true }]);
    await old.close();
  }, 60_000);
  it("0021 to 0025 on a database like the live one: every row stays, nobody gets the module", async () => {
    const old = await openDb({ upTo: "0020_lock_roles" }), uid = randomUUID(), nutri = randomUUID();
    await old.query("insert into auth.users (id, email) values ($1, 'a@x'), ($2, 'n@x')", [uid, nutri]);
    await old.query("insert into app_profiles (user_id, role, code, name, nutrition) values ($1, 'athlete', 'A', 'A', true), ($2, 'nutritionist', 'N', 'N', false)", [uid, nutri]);
    await old.query("insert into app_state (user_id, data) values ($1, '{\"programLogs\": {\"2026-01-01\": 1}, \"streak\": 3}')", [uid]);
    const snap = async () => JSON.stringify([(await old.query("select user_id, role, code, name, coach_user_id, nutrition from app_profiles order by code")).rows, (await old.query("select * from app_state")).rows]), before = await snap();
    for (const twice of [1, 2]) { for (const f of ["0021_nutrition", "0022_food_barcodes", "0023_checkin_mealplans", "0024_guidelines_recipes", "0025_tracking"]) await old.exec(readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), "utf8")); expect(await snap(), `run ${twice}`).toBe(before); }
    expect((await old.query("select tracking from app_profiles where code = 'A'")).rows).toEqual([{ tracking: false }]);
    expect((await asUser(old, uid, (tx) => tx.query("select nutri_enabled() as on"))).rows).toEqual([{ on: false }]);
    expect((await asUser(old, uid, (tx) => tx.query("update app_state set data = data || '{\"x\": 1}'"))).affectedRows).toBe(1); // training still saves
    await old.close();
  }, 60_000);
  it("0031 only adds a function, twice is fine", async () => {
    const sql = readFileSync(new URL("../supabase/migrations/0031_verify_food.sql", import.meta.url), "utf8"), n = async () => (await db.query("select count(*)::int as n, max(client_at)::text as m from nutri_foods")).rows[0], had = await n();
    await db.exec(sql); expect(await n()).toEqual(had); expect(sql.replace(/--.*$/gm, "")).not.toMatch(/drop |truncate|delete from|alter table/);
  });
  it("0032 only adds a table, twice is fine", async () => {
    const sql = readFileSync(new URL("../supabase/migrations/0032_nutrition_drafts.sql", import.meta.url), "utf8"), n = async () => (await db.query("select (select count(*) from nutri_plans)::int as p, (select count(*) from nutri_drafts)::int as d, (select count(*) from nutri_settings)::int as s")).rows[0], had = await n();
    await db.exec(sql); expect(await n()).toEqual(had); expect(sql.replace(/--.*$/gm, "")).not.toMatch(/drop (table|function|column)|truncate|delete from|alter column/);
  });
  it("contains nothing destructive", () => {
    const sql = ["0021_nutrition", "0022_food_barcodes", "0023_checkin_mealplans", "0024_guidelines_recipes", "0025_tracking"].map((f) => readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), "utf8")).join("\n").replace(/--.*$/gm, "").toLowerCase();
    expect(sql).not.toMatch(/drop (table|column|schema|function)|truncate|alter column|drop constraint/);
    const wipes = [...sql.matchAll(/delete from (\w+)/g)].map((m) => m[1]); expect(wipes.every((t) => t.startsWith("nutri_"))).toBe(true);
  });
});
