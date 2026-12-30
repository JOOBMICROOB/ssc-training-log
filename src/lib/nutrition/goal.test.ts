import { describe, expect, it } from "vitest";
import { planOn, targetsOf } from "./calc";
import { goalFrom, goalLocked, goalNow, gramsOf, isOwnPlan, setGoal, shares, withOwnGoals } from "./goal";
import type { Plan } from "./types";

const g = (kcal: number) => ({ kcal, protein: 150, carbs: 300, fat: 70 });
const coach = (from: string, deleted = false) => ({ id: `c${from}`, valid_from: from, deleted, targets: { base: { ...g(3000), water: 3000 } } }) as unknown as Plan;
const at = (plans: Plan[], date: string) => targetsOf(planOn(plans, date), null)?.kcal;

describe("own goal", () => {
  it("counts for the days that were already logged, and a later change leaves those alone", () => {
    let list = setGoal(undefined, g(2500), "2027-02-10");
    expect(at(withOwnGoals([], { goals: list }), "2027-02-09")).toBe(2500);
    list = setGoal(list, g(2600), "2027-02-10"); // corrected on the same day
    expect(list).toHaveLength(1);
    list = setGoal(list, g(2800), "2027-02-20");
    const plans = withOwnGoals([], { goals: list });
    expect([at(plans, "2027-02-09"), at(plans, "2027-02-19"), at(plans, "2027-02-20")]).toEqual([2600, 2600, 2800]);
    expect(goalNow({ goals: list }, "2027-02-19")?.kcal).toBe(2600);
    expect(planOn(withOwnGoals([], { goals: [] }), "2027-02-20")).toBeNull();
  });
  it("never overrules a coach: from the first plan on, only the coach's plans count", () => {
    const goals = setGoal(setGoal(undefined, g(2500), "2027-02-01"), g(2000), "2027-02-20"), plans = withOwnGoals([coach("2027-02-10")], { goals });
    expect([at(plans, "2027-02-05"), at(plans, "2027-02-10"), at(plans, "2027-02-25")]).toEqual([2500, 3000, 3000]);
    expect(isOwnPlan(planOn(plans, "2027-02-25"))).toBe(false);
  });
  it("is locked for who a nutrition coach follows or made a plan for", () => {
    expect([goalLocked([], false), goalLocked([], true), goalLocked([coach("2027-03-01")], false), goalLocked([coach("2027-03-01", true)], false)]).toEqual([false, true, true, false]);
  });
  it("macros add up to the calories, and the shares always to 100", () => {
    const { goal } = goalFrom(2500, gramsOf("protein", 25, 2500), gramsOf("fat", 25, 2500));
    expect(goal).toEqual({ kcal: 2500, protein: 156, fat: 69, carbs: 314 });
    for (const [p, c, f] of [[156, 314, 69], [1, 1, 1], [33, 33, 15], [200, 0, 60]]) { const s = shares({ protein: p, carbs: c, fat: f })!; expect(s.protein + s.carbs + s.fat).toBe(100); }
    expect(shares({ protein: 0, carbs: 0, fat: 0 })).toBeNull();
  });
  it("says why something can't be a goal", () => {
    expect(goalFrom(900, 100, 30).why).toMatch(/too little/);
    expect(goalFrom(2000, 300, 120).why).toMatch(/more than your calories/);
    expect(goalFrom(null, 100, 30)).toEqual({ goal: null });
  });
});
