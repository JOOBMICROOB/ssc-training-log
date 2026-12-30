import { describe, expect, it } from "vitest";
import { addDays, amountText, carbsFor, dayTypeOn, foodItem, itemNutrients, kcalText, litres, macroKcal, parseNum, planOn, recipeItem, signed, sum, targetKcal, targetsOf, totalsByDay, uid, weekStart } from "./calc";
import { lastMeal, recentItems } from "./suggest";
import { eanCheckDigit, eanProblem, normalizeEan } from "./ean";
import { codesOf, emptyFood, findDouble, foodErrors, foodWarnings, parseCsv, readFoods, searchFoods, writeFoods } from "./foods";
import { flags, logState, maintenance, report, weekText, type AthleteData } from "./insights";
import type { DayTotals, Entry, Food, Plan } from "./types";
import { avg7, blocksOf, changeOver, firstPeriod, periodDays, periodsFor, periodText, trendPaths, trendSeries, classLimit, className, classOutlook, monthlyAverages, weeklyAverages, weeklyRate } from "./weight";

const food = (over: Partial<Food> = {}): Food => ({ ...emptyFood(), id: uid(), owner: null, client_at: 1, name: "Oats", brand: "B", kcal: 372, protein: 13.5, carbs: 58.7, fat: 7, fiber: 10, serving_size: 50, serving_label: "bowl", ...over });
const TODAY = "2026-12-28"; // a Monday
const T = (kcal: number, protein = 150) => ({ kcal, protein, carbs: 200, fat: 60, water: 2500 });
const plan = (valid_from: string, over: Partial<Plan> = {}): Plan => ({ id: valid_from, user_id: "u", valid_from, phase: "lose", label: "", targets: { base: T(2000) }, schedule: {}, goal: {}, message: "", deleted: false, client_at: 1, ...over });
const total = (date: string, kcal: number, protein = 150, carbs = 200): DayTotals => ({ user_id: "u", date, items: 5, kcal, protein, carbs, fat: 60, fiber: 25 });
const data = (over: Partial<AthleteData> = {}): AthleteData => ({ plans: [plan("2026-10-01")], totals: new Map(), days: new Map(), weights: [], info: () => ({ trains: null, meet: false }), classLimit: null, className: "", meet: null, ...over });
const line = (n: number, kg: (i: number) => number, end = TODAY) => Array.from({ length: n }, (_, i) => ({ date: addDays(end, i - n + 1), kg: kg(i) }));

