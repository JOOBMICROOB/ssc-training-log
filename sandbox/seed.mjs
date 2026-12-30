/**
 * Fictional people for the sandbox. Nobody here exists; the passwords only work on the
 * local test database. Everything is dated from today, so it always looks fresh:
 * `npm run sandbox:reset` starts over.
 */
import { randomUUID } from "node:crypto";
import { createUser } from "./backend.mjs";
import { FOODS } from "./foods.mjs";

export const PASSWORD = "sandbox-123"; // every test account
export const STAFF = [
  { email: "head@sandbox.test", code: "HEAD", name: "Robin Head", role: "coach", training: true, nutrition_coach: true, admin: true, what: "Head coach: Training + Nutrition, and decides who may do what" },
  { email: "trainer@sandbox.test", code: "TRAIN", name: "Charlie Trainer", role: "coach", training: true, nutrition_coach: false, admin: false, what: "Coach with Training only" },
  { email: "food@sandbox.test", code: "FOOD", name: "Sam Food", role: "coach", training: false, nutrition_coach: true, admin: false, what: "Coach with Nutrition only (Lena and Milan are shared with them)" },
  { email: "nutritionist@sandbox.test", code: "NUTRI", name: "Kim Nutritionist", role: "nutritionist", training: true, nutrition_coach: true, admin: false, what: "Nutritionist: sets the nutrition of Milan and Yuna, reads their training" },
];
export const ATHLETES = [
  { code: "LENA", name: "Lena Prep", coach: "HEAD", training: true, nutrition: true, what: "Both modules. Meet prep, a bit over the −69 class, logs well" },
  { code: "MILAN", name: "Milan Food", coach: "HEAD", training: false, nutrition: true, byKim: true, what: "Nutrition only, coached by Kim: Robin follows along. Losing weight, no training program" },
  { code: "TESS", name: "Tess Training", coach: "HEAD", training: true, nutrition: false, what: "Training only: sees the app exactly as it is today" },
  { code: "OSCAR", name: "Oscar Gain", coach: "HEAD", training: true, nutrition: true, what: "Both. Offseason, logs half the days, sent a message" },
  { code: "NOOR", name: "Noor New", coach: "HEAD", training: true, nutrition: true, what: "Both, brand new: nothing logged yet, no plan" },
  { code: "YUNA", name: "Yuna Other", coach: "TRAIN", training: true, nutrition: true, byKim: true, what: "Athlete of the other coach: must stay invisible to Sam and Robin's food side" },
];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const T0 = new Date(); T0.setHours(12, 0, 0, 0);
const day = (n) => { const d = new Date(T0); d.setDate(d.getDate() + n); return iso(d); };
const wd = (date) => new Date(`${date}T12:00:00`).getDay();
// The same "random" numbers every time.
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

const trainsOn = (date) => [1, 3, 5].includes(wd(date));

/* ------------------------------------------------------------------- training --- */
const set = (reps, rpe, load) => ({ targetReps: String(reps), targetRpe: String(rpe), requiresRpe: true, ...(load ? { targetLoad: String(load) } : {}) });
const ex = (name, mainLift, sets, competition = false) => ({ name, mainLift, kind: mainLift ? "compound" : "accessory", scheme: mainLift ? "Compound · log every set" : "Accessory", clip: false, sets, competition });
const REST = { rest: true, exercises: [] };
const week = (w) => [REST,
  { rest: false, exercises: [ex("SQUAT", "squat", [set(1, 7 + w * 0.5), set(4, 7), set(4, 7)], true), ex("BENCH PRESS", "bench", [set(5, 7), set(5, 7), set(5, 7)], true), ex("LEG CURL", null, [set(12, 8), set(12, 8)])] },
  REST,
  { rest: false, exercises: [ex("DEADLIFT", "deadlift", [set(1, 7 + w * 0.5), set(3, 7), set(3, 7)], true), ex("CHEST SUPPORTED ROW", null, [set(10, 8), set(10, 8), set(10, 8)])] },
  REST,
  { rest: false, exercises: [ex("BENCH PRESS", "bench", [set(1, 7.5), set(4, 7.5), set(4, 7.5)], true), ex("PAUSED SQUAT", "squat", [set(4, 7), set(4, 7)]), ex("LATERAL RAISE", null, [set(15, 9), set(15, 9)])] },
  REST];
