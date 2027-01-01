import { describe, expect, it } from "vitest";
import { countAt, countText, placeOf, stepCount, STOPS } from "./count";
import { again, measureIn, measuresOf } from "./measures";
import { foodItem } from "./calc";
import { changesIn, reportProblem, valuesOf } from "./reports";
import { emptyFood } from "./foods";
import type { Food } from "./types";

const food = (o: Partial<Food> = {}): Food => ({ ...emptyFood(), id: "f", owner: null, name: "Oats", category: "Bread & cereals", kcal: 370, protein: 13, carbs: 60, fat: 7, serving_size: 50, serving_label: "portion", client_at: 1, ...o });
const size = (f: Partial<Food>, label: string) => measuresOf(food({ serving_label: "", ...f })).find((m) => m.label === label)?.size;

describe("the ruler for how many", () => {
  it("goes up all the way, ends at the end, and 1 to 5 has about half of it", () => {
    expect(STOPS.every(([v, p], i) => !i || (v > STOPS[i - 1][0] && p > STOPS[i - 1][1]))).toBe(true); expect(placeOf(30)).toBeCloseTo(1, 6);
    expect(placeOf(5) - placeOf(1)).toBeGreaterThan(0.45); expect(placeOf(30) - placeOf(10)).toBeLessThan(0.25);
  });
  it("a finger on a line gives that number, and every number finds its line", () => { for (const [v, p] of STOPS) { expect(countAt(p).count).toBe(v); expect(placeOf(v)).toBeCloseTo(p, 9); } expect(countAt(-1).count).toBe(0.25); expect(countAt(2).count).toBe(30); });
  it("between the lines and past the end", () => { expect(placeOf(0.65)).toBeGreaterThan(placeOf(0.5)); expect(placeOf(0.65)).toBeLessThan(placeOf(1)); expect(placeOf(80)).toBe(1); expect(placeOf(0)).toBe(0); });
  it("− and +", () => {
    expect([1, 1.5, 5, 10, 30, 0.5].map((n) => stepCount(n, 1))).toEqual([1.5, 2, 6, 11, 31, 0.75]); expect([1, 1.5, 5, 6, 0.25].map((n) => stepCount(n, -1))).toEqual([0.75, 1, 4.5, 5, 0.25]);
    expect([1, 0.65, 0.3].map((n) => stepCount(n, 1, true))).toEqual([1.1, 0.7, 0.4]); expect([1, 0.65, 0.1].map((n) => stepCount(n, -1, true))).toEqual([0.9, 0.6, 0.1]); expect(stepCount(1.33, 1)).toBe(1.5);
  });
  it("says it short", () => expect([0.25, 1.5, 12, 1.333].map(countText)).toEqual(["0,25", "1,5", "12", "1,33"]));
});
describe("spoons and glasses", () => {
  it("weigh what this food weighs", () => {
    expect(size({ name: "Olijfolie", category: "Fats & oils" }, "tablespoon")).toBe(14); expect(size({ name: "Honey", category: "Sauces & spreads" }, "tablespoon")).toBe(20); expect(size({ name: "Rolled oats" }, "tablespoon")).toBe(6);
    expect(size({ name: "Pindakaas", category: "Sauces & spreads" }, "tablespoon")).toBe(15); expect(size({ name: "Kristalsuiker", category: "Other" }, "teaspoon")).toBe(4); expect(size({ name: "Halfvolle melk", category: "Dairy & eggs" }, "glass")).toBe(200); expect(size({ name: "Halfvolle melk", category: "Dairy & eggs" }, "large glass")).toBe(250); expect(size({ name: "Skyr", category: "Dairy & eggs" }, "glass")).toBeUndefined(); expect(size({ name: "Cola", category: "Drinks", unit: "ml" }, "glass")).toBe(200);
    expect(size({ name: "White rice, cooked", category: "Pasta, rice & potatoes" }, "serving spoon")).toBe(40); expect(size({ name: "Pasta sauce basil", category: "Sauces & spreads" }, "serving spoon")).toBe(65); expect(size({ name: "Mixed nuts", category: "Legumes & nuts" }, "handful")).toBe(30); expect(size({ name: "Ketchup without sugar", category: "Sauces & spreads" }, "tablespoon")).toBe(15);
  });
  it("only what makes sense, never what the product has itself, never more than six", () => {
    expect(size({ name: "Chicken breast", category: "Meat & poultry" }, "glass")).toBeUndefined(); expect(size({ name: "Wholegrain bread" }, "tablespoon")).toBeUndefined(); expect(size({ name: "Wholegrain bread" }, "slice")).toBe(35); expect(size({ name: "Jam", category: "Sauces & spreads", serving_label: "Tablespoon", serving_size: 20 }, "tablespoon")).toBeUndefined();
    for (const c of ["Bread & cereals", "Dairy & eggs", "Drinks", "Fats & oils", "Fish", "Fruit", "Legumes & nuts", "Meat & poultry", "Pasta, rice & potatoes", "Ready meals", "Sauces & spreads", "Snacks & sweets", "Supplements", "Vegetables", "Other", ""]) { const l = measuresOf(food({ name: "Iets", category: c })); expect(l.length).toBeGreaterThan(0); expect(l.length).toBeLessThanOrEqual(6); expect(new Set(l.map((m) => m.label)).size).toBe(l.length); for (const m of l) expect(measureIn({ serving_size: m.size, serving_label: m.label })).toEqual(m); }
    expect(measuresOf({ name: "Recipe", unit: "serving" })).toEqual([]);
  });
  it("a glass of 200 next to a product that calls 250 a glass; an old serving of the product is no measure", () => {
    const f = food({ name: "Melk", category: "Drinks", unit: "ml", serving_label: "glass", serving_size: 250 }); expect(measuresOf(f).map((m) => `${m.label} ${m.size}`)).toContain("glass 200");
    expect(measureIn({ serving_size: 200, serving_label: "glass" }, f)).toEqual({ label: "glass", size: 200 }); expect(measureIn({ serving_size: 250, serving_label: "glass" }, f)).toBeNull(); expect(measureIn({ serving_size: 180, serving_label: "glass" }, f)).toBeNull();
  });
  it("the next time it is there again, with the values of today", () => {
    const f = food(), last = { ...foodItem(food({ kcal: 999 })), amount: 12, serving_size: 6, serving_label: "tablespoon" };
    expect(again(foodItem(f), last, f)).toMatchObject({ amount: 12, serving_size: 6, serving_label: "tablespoon", nutrients: { kcal: 370 } });
    expect(again(foodItem(f), { ...foodItem(f), amount: 75 }, f)).toMatchObject({ amount: 75, serving_size: 50, serving_label: "portion" }); expect(again(foodItem(f), null, f)).toEqual(foodItem(f));
  });
});
describe("values not right", () => {
  const f = food({ fiber: null });
  it("only what differs", () => { expect(changesIn(valuesOf(f), { ...valuesOf(f), kcal: 350, fiber: 9 }).map((c) => [c.k, c.was, c.now])).toEqual([["kcal", 370, 350], ["fiber", null, 9]]); expect(changesIn(valuesOf(f), valuesOf(f))).toEqual([]); });
  it("something has to be said, and it has to be possible", () => {
    expect(reportProblem(f, valuesOf(f), " ")).toMatch(/Change the value/); expect(reportProblem(f, valuesOf(f), "Other recipe")).toBeNull(); expect(reportProblem(f, { ...valuesOf(f), kcal: 350 }, "")).toBeNull(); expect(reportProblem(f, { ...valuesOf(f), kcal: null }, "")).toMatch(/Calories/); expect(reportProblem(f, { ...valuesOf(f), protein: 60 }, "")).toMatch(/add up/);
  });
});
