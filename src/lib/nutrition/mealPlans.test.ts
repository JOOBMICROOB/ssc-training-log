import { describe, expect, it } from "vitest";
import { quickAmounts, sum } from "./calc";
import { activePlan, freshPlan, isLogged, offered, planItems, slotName, slotsWith } from "./mealPlans";
import { oddSweat, sweat } from "./sweat";
import { DEFAULT_MEALS, type Entry, type Food, type Item, type MealPlan } from "./types";

const it1 = (over: Partial<Item> = {}): Item => ({ food_id: "f", recipe_id: null, name: "Oats", brand: "", amount: 80, unit: "g", basis: 100, nutrients: { kcal: 370, protein: 13, carbs: 60, fat: 7 }, serving_size: 40, serving_label: "scoop", ...over });
const plan = (id: string, sort: number, meals: MealPlan["meals"]): MealPlan => ({ id, user_id: "u", name: id, note: "", sort, meals, deleted: false, client_at: 1 });
const A = plan("A", 0, [{ id: "a1", name: "Breakfast", slot: "breakfast", items: [it1()] }, { id: "a2", name: "Lunch", slot: "lunch", items: [it1()] }, { id: "a3", name: "Pre-workout", slot: "", items: [it1()] }, { id: "a4", name: "Snack 1", slot: "snacks", items: [it1()] }, { id: "a5", name: "Snack 2", slot: "snacks", items: [it1()] }]);
const B = plan("B", 1, [{ id: "b1", name: "Breakfast", slot: "breakfast", items: [it1({ amount: 40 })] }]);
const line = (meal: string, plan_meal?: string) => ({ ...it1(), id: "e", meal, plan_meal, deleted: false }) as Entry;

describe("meal plans in the diary", () => {
  it("follows the chosen version, or the first when that one is gone", () => { expect(activePlan([A, B], "B")).toBe(B); expect(activePlan([A, B], "gone")).toBe(A); expect(activePlan([], "A")).toBeNull(); });
  it("a moment of its own comes right after the meal it follows, and leaves with its version", () => {
    expect(slotsWith(DEFAULT_MEALS, A).map((s) => s.name)).toEqual(["Breakfast", "Lunch", "Pre-workout", "Dinner", "Snacks"]);
    expect(slotsWith(DEFAULT_MEALS, B)).toEqual(DEFAULT_MEALS); expect(slotName("a3", DEFAULT_MEALS, [A, B])).toBe("Pre-workout"); expect(DEFAULT_MEALS.length).toBe(4);
  });
  it("offers only the meals of the version followed now, until they are logged", () => {
    expect(offered(A, "breakfast", DEFAULT_MEALS, []).map((m) => m.id)).toEqual(["a1"]); expect(offered(B, "breakfast", DEFAULT_MEALS, []).map((m) => m.id)).toEqual(["b1"]);
    expect(offered(A, "snacks", DEFAULT_MEALS, [line("snacks", "a4")]).map((m) => m.id)).toEqual(["a5"]);
    expect(offered(A, "lunch", DEFAULT_MEALS, [line("lunch")])).toEqual([]); // ate something else
    expect(isLogged(A.meals[0], [line("breakfast", "a1")])).toBe(true); expect(offered(null, "lunch", DEFAULT_MEALS, [])).toEqual([]);
  });
  it("logging copies the lines and leaves the plan as it is", () => { const before = JSON.stringify(A), l = planItems(A.meals[0], 0.5); expect(l[0]).toMatchObject({ amount: 40, plan_meal: "a1" }); expect(sum(l).kcal).toBeCloseTo(148); expect(JSON.stringify(A)).toBe(before); });
  it("uses today's label, and the plan's own numbers when the product is unknown", () => {
    const f = { id: "f", name: "Oats new", brand: "B", unit: "g", kcal: 400, protein: 14, carbs: 60, fat: 8, sat_fat: null, sugars: null, fiber: null, salt: 0.1, micros: {}, serving_size: null, serving_label: "" } as unknown as Food;
    expect(freshPlan(A, () => f).meals[0].items[0]).toMatchObject({ name: "Oats new", amount: 80, nutrients: { kcal: 400, salt: 0.1 } }); expect(freshPlan(A, () => undefined).meals[0].items[0].name).toBe("Oats");
  });
});
describe("a sweat test", () => {
  it("weight change, sweat loss with the fluid in litres, and the share of body weight", () => { const s = sweat(80, 79, 750)!; expect(s.change).toBeCloseTo(1); expect(s.loss).toBeCloseTo(1.75); expect(s.pct).toBeCloseTo(1.25); });
  it("drinking more than you sweat makes you heavier, not wrong", () => { const s = sweat(70, 70.2, 600)!; expect(s.change).toBeCloseTo(-0.2); expect(s.loss).toBeCloseTo(0.4); expect(oddSweat(s)).toBe(false); });
  it("waits for all three numbers and warns about odd ones", () => { expect(sweat(80, null, 0)).toBeNull(); expect(sweat(80, 79, null)).toBeNull(); expect(sweat(0, 79, 0)).toBeNull(); expect(oddSweat(sweat(80, 90, 0)!)).toBe(true); expect(oddSweat(sweat(80, 70, 0)!)).toBe(true); });
});
describe("amounts under the field", () => {
  it("never more than two, never the same twice", () => {
    const t = (o: Partial<Item>, pack?: Parameters<typeof quickAmounts>[1]) => quickAmounts(it1(o), pack).map(([, v]) => v);
    expect(t({})).toEqual([40, 100]); expect(t({ serving_size: 100 })).toEqual([100, 200]); expect(t({ serving_size: null }, { package_size: 330, package_label: "can" })).toEqual([330, 100]);
    expect(t({ serving_size: null })).toEqual([100, 50]); expect(t({ unit: "serving" })).toEqual([1, 2]);
  });
});