function dashboard(p) {
  const back = (wd(day(0)) + 6) % 7, monday = -back; // this week's Monday
  const publishedWeeks = {}, programLogs = {}, loggedDays = {};
  if (p.program) for (let w = -7; w <= 2; w++) {
    const start = day(monday + w * 7), tpl = week(((w + 8) % 4)), block = w < -3 ? "VOLUME BLOCK" : "STRENGTH BLOCK";
    publishedWeeks[start] = { week: tpl, blockName: block, weekName: `Week ${((w + 7) % 4) + 1}` };
    for (let i = 0; i < 7; i++) {
      const n = monday + w * 7 + i, date = day(n), t = tpl[wd(date)];
      if (n >= 0 || t.rest) continue;
      const base = { squat: p.kg * 1.7, bench: p.kg * 1.05, deadlift: p.kg * 2 }, sets = {};
      t.exercises.forEach((e, ei) => e.sets.forEach((s, si) => { const r = +s.targetReps; sets[`${ei}_${si}`] = { weightKg: Math.round(((base[e.mainLift] ?? 40) * (1 - r * 0.028) + w) / 2.5) * 2.5, rpe: +s.targetRpe }; }));
      programLogs[date] = { sets, sessionRpe: 7, pain: 1, finished: true, startedAt: Date.parse(`${date}T17:00:00`), editedAt: Date.parse(`${date}T18:20:00`) };
      loggedDays[date] = t;
    }
  }
  const keys = Object.keys(publishedWeeks).sort(), thisWeek = publishedWeeks[day(monday)];
  return {
    weekStartsOn: 1, blockStart: keys[0] ?? null, program: { blockName: thisWeek?.blockName ?? "", weekName: thisWeek?.weekName },
    athlete: { firstName: p.name.split(" ")[0].toUpperCase(), welcomeSub: "", sex: p.sex, age: "27", goalClass: p.cls ?? "", bodyweightTile: "", trainingAge: "4 years" },
    bwEntries: p.weights, publishedWeeks, programWeek: thisWeek?.week, programLogs, loggedDays, optedInComps: p.meets ?? [],
    compPr: p.program ? { squat: String(Math.round(p.kg * 1.75)), bench: String(Math.round(p.kg * 1.08)), deadlift: String(Math.round(p.kg * 2.05)) } : undefined,
  };
}
/** A believable scale: a slow trend, daily water, some skipped days. */
function weights(seed, from, perWeek, days, skip) {
  const r = rng(seed), out = [];
  for (let n = -days; n <= -1; n++) {
    const kg = from + (perWeek * (n + days)) / 7 + (r() - 0.5) * 1.3;
    if (r() > skip) out.push({ date: day(n), kg: Math.round(kg * 10) / 10, at: Date.parse(`${day(n)}T07:15:00`) });
  }
  return out;
}