describe("amounts", () => {
  it("scales the label to what was eaten", () => {
    const n = itemNutrients(foodItem(food(), 70));
    expect(n.kcal).toBeCloseTo(260.4); expect(n.protein).toBeCloseTo(9.45); expect(n.fiber).toBeCloseTo(7);
  });
  it("adds up unrounded, so many small lines don't drift", () => {
    const f = food({ kcal: 33.3, protein: 0.4 }), many = Array.from({ length: 10 }, () => foodItem(f, 10));
    expect(sum(many).kcal).toBeCloseTo(33.3); expect(sum(many).protein).toBeCloseTo(0.4);
  });
  it("starts from the usual serving, else 100", () => { expect(foodItem(food()).amount).toBe(50); expect(foodItem(food({ serving_size: null })).amount).toBe(100); });
  it("a recipe counts per serving", () => {
    const r = { id: "r", name: "Bowl", servings: 4, items: [foodItem(food(), 200), foodItem(food({ kcal: 100, protein: 20, carbs: 0, fat: 2, fiber: null }), 400)] };
    const all = sum(r.items), one = recipeItem(r), half = recipeItem(r, 0.5);
    expect(itemNutrients(one).kcal).toBeCloseTo(all.kcal / 4); expect(itemNutrients(half).protein).toBeCloseTo(all.protein / 8);
  });
  it("leaves removed lines out of the day", () => {
    const e = (over: Partial<Entry>): Entry => ({ ...foodItem(food(), 100), id: uid(), user_id: "u", date: TODAY, meal: "lunch", sort: 0, deleted: false, client_at: 1, ...over });
    expect(totalsByDay([e({}), e({}), e({ deleted: true })]).get(TODAY)).toMatchObject({ items: 2, kcal: 744 });
  });
  it("writes amounts the way people say them", () => {
    const e = { unit: "g" as const, serving_size: 35, serving_label: "slice" };
    expect(amountText({ ...e, amount: 70 })).toBe("2 × slice (70 g)"); expect(amountText({ ...e, amount: 60 })).toBe("60 g");
    expect(amountText({ unit: "serving", amount: 1.5, serving_size: null, serving_label: "" })).toBe("1,5 servings");
    expect(litres(1750)).toBe("1,75 L"); expect(litres(2000)).toBe("2 L"); expect(kcalText(2150.4)).toBe("2150");
    expect(signed(-0.34)).toBe("−0,3"); expect(signed(0.01)).toBe("0,0"); expect(signed(1.2)).toBe("+1,2");
  });
  it("reads comma and point", () => { expect([parseNum("12,5"), parseNum("12.5"), parseNum(" 80 "), parseNum(""), parseNum("abc"), parseNum("-5"), parseNum("1,2,3")]).toEqual([12.5, 12.5, 80, null, null, null, null]); });
  it("makes valid ids", () => expect(uid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
});

describe("dates", () => {
  it("cross months, years and the clock change", () => { expect(addDays("2026-12-31", 1)).toBe("2027-01-01"); expect(addDays("2026-10-24", 2)).toBe("2026-10-26"); expect(addDays("2027-03-27", 2)).toBe("2027-03-29"); });
  it("weeks start on the athlete's own day", () => { expect(weekStart("2026-12-31")).toBe("2026-12-28"); expect(weekStart("2026-12-28", 3)).toBe("2026-12-23"); });
});

describe("targets", () => {
  const p = plan("2026-12-01", { targets: { base: T(2000), training: T(2200), rest: T(1800) }, schedule: { heavy: [5] } });
  it("follow the plan of that day, so history doesn't move", () => {
    const ps = [plan("2026-12-20"), plan("2026-11-01"), plan("2027-01-10"), plan("2026-12-25", { deleted: true })];
    expect(planOn(ps, "2026-12-19")?.valid_from).toBe("2026-11-01"); expect(planOn(ps, "2026-12-28")?.valid_from).toBe("2026-12-20"); expect(planOn(ps, "2026-10-01")).toBeNull();
  });
  it("training, heavy, rest and meet days", () => {
    const on = (trains: boolean | null, meet = false) => ({ trains, meet });
    expect(dayTypeOn("2026-12-28", p, undefined, on(true))).toBe("training"); expect(dayTypeOn("2027-01-01", p, undefined, on(true))).toBe("heavy");
    expect(dayTypeOn("2026-12-28", p, undefined, on(false))).toBe("rest"); expect(dayTypeOn("2026-12-28", p, undefined, on(false, true))).toBe("meet");
    expect(dayTypeOn("2026-12-28", p, undefined, on(null))).toBeNull();
    expect(dayTypeOn("2026-12-28", p, { day_type: "rest" }, on(true))).toBe("rest"); // the athlete's own choice for that day
    expect(dayTypeOn("2026-12-28", { ...p, schedule: { training: [2, 4] } }, undefined, on(true))).toBe("rest"); // the plan's own days win
    expect(targetsOf(p, "heavy")!.kcal).toBe(2200); expect(targetsOf(p, "meet")!.kcal).toBe(2200); expect(targetsOf(p, "rest")!.kcal).toBe(1800); expect(targetsOf(p, null)!.kcal).toBe(2000);
  });
  it("carbs fill the rest, so calories and macros agree", () => {
    const carbs = carbsFor(2200, 145, 62); expect(carbs).toBe(266); expect(Math.abs(targetKcal({ protein: 145, carbs, fat: 62 }) - 2200)).toBeLessThanOrEqual(2);
    expect(carbsFor(800, 200, 60)).toBe(0); expect(macroKcal({ protein: 10, carbs: 10, fat: 10, fiber: 10 })).toBe(190);
  });
});

describe("barcodes", () => {
  it("checks EAN-13, EAN-8 and UPC-A", () => {
    expect(normalizeEan("4006381333931")).toBe("4006381333931"); expect(normalizeEan("9638 5074")).toBe("96385074"); expect(normalizeEan("036000291452")).toBe("0036000291452");
    expect(normalizeEan("4006381333932")).toBeNull(); expect(normalizeEan("123")).toBeNull(); expect(eanCheckDigit("400638133393")).toBe(1);
  });
  it("says what is wrong", () => { expect(eanProblem("40063")).toContain("this has 5"); expect(eanProblem("4006381333932")).toContain("off"); expect(eanProblem("40a")).toContain("only has numbers"); expect(eanProblem("4006381333931")).toBeNull(); });
});

describe("the food database", () => {
  it("stops impossible products", () => {
    expect(foodErrors(emptyFood()).length).toBe(5); expect(foodErrors(food())).toEqual([]);
    expect(foodErrors(food({ protein: 60, carbs: 60 }))[0]).toContain("more than 100"); expect(foodErrors(food({ barcode: "4006381333932" })).length).toBe(1); expect(foodErrors(food({ serving_size: 0 })).length).toBe(1);
  });
  it("warns about kJ and odd numbers, not about normal ones", () => {
    expect(foodWarnings(food())).toEqual([]); expect(foodWarnings(food({ kcal: 900, protein: 5, carbs: 40, fat: 3, fiber: 0 }))[0]).toContain("kJ");
    expect(foodWarnings(food({ kcal: 250 }))[0]).toContain("add up"); expect(foodWarnings(food({ sat_fat: 9 }))[0]).toContain("Saturated");
  });
  it("finds doubles by barcode and by name", () => {
    const a = food({ name: "Skyr Natural", brand: "Farm", barcode: "4006381333931" });
    expect(findDouble(food({ name: "Other", barcode: "4006381333931" }), [a])?.by).toBe("barcode"); expect(findDouble(food({ name: "natural  SKYR", brand: "farm" }), [a])?.by).toBe("name");
    expect(findDouble(food({ name: "Skyr Natural", brand: "Farm", barcode: "96385074" }), [a])?.by).toBe("name"); expect(findDouble(a, [a])).toBeNull(); expect(findDouble(food({ name: "Other", barcode: "4006381333931" }), [{ ...a, archived: true }])).toBeNull();
  });
  it("searches on name and brand, accents ignored, best first", () => {
    const l = [food({ name: "Oat bar" }), food({ name: "Rolled oats", brand: "Crème" }), food({ name: "Oat drink", archived: true }), food({ name: "Rice" })];
    expect(searchFoods(l, "oat").map((f) => f.name)).toEqual(["Oat bar", "Rolled oats"]); expect(searchFoods(l, "creme oats").length).toBe(1); expect(searchFoods(l, "  ")).toEqual([]);
    expect(searchFoods(l, "oat", new Map([[l[1].id, 9]]))[0].name).toBe("Oat bar");
  });
  it("reads Dutch and English CSV with commas, quotes and mistakes", () => {
    const { rows, problem } = readFoods('Naam;Merk;Barcode;Kcal;Eiwitten;Koolhydraten;Vetten;Zout\r\n"Yoghurt; vol";Boer;4006381333931;61,5;3,4;4,7;3,3;0,1\r\nFout;;123;abc;1;1;1;\r\nDubbel;;4006381333931;50;1;1;1;0\r\n', []);
    expect(problem).toBeNull(); expect(rows[0]).toMatchObject({ errors: [], food: { name: "Yoghurt; vol", kcal: 61.5, salt: 0.1, barcode: "4006381333931" } });
    expect(rows[1].errors.length).toBeGreaterThan(1); expect(rows[2].errors[0]).toContain("line 2");
    // One product, many barcodes: wrong ones and ones of another product are left out, known ones stay.
    const can = food({ name: "Cola", brand: "X", barcode: "4006381333931", other_barcodes: ["96385074"] });
    const many = readFoods("naam;merk;barcode;alternatieve_codes;kcal;eiwit;koolhydraten;vet\nCola;X;5449000000996;54491472, 0123, 05449000054227, 8710448564546;42;0;10,6;0\nMayo;Y;8710448564546;54491472;429;1;6;44", [can]).rows;
    expect(many[0].double?.food.id).toBe(can.id); expect(codesOf(many[0].food).sort()).toEqual(["4006381333931", "5449000000996", "5449000054227", "54491472", "96385074"]);
    expect(codesOf(many[1].food)).toEqual(["8710448564546"]); expect(readFoods(writeFoods([can]), []).rows[0].food.other_barcodes).toEqual(["96385074"]);
    expect(findDouble(food({ name: "Other", barcode: "96385074" }), [can])?.by).toBe("barcode");
    // Rows copied out of Google Sheets: tabs, and a barcode the sheet turned into a short number.
    const sheet = readFoods("Product\tMerk\tBarcode\tkcal\teiwit\tkoolhydraten\tvet\nMelk\tBoer\t4006381333931\t46\t3,4\t4,7\t1,5\nKaas\tBoer\t4,00638E+12\t360\t25\t0\t29", []).rows;
    expect(sheet[0]).toMatchObject({ errors: [], food: { name: "Melk", barcode: "4006381333931", protein: 3.4 } }); expect(sheet[1].errors.join()).toContain("shortened");
    expect(readFoods("a;b\n1;2", []).problem).toContain("missing"); expect(readFoods("", []).problem).toContain("empty"); expect(parseCsv('a,b\n"x ""y""",2')[1]).toEqual(['x "y"', "2"]);
  });
  it("export and import give the same products back, and never a formula", () => {
    const l = [food({ name: 'Bar "XL"; nuts', barcode: "4006381333931", unit: "ml", package_size: 330 }), food({ name: "=SUM(A1)", brand: "" })], csv = writeFoods(l), back = readFoods(csv, l);
    expect(csv).toContain("'=SUM(A1)"); expect(back.rows[0].food).toMatchObject({ id: l[0].id, name: l[0].name, kcal: 372, unit: "ml", package_size: 330 }); expect(back.rows[0].double?.food.id).toBe(l[0].id);
  });
});

describe("bodyweight", () => {
  it("averages what is there", () => { expect(avg7([{ date: TODAY, kg: 70 }, { date: addDays(TODAY, -6), kg: 71 }, { date: addDays(TODAY, -7), kg: 90 }], TODAY)).toBe(70.5); expect(avg7([], TODAY)).toBeNull(); });
  it("sees the trend through daily noise, and stays quiet with too little", () => {
    expect(weeklyRate(line(21, (i) => 80 - i * 0.1 + (i % 2 ? 0.6 : -0.6)), TODAY)!).toBeCloseTo(-0.7, 1); expect(weeklyRate(line(4, () => 80), TODAY)).toBeNull(); expect(weeklyRate(line(8, () => 80), TODAY)).toBeNull();
  });
  it("weeks, months and a chosen period", () => {
    const w = line(40, (i) => 80 - i * 0.1), weeks = weeklyAverages(w); expect(weeks[2].change!).toBeCloseTo(-0.7); expect(monthlyAverages(w).length).toBe(2); expect(changeOver(w, addDays(TODAY, -30), TODAY)!).toBeCloseTo(-2.4, 1); expect(changeOver(w.slice(0, 3), "2026-01-01", TODAY)).toBeNull();
  });
  it("knows the classes", () => { expect([classLimit("69 KG"), classLimit("120+ KG"), classLimit(""), classLimit(undefined)]).toEqual([69, null, null, null]); expect([className("69 KG"), className("84+ KG"), className("")]).toEqual(["−69 kg", "84+ kg", ""]); });
  it("tells how a class looks for a meet", () => {
    const w = line(28, (i) => 71 - i * 0.03);
    expect(classOutlook(w, 72, addDays(TODAY, 56), TODAY)!.pace).toBe("in"); expect(classOutlook(w, 69, addDays(TODAY, 56), TODAY)!.pace).toBe("ontrack");
    expect(classOutlook(line(28, () => 71), 69, addDays(TODAY, 56), TODAY)!.pace).toBe("steady"); expect(classOutlook(w, 66, addDays(TODAY, 14), TODAY)!.pace).toBe("fast"); expect(classOutlook([], 69, TODAY, TODAY)).toBeNull();
  });
});

describe("insights", () => {
  const days = (kcal: (i: number) => number, n = 7, protein = 150) => new Map(Array.from({ length: n }, (_, i) => { const d = addDays(TODAY, i - n); return [d, total(d, kcal(i), protein)]; }));
  it("half logged days don't count", () => {
    expect(logState(total("x", 900), T(2000))).toBe("part"); expect(logState(total("x", 1000), T(2000))).toBe("full"); expect(logState(undefined, null)).toBe("none");
    const r = report(data({ totals: days((i) => (i === 0 ? 400 : 2000)) }), addDays(TODAY, -7), addDays(TODAY, -1), TODAY);
    expect(r).toMatchObject({ counted: 6, part: 1, kcal: 2000, kcalHit: 6, proteinHit: 6 });
  });
  it("today is never in an average", () => { const t = days(() => 2000); t.set(TODAY, total(TODAY, 1100)); expect(report(data({ totals: t }), addDays(TODAY, -7), TODAY, TODAY).kcal).toBe(2000); });
  it("training next to rest days", () => {
    const r = report(data({ totals: days((i) => (i % 2 ? 2400 : 1800)), info: (d) => ({ trains: new Date(`${d}T12:00`).getDay() % 2 === 0, meet: false }) }), addDays(TODAY, -7), addDays(TODAY, -1), TODAY);
    expect(r.training!.n + r.rest!.n).toBe(7);
  });
  it("maintenance only with four good weeks", () => {
    const w = line(29, (i) => 80 - (i * 0.5) / 7), m = maintenance(data({ totals: days(() => 2000, 28), weights: w }), TODAY);
    expect(m).toEqual({ kcal: 2550, days: 28 }); // 0.5 kg a week ≈ 550 kcal a day
    expect(maintenance(data({ totals: days(() => 2000, 10), weights: w }), TODAY)).toHaveProperty("missing");
  });
  it("points at logging before it points at the plan", () => {
    const ids = (d: AthleteData) => flags(d, TODAY).map((f) => f.id), flat = line(28, () => 80);
    expect(ids(data({ totals: days(() => 2000, 7), weights: flat }))).toContain("stall"); expect(ids(data({ totals: days((i) => (i < 3 ? 2000 : 300)), weights: flat }))).not.toContain("stall");
    expect(ids(data({ plans: [] }))).toEqual(["plan", "never"]); expect(ids(data({ totals: days(() => 2000), weights: line(28, (i) => 80 - i * 0.15) }))[0]).toBe("fast");
    expect(ids(data({ totals: days(() => 2000, 7, 100), weights: line(28, (i) => 80 - i * 0.05) }))).toEqual(["protein"]); expect(ids(data({ totals: new Map([["2026-12-20", total("2026-12-20", 2000)]]) }))).toContain("quiet");
    expect(ids(data({ totals: days(() => 2000), weights: line(28, (i) => 80 - i * 0.05) }))).toEqual([]);
  });
  it("writes the week in plain sentences", () => {
    const t = weekText(report(data({ totals: days(() => 2050), weights: line(14, (i) => 80 - i * 0.05) }), addDays(TODAY, -7), addDays(TODAY, -1), TODAY)).join(" ");
    expect(t).toContain("7 of 7 days fully logged."); expect(t).toContain("target 2000. On target 7 of 7"); expect(t).toContain("kg on the week before");
  });
});

describe("what is offered first", () => {
  const line = (name: string, date: string, meal: string, amount = 100, over: Partial<Entry> = {}): Entry => ({ id: `${name}${date}${meal}${amount}`, user_id: "u", date, meal, sort: 1, food_id: name, recipe_id: null, name, brand: "", amount, unit: "g", basis: 100, nutrients: { kcal: 100, protein: 1, carbs: 1, fat: 1 }, serving_size: null, serving_label: "", deleted: false, client_at: 1, ...over });
  it("the habits of this meal come first, once each, with the last amount", () => {
    const list = [line("Oats", "2026-06-01", "breakfast", 60), line("Oats", "2026-06-03", "breakfast", 80), line("Rice", "2026-06-03", "dinner", 90), line("Gone", "2026-06-03", "breakfast", 10, { deleted: true })];
    const r = recentItems(list, "breakfast", "2026-06-04"); expect(r[0].name).toBe("Oats"); expect(r[0].amount).toBe(80); expect(r.filter((x) => x.name === "Oats")).toHaveLength(1); expect(r.some((x) => x.name === "Gone")).toBe(false);
  });
  it("offers the last time this meal was logged, never the day itself", () => {
    const list = [line("A", "2026-06-01", "lunch"), line("B", "2026-06-03", "lunch"), line("C", "2026-06-04", "lunch")]; expect(lastMeal(list, "lunch", "2026-06-04")!.date).toBe("2026-06-03"); expect(lastMeal(list, "dinner", "2026-06-04")).toBeNull();
  });
});

describe("periods of the bodyweight graph", () => {
  const wk = (blockName: string) => ({ blockName });
  const blocks = blocksOf({ "2026-11-02": wk("VOLUME"), "2026-11-09": wk("VOLUME"), "2026-11-30": wk("STRENGTH"), "2026-12-07": wk("STRENGTH"), "2026-12-14": wk("STRENGTH"), "2026-12-21": wk("STRENGTH"), "2026-12-28": wk("PEAK"), "2027-01-04": wk("PEAK") });
  const w = Array.from({ length: 120 }, (_, i) => ({ date: addDays("2026-09-01", i), kg: 80 + i / 100 })); // until 29 December
  const on = (today: string, startsOn = 1) => ({ today, startsOn, blocks });
  it("puts the published weeks together, a break starts a new block", () => {
    expect(blocks.map((b) => [b.name, b.from, b.to])).toEqual([["VOLUME", "2026-11-02", "2026-11-15"], ["STRENGTH", "2026-11-30", "2026-12-27"], ["PEAK", "2026-12-28", "2027-01-10"]]);
  });
  it("this week is the athlete's own week, with the days to come empty", () => {
    expect(periodDays("week", w, on("2026-12-29"))).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(periodDays("week", w, on("2026-12-29", 4))).toEqual({ from: "2026-12-24", to: "2026-12-30" });
    const p = trendSeries(w, "2026-12-28", "2027-01-03", "2026-12-29");
    expect(p.map((x) => x.trend != null)).toEqual([true, true, false, false, false, false, false]);
  });
  it("this block runs from its first day, from start from the first weigh-in", () => {
    expect(periodDays("block", w, on("2026-12-20"))).toEqual({ from: "2026-11-30", to: "2026-12-20" });
    expect(periodDays("block", w, on("2026-12-29"))).toEqual({ from: "2026-12-28", to: "2027-01-03" }); // two days old: still a week wide
    expect(periodDays("all", w, on("2026-12-20"))).toEqual({ from: "2026-09-01", to: "2026-12-20" });
  });
  it("opens on the block, unless it just began or there is none", () => {
    expect(firstPeriod(w, on("2026-12-20"))).toBe("block");
    expect(firstPeriod(w, on("2026-12-29"))).toBe("all");
    expect(firstPeriod(w, { today: "2026-12-29", startsOn: 1, blocks: [] })).toBe("all");
    expect(periodsFor(on("2026-11-20")).map(([p]) => p)).toEqual(["week", "block", "all"]); // the next block isn't written yet
    expect(periodsFor(on("2026-11-28")).map(([p]) => p)).toEqual(["week", "all"]);
  });
  it("says what the weight did", () => {
    expect(periodText("week", w, on("2026-12-29"))).toBe("81,2 kg on average, the same as last week.");
    expect(periodText("week", w, on("2027-01-06"))).toBe("No weigh-ins this week yet.");
    expect(periodText("block", w, on("2026-12-20"))).toContain("kg since this block started on 30 November");
    expect(periodText("block", w, on("2026-12-29"))).toBe("");
  });
  it("goes on across a period without weigh-ins, marked as estimated and never as a weigh-in", () => {
    const some = [{ date: "2026-10-01", kg: 80 }, { date: "2026-10-31", kg: 86 }], p = trendSeries(some, "2026-09-28", "2026-11-12", "2026-11-12"), of = (d: string) => p.find((x) => x.date === d)!;
    expect(of("2026-09-30")).toEqual({ date: "2026-09-30", trend: null, kg: null }); // before the first one: nothing
    expect(p.filter((x) => x.kg != null).length).toBe(2); expect(p.some((x) => x.trend === 0)).toBe(false);
    expect(of("2026-10-07").est).toBeUndefined(); expect(of("2026-10-08")).toMatchObject({ est: true, kg: null }); expect(of("2026-10-19").trend).toBeCloseTo(83, 5); expect(of("2026-10-31")).toEqual({ date: "2026-10-31", trend: 86, kg: 86 });
    expect(of("2026-11-06").trend).toBe(86); expect(of("2026-11-07").trend).toBeNull(); // after the last one: nothing
    expect(trendSeries(some, "2026-10-15", "2026-10-20", "2026-11-12").every((x) => x.est && x.trend != null)).toBe(true); // the gap began before this period
    const { d, est } = trendPaths(p, (i, v) => `${i} ${v.toFixed(1)}`); expect(d.match(/M/g)?.length).toBe(2); expect(est.match(/M/g)?.length).toBe(1); expect(est.startsWith("M9 80.0")).toBe(true); expect(est.endsWith("L33 86.0")).toBe(true);
  });
  it("shows years of weigh-ins up to today", () => {
    const old = [{ date: "2023-01-01", kg: 80 }, { date: "2026-12-29", kg: 82 }], p = trendSeries(old, "2023-01-01", "2026-12-29");
    expect(p[p.length - 1]).toMatchObject({ date: "2026-12-29", kg: 82 });
  });
});