/* ------------------------------------------------------------------ nutrition --- */
const food = (name) => { const f = FOODS.find((x) => x.name === name); if (!f) throw new Error(`no test food ${name}`); return f; };
const item = (name, amount) => { const f = food(name); return { food_id: f.id, recipe_id: null, name: f.name, brand: f.brand, amount, unit: f.unit, basis: 100, serving_size: f.serving_size, serving_label: f.serving_label, nutrients: { kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, sat_fat: f.sat_fat, sugars: f.sugars, fiber: f.fiber, salt: f.salt } }; };
const MENU = {
  breakfast: [[["Rolled oats", 70], ["Semi-skimmed milk", 250], ["Banana", 120], ["Whey protein vanilla", 30]], [["Wholegrain bread", 105], ["Young cheese slices", 50], ["Egg", 116]], [["Skyr plain", 250], ["Granola with nuts", 60], ["Blueberries, frozen", 80]]],
  lunch: [[["Wholegrain bread", 140], ["Turkey slices", 80], ["Cottage cheese", 100], ["Tomato", 80]], [["Wrap, wholegrain", 124], ["Tuna in water", 104], ["Kidney beans, tin", 100]], [["Pasta, dry", 80], ["Chicken breast, raw", 150], ["Tomato sauce", 125]]],
  dinner: [[["White rice, dry", 90], ["Chicken breast, raw", 180], ["Mixed stir-fry vegetables", 250], ["Olive oil", 10]], [["Potatoes, boiled", 350], ["Salmon fillet, raw", 150], ["Broccoli", 200], ["Butter", 10]], [["Pasta, dry", 100], ["Lean minced beef, raw", 150], ["Tomato sauce", 200]]],
  snacks: [[["Low-fat quark", 250], ["Apple", 150]], [["Whey protein vanilla", 30], ["Rice cakes", 24], ["Strawberry jam", 20]], [["Mixed nuts, unsalted", 30], ["Greek yoghurt 10%", 150]]],
};
const T = (kcal, protein, fat, water) => ({ kcal, protein, fat, carbs: Math.round((kcal - 4 * protein - 9 * fat) / 4), water });

/** A test database made earlier also gets the products that were added to foods.mjs since. */
export async function addNewFoods(db) {
  const rows = FOODS.map((f) => ({ ...f, owner: null, micros: {}, archived: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), client_at: 1 })), cols = Object.keys(rows[0]).join(", ");
  const { rows: added } = await db.query(`insert into nutri_foods (${cols}) select ${cols} from jsonb_populate_recordset(null::nutri_foods, $1::text::jsonb) on conflict do nothing returning name`, [JSON.stringify(rows)]);
  return added.map((r) => r.name);
}

export async function seed(db) {
  const id = new Map();
  for (const s of STAFF) {
    id.set(s.code, await createUser(db, { email: s.email, password: PASSWORD }));
    await db.query("insert into app_profiles (user_id, role, code, name, training, nutrition_coach, admin) values ($1,$2,$3,$4,$5,$6,$7)", [id.get(s.code), s.role, s.code, s.name, s.training, s.nutrition_coach, s.admin]);
    await db.query("insert into app_state (user_id, data) values ($1, $2::text::jsonb)", [id.get(s.code), JSON.stringify(s.role === "coach" ? { noticesSent: ["profileReset-2026-10", "updates-2026-10-30", "v2-2026-12-28"] } : {})]);
  }
  for (const a of ATHLETES) {
    id.set(a.code, await createUser(db, { email: `${a.code.toLowerCase()}@ssc.app`, password: PASSWORD, meta: { role: "athlete", code: a.code, name: a.name, coach_user_id: id.get(a.coach) } }));
    await db.query("update app_profiles set training = $2, tracking = $3, nutrition = $4 where user_id = $1", [id.get(a.code), a.training, a.nutrition, !!a.byKim]);
  }
  for (const a of ["LENA", "MILAN"]) await db.query("insert into app_shared_athletes (athlete_user_id, coach_user_id) values ($1, $2)", [id.get(a), id.get("FOOD")]);

  // The next meet on the calendar far enough away to prepare for.
  const meet = { id: "sandbox-meet", name: "Sandbox Open", date: day(61), location: "Test hall", level: "national", events: "Classic powerlifting", note: "Fictional meet, only in the test database", going: 0 };
  await db.query("insert into app_shared (key, data) values ('competitions', $1::text::jsonb) on conflict (key) do update set data = excluded.data", [JSON.stringify([meet])]);

  const W = { LENA: weights(7, 71.6, -0.2, 84, 0.15), MILAN: weights(11, 96.8, -0.55, 70, 0.25), OSCAR: weights(5, 88.4, 0.18, 60, 0.5), TESS: weights(3, 62.5, 0, 40, 0.5), YUNA: weights(9, 57.4, 0, 30, 0.4), NOOR: [] };
  const dash = {
    LENA: dashboard({ name: "Lena", sex: "female", cls: "69 KG", kg: 70, program: true, weights: W.LENA, meets: ["sandbox-meet"] }),
    MILAN: dashboard({ name: "Milan", sex: "male", kg: 93, weights: W.MILAN }),
    TESS: dashboard({ name: "Tess", sex: "female", cls: "63 KG", kg: 62, program: true, weights: W.TESS }),
    OSCAR: dashboard({ name: "Oscar", sex: "male", cls: "93 KG", kg: 89, program: true, weights: W.OSCAR }),
    NOOR: dashboard({ name: "Noor", sex: "female", cls: "57 KG", kg: 58, program: true, weights: W.NOOR }),
    YUNA: dashboard({ name: "Yuna", sex: "female", cls: "57 KG", kg: 57, program: true, weights: W.YUNA }),
  };
  for (const [code, d] of Object.entries(dash)) await db.query("insert into app_state (user_id, data) values ($1, $2::text::jsonb) on conflict (user_id) do update set data = excluded.data", [id.get(code), JSON.stringify(d)]);

  const put = async (table, rows) => { for (let i = 0; i < rows.length; i += 400) { const part = rows.slice(i, i + 400), cols = Object.keys(part[0]).join(", "); await db.query(`insert into ${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::${table}, $1::text::jsonb)`, [JSON.stringify(part)]); } };
  const common = { micros: {}, archived: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), client_at: 1 };
  await put("nutri_foods", FOODS.map((f) => ({ ...common, ...f, owner: null })));
  await put("nutri_foods", [{ ...common, id: randomUUID(), owner: id.get("LENA"), name: "Grandma's banana bread", brand: "", barcode: null, category: "Snacks & sweets", unit: "g", package_size: null, package_label: "", serving_size: 60, serving_label: "slice", kcal: 285, protein: 5.5, carbs: 42, fat: 10, sat_fat: 1.8, sugars: 19, fiber: 3, salt: 0.5, source: "", is_test: false },
    { ...common, id: randomUUID(), owner: id.get("OSCAR"), name: "Protein pudding chocolate", brand: M_BRAND, barcode: "2000000009995", category: "Dairy & eggs", unit: "g", package_size: 200, package_label: "cup", serving_size: 200, serving_label: "cup", kcal: 76, protein: 10, carbs: 6.2, fat: 1.2, sat_fat: 0.8, sugars: 4.5, fiber: 0.6, salt: 0.15, source: "Scanned label", is_test: false }]);

  const plan = (who, from, phase, label, targets, extra = {}) => ({ id: randomUUID(), user_id: id.get(who), valid_from: day(from), phase, label, targets, schedule: {}, goal: {}, message: "", created_by: id.get("HEAD"), deleted: false, client_at: 1, updated_at: new Date().toISOString(), ...extra });
  await put("nutri_plans", [
    plan("LENA", -84, "offseason", "Offseason", { base: T(2350, 135, 70, 2500) }),
    plan("LENA", -35, "prep", "Towards the Sandbox Open", { base: T(2100, 145, 62, 2500), training: T(2200, 145, 62, 2750), rest: T(1950, 145, 65, 2250), meet: T(2600, 130, 60, 3000) }, { goal: { kg: 69, by: day(61), rate: -0.25 }, message: "Small deficit, most carbs around training. Keep the steps up and don't chase the scale day to day." }),
    plan("MILAN", -70, "lose", "Steady loss", { base: T(2350, 175, 75, 3000), training: T(2500, 175, 75, 3000), rest: T(2250, 175, 75, 3000) }, { schedule: { training: [1, 3, 6] }, goal: { kg: 88, rate: -0.5 }, message: "Protein first, the rest follows." }),
    plan("OSCAR", -50, "gain", "Slow gain", { base: T(3150, 180, 95, 3000), rest: T(2950, 180, 100, 3000), training: T(3250, 180, 95, 3000) }, { goal: { rate: 0.25 } }),
    plan("YUNA", -30, "maintain", "Maintenance", { base: T(2000, 115, 65, 2000) }),
  ]);

  const entries = [], days = [];
  const eat = (who, seedNr, target, nDays, how) => {
    const r = rng(seedNr);
    for (let n = -nDays; n <= 0; n++) {
      const date = day(n), kind = n === 0 ? "today" : how(n, r);
      if (kind === "none") continue;
      const meals = kind === "part" ? ["breakfast"] : kind === "today" ? ["breakfast", "lunch"] : ["breakfast", "lunch", "dinner", "snacks"];
      const picked = Object.keys(MENU).map((m) => [m, MENU[m][Math.floor(r() * 3)]]);
      const full = picked.flatMap(([, l]) => l).reduce((s, [f, g]) => s + (food(f).kcal * g) / 100, 0);
      const scale = (target(date) / full) * (0.95 + r() * 0.12);
      let sort = 0;
      for (const [m, list] of picked) if (meals.includes(m)) for (const [f, g] of list) entries.push({ id: randomUUID(), user_id: id.get(who), date, meal: m, sort: sort++, ...item(f, Math.max(5, Math.round((g * scale) / 5) * 5)), deleted: false, client_at: 1, updated_at: new Date().toISOString() });
      const c = (lo, hi) => Math.round(lo + r() * (hi - lo));
      days.push({ user_id: id.get(who), date, water_ml: n === 0 ? 750 : c(6, 13) * 250, day_type: null, checkin: n < 0 && r() > 0.3 ? { sleep_hours: c(12, 17) / 2, sleep: c(2, 5), mood: c(2, 5), hunger: c(2, 4), stress: c(1, 4), recovery: c(2, 5) } : {}, client_at: 1, updated_at: new Date().toISOString() });
    }
  };
  const trains = (date) => [1, 3, 5].includes(wd(date));
  eat("LENA", 21, (d) => (trains(d) ? 2200 : 1950), 84, (n, r) => { const x = r(); return x < 0.05 ? "none" : x < 0.1 ? "part" : "full"; });
  eat("MILAN", 22, (d) => ([1, 3, 6].includes(wd(d)) ? 2550 : 2300), 70, (n, r) => (r() < 0.12 ? "none" : "full"));
  eat("OSCAR", 23, () => 3000, 50, (n, r) => { const x = r(); return x < 0.35 ? "none" : x < 0.55 ? "part" : "full"; });
  eat("YUNA", 24, () => 2000, 30, () => "full");
  await put("nutri_entries", entries);
  await put("nutri_days", days);

  const rec = (who, kind, name, servings, items, steps = "") => ({ id: randomUUID(), user_id: id.get(who), kind, name, servings, items: items.map(([f, g]) => item(f, g)), steps, image: null, deleted: false, client_at: 1, updated_at: new Date().toISOString() });
  await put("nutri_recipes", [
    rec("LENA", "recipe", "Chicken rice bowl", 4, [["White rice, dry", 320], ["Chicken breast, raw", 700], ["Mixed stir-fry vegetables", 800], ["Olive oil", 30]], "Boil the rice.\nFry the chicken in the oil, add the vegetables for the last five minutes.\nSplit over four boxes: keeps three days in the fridge."),
    rec("LENA", "meal", "My usual breakfast", 1, [["Rolled oats", 70], ["Semi-skimmed milk", 250], ["Banana", 120], ["Whey protein vanilla", 30]]),
    rec("MILAN", "recipe", "Pasta with beef", 3, [["Pasta, dry", 270], ["Lean minced beef, raw", 450], ["Tomato sauce", 500]]),
  ]);
  const note = (who, author, name, from_athlete, kind, text, ago, seen) => ({ id: randomUUID(), user_id: id.get(who), author: id.get(author), author_name: name, from_athlete, kind, text, created_at: new Date(Date.now() - ago * 36e5).toISOString(), seen_at: seen ? new Date().toISOString() : null, deleted: false, client_at: 1, updated_at: new Date().toISOString() });
  await put("nutri_notes", [
    note("LENA", "HEAD", "Robin Head", false, "message", "Strong week. Keep the carbs before training as they are, and try to weigh in at the same time every morning.", 50, false),
    note("LENA", "LENA", "Lena Prep", true, "message", "Will do! I'm away this weekend, so I'll estimate two dinners.", 46, true),
    note("LENA", "HEAD", "Robin Head", false, "private", "Gets nervous about the scale: talk about the weekly average only.", 60, false),
    note("OSCAR", "OSCAR", "Oscar Gain", true, "message", "I keep forgetting to log dinner. Any tips?", 20, false),
  ]);
  await put("nutri_settings", ["LENA", "MILAN", "OSCAR", "YUNA"].map((c) => ({ user_id: id.get(c), data: { startedAt: new Date().toISOString(), ...(c === "LENA" ? { favorites: [food("Rolled oats").id, food("Skyr plain").id] } : {}) }, client_at: 1, updated_at: new Date().toISOString() })));
  await addSamples(db);
  await addGuides(db);
  return id;
}

/**
 * Check-ins, sweat tests, a note for next week and meal plans (0023). Also for a test database
 * made before those existed: it runs once, and only adds.
 */
export async function addSamples(db) {
  if ((await db.query("select 1 from nutri_meal_plans limit 1")).rows.length) return false;
  const id = new Map((await db.query("select code, user_id from app_profiles")).rows.map((r) => [r.code, r.user_id])), stamp = { deleted: false, client_at: 1, updated_at: new Date().toISOString() };
  const put = async (table, rows) => { const cols = Object.keys(rows[0]).join(", "); await db.query(`insert into ${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::${table}, $1::text::jsonb)`, [JSON.stringify(rows)]); };
  // Noor's check-ins stay off: that is how every athlete starts.
  await db.query("update nutri_settings set checkin_on = true where user_id = any($1::uuid[])", [["LENA", "MILAN", "OSCAR", "YUNA"].map((c) => id.get(c))]);

  const r = rng(77), c = (lo, hi) => Math.round(lo + r() * (hi - lo));
  for (const [who, kg] of [["LENA", 70.6], ["MILAN", 92.4]]) for (let n = -21; n < 0; n++) {
    const more = { evening_kg: Math.round((kg + r() * 1.2) * 10) / 10, supp: r() < 0.2 ? 2 : 3, steps: c(60, 130) * 100, hrv: c(48, 82), cravings: c(1, 4), mood: c(2, 5), ...(trainsOn(day(n)) ? { strength: c(2, 5) } : { endurance: c(2, 5) }), ...(n % 5 === 0 ? { cardio_min: 25, cardio_kcal: 180 } : {}), ...(n === -2 ? { supp: 2, supp_note: "Forgot the creatine, was away all day" } : {}) };
    await db.query("update nutri_days set checkin = $3::text::jsonb || checkin where user_id = $1 and date = $2 and checkin <> '{}'::jsonb", [id.get(who), day(n), JSON.stringify(more)]);
  }
  const run = (n, activity, minutes, speed_kmh, heart_rate, kcal) => ({ id: randomUUID(), user_id: id.get("LENA"), date: day(n), kind: "endurance", sort: 1, activity, minutes, speed_kmh, heart_rate, kcal, ...stamp });
  await put("nutri_sessions", [run(-1, "cycling", 45, 24.5, 128, 380), run(-3, "walking", 60, 5.4, 98, 240), run(-3, "rowing", 20, null, 142, 190), run(-6, "running", 30, 9.8, 151, 310)]);
  const test = (n, training, kg_before, kg_after, fluid_ml) => ({ id: randomUUID(), user_id: id.get("LENA"), date: day(n), kind: "sweat", sort: 1, training, kg_before, kg_after, fluid_ml, ...stamp });
  await put("nutri_sessions", [test(-3, "endurance", 70.4, 69.6, 500), test(-10, "strength", 70.8, 70.5, 750), test(-20, "strength", 71.1, 70.9, 600)]);

  const meal = (name, slot, items, note) => ({ id: randomUUID(), name, slot, items: items.map(([f, g]) => item(f, g)), ...(note ? { note } : {}) }), B = MENU.breakfast, L = MENU.lunch, D = MENU.dinner, S = MENU.snacks;
  const plan = (who, sort, name, note, meals) => ({ id: randomUUID(), user_id: id.get(who), name, note, sort, meals, created_by: id.get("HEAD"), ...stamp });
  await put("nutri_meal_plans", [
    plan("LENA", 0, "Standard", "", [meal("Breakfast", "breakfast", B[0]), meal("Lunch", "lunch", L[0]), meal("Dinner", "dinner", D[0]), meal("Snack", "snacks", S[0])]),
    plan("LENA", 1, "Training Day", "Most carbs around training.", [meal("Breakfast", "breakfast", B[0]), meal("Lunch", "lunch", L[2]), meal("Pre-workout", "", [["Banana", 120], ["Rice cakes", 24], ["Strawberry jam", 20]], "60 to 90 minutes before training."), meal("Dinner", "dinner", D[2]), meal("Evening snack", "snacks", S[0])]),
    plan("LENA", 2, "Rest Day", "", [meal("Breakfast", "breakfast", B[1]), meal("Lunch", "lunch", L[1]), meal("Dinner", "dinner", D[1]), meal("Snack", "snacks", S[2])]),
    plan("LENA", 3, "Competition Week", "Nothing new this week: only foods you know.", [meal("Breakfast", "breakfast", B[2]), meal("Lunch", "lunch", L[0]), meal("Dinner", "dinner", D[2]), meal("Snack", "snacks", S[1])]),
    plan("MILAN", 0, "Standard", "", [meal("Breakfast", "breakfast", B[1]), meal("Lunch", "lunch", L[2]), meal("Dinner", "dinner", D[1]), meal("Snack", "snacks", S[0])]),
    plan("MILAN", 1, "Alternative", "For days away from home.", [meal("Breakfast", "breakfast", B[2]), meal("Lunch", "lunch", L[1]), meal("Dinner", "dinner", D[2])]),
  ]);
  const monday = day(7 - ((wd(day(0)) + 6) % 7)), lena = id.get("LENA");
  await put("nutri_notes", [{ id: `${lena.slice(0, 24)}${monday.replace(/-/g, "")}0000`, user_id: lena, author: lena, author_name: "Lena Prep", from_athlete: true, kind: "message", text: "Restaurant: birthday dinner on Friday, three courses.\nBusy workdays: Tuesday and Wednesday I eat lunch on the road.", created_at: new Date(Date.now() - 5 * 36e5).toISOString(), seen_at: null, week: monday, ...stamp }]);
  return true;
}
/** Guidelines, options in the template and library recipes (0024). Runs once, and only adds. */
export async function addGuides(db) {
  if ((await db.query("select 1 from nutri_library limit 1")).rows.length) return false;
  const id = new Map((await db.query("select code, user_id from app_profiles")).rows.map((r) => [r.code, r.user_id]));
  const supp = (name, dose, unit, timing, frequency, note = "") => ({ id: randomUUID(), name, dose, unit, timing, frequency, note });
  const guide = {
    LENA: {
      rpe: { rpe8: { from: 30, timing: "60 to 90 minutes before training", note: "On top of the pre-workout snack." }, rpe9: { from: 50, to: 70, timing: "Half before training, half during", note: "Sports drink or gummies work well: easy to digest." } },
      hydration: { daily: { from: 2500, to: 3000, per: "a day", timing: "Spread over the day", note: "A glass with every meal and snack gets you most of the way." }, pre: { from: 400, to: 600, per: "a session", timing: "In the 2 hours before training" }, strength: { from: 500, to: 750, per: "an hour", timing: "Small sips between sets" }, endurance: { from: 600, to: 900, per: "an hour", timing: "Every 15 minutes", note: "Add electrolytes when it takes longer than an hour." } },
      food: { fiberTraining: { from: 25, to: 30, note: "Keep the meal right before training low in fiber." }, fiberRest: { from: 30, to: 38 }, preSnack: { from: 25, to: 35, timing: "30 to 60 minutes before", note: "A banana or rice cakes with jam." }, preMeal: { from: 70, to: 90, timing: "2 to 3 hours before", note: "Rice, pasta or bread with some protein. Keep the fat low." }, postCarbs: { from: 60, to: 80, timing: "Within 2 hours" }, postProtein: { from: 30, to: 40, timing: "Within 2 hours" } },
      supplements: [supp("Creatine", 5, "g", "With breakfast", "Every day", "The moment doesn't matter much, as long as you take it."), supp("Caffeine", 200, "mg", "45 minutes before training", "Before heavy sessions", "Not after 16:00, so you still sleep."), supp("Vitamin D", 1000, "IU", "With a meal", "Every day")],
    },
    MILAN: { hydration: { daily: { from: 3000, per: "a day" } }, supplements: [supp("Vitamin D", 1000, "IU", "With breakfast", "Every day")], checkin: { off: ["hrv", "strength", "endurance"] } },
  };
  for (const [who, g] of Object.entries(guide)) await db.query("update nutri_settings set coach = $2::text::jsonb where user_id = $1 and coach = '{}'::jsonb", [id.get(who), JSON.stringify(g)]);

  const items = (l) => l.map(([f, g]) => item(f, g)), option = (l, note) => ({ id: randomUUID(), items: items(l), ...(note ? { note } : {}) }), { breakfast: B, lunch: L, dinner: D, snacks: S } = MENU;
  const more = { Breakfast: [option(B[1]), option(B[2], "Quick one for early mornings.")], Lunch: [option(L[1], "Easy to take along."), option(L[2])], Dinner: [option(D[1]), option(D[2])], Snack: [option(S[1]), option(S[2])] };
  const { rows } = await db.query("select id, meals from nutri_meal_plans where user_id = $1 and not deleted order by sort limit 1", [id.get("LENA")]);
  if (rows[0]) await db.query("update nutri_meal_plans set meals = $2::text::jsonb, client_at = client_at + 1 where id = $1", [rows[0].id, JSON.stringify(rows[0].meals.map((m) => (more[m.name] && !m.options ? { ...m, options: more[m.name] } : m)))]);

  const recipe = (name, category, servings, minutes, l, steps) => ({ id: randomUUID(), name, category, servings, minutes, items: items(l), steps, image: null, archived: false, created_by: id.get("FOOD"), client_at: 1, updated_at: new Date().toISOString() });
  const list = [
    recipe("Overnight oats with banana", "Breakfast", 1, 5, [["Rolled oats", 70], ["Semi-skimmed milk", 200], ["Greek yoghurt 10%", 80], ["Banana", 100]], "Mix the oats, milk and yoghurt in a jar.\nLeave it in the fridge overnight.\nSlice the banana on top."),
    recipe("Tuna and bean wrap", "Lunch", 2, 10, [["Wrap, wholegrain", 124], ["Tuna in water", 208], ["Kidney beans, tin", 150], ["Tomato", 100]], "Drain the tuna and the beans and mash them lightly.\nDivide over the wraps with the tomato and roll them up."),
    recipe("Chicken stir-fry with rice", "Dinner", 4, 25, [["White rice, dry", 340], ["Chicken breast, raw", 680], ["Mixed stir-fry vegetables", 900], ["Olive oil", 30]], "Boil the rice.\nFry the chicken in the oil until golden.\nAdd the vegetables for the last five minutes."),
    recipe("Quark with apple", "Snack", 1, 5, [["Low-fat quark", 250], ["Apple", 150]], ""),
    recipe("Rice cakes with jam", "Pre-workout", 1, 2, [["Rice cakes", 32], ["Strawberry jam", 40]], "Eat them 30 to 60 minutes before training."),
  ], cols = Object.keys(list[0]).join(", ");
  await db.query(`insert into nutri_library (${cols}) select ${cols} from jsonb_populate_recordset(null::nutri_library, $1::text::jsonb)`, [JSON.stringify(list)]);
  return true;
}
const M_BRAND = "Sample Foods";
