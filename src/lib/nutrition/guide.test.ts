import { describe, expect, it } from "vitest";
import { askedOf, ASKED, checkinStatus } from "../../app/athlete/nutrition/checkin";
import { appPoint, appRect } from "../../app/athlete/upright";
import { cleanItems, doseText, guideAmount, oddAmount, rangeOf, shownRows } from "./guide";
import type { Supplement } from "./types";

describe("guidelines", () => {
  it("the recommended range is 15% either side of the target", () => { expect(rangeOf(400)).toEqual([340, 460]); expect(rangeOf(2150)).toEqual([1828, 2473]); expect(rangeOf(0)).toEqual([0, 0]); });
  it("amounts read naturally", () => {
    expect(guideAmount({ from: 40 }, "g")).toBe("40 g"); expect(guideAmount({ from: 500, to: 750, per: "an hour" }, "ml")).toBe("500 – 750 ml an hour");
    expect(guideAmount({ from: 2500, to: 3000, per: "a day" }, "ml")).toBe("2,5 – 3 L a day"); expect(guideAmount({ from: 500, to: 1000 }, "ml")).toBe("500 – 1000 ml"); expect(guideAmount({ to: 30 }, "g")).toBe("30 g"); expect(guideAmount({ from: 30, to: 30 }, "g")).toBe("30 g"); expect(guideAmount({ note: "x" }, "g")).toBe(""); expect(guideAmount(undefined, "g")).toBe("");
  });
  it("only what the coach filled in shows", () => {
    expect(shownRows({}, "food")).toEqual([]); expect(shownRows({ food: { fiberRest: { from: 30 }, preMeal: { note: "Rice" }, postCarbs: { note: "  " } } }, "food").map((g) => [g.title, g.rows.map((r) => r.key)])).toEqual([["Fiber", ["fiberRest"]], ["Pre-workout nutrition", ["preMeal"]]]);
  });
  it("saves without empty parts, with the lowest amount first", () => { expect(cleanItems({ a: { from: 80, to: 60, timing: " Before " }, b: { note: " " }, c: { per: "a day", note: "Sip" }, d: { from: 0 } })).toEqual({ a: { from: 60, to: 80, timing: "Before" }, c: { note: "Sip" }, d: { from: 0 } }); });
  it("catches a slip of the finger", () => { expect([oddAmount(50, "g"), oddAmount(5000, "g"), oddAmount(5000, "ml"), oddAmount(-1, "g"), oddAmount(null, "g")]).toEqual([false, true, false, true, false]); });
  it("a dose with its unit, one tablet without an s", () => { const s = (dose: number | null, unit: string) => doseText({ dose, unit } as Supplement); expect([s(5, "g"), s(1, "tablets"), s(2, "tablets"), s(0.5, "scoops"), s(null, "g")]).toEqual(["5 g", "1 tablet", "2 tablets", "0,5 scoops", ""]); });
});
describe("the status of the check-in", () => {
  const all = Object.fromEntries(ASKED.map((f) => [f, 3]));
  it("follows the questions this athlete gets", () => {
    expect(checkinStatus(false, all).state).toBe("off"); expect(checkinStatus(true, {}).state).toBe("none"); expect(checkinStatus(true, { mood: 3 })).toMatchObject({ state: "part", filled: 1 }); expect(checkinStatus(true, all).state).toBe("done");
    expect(checkinStatus(true, { mood: 3 }, ASKED.filter((f) => f !== "mood")).state).toBe("done"); expect(checkinStatus(true, all, ASKED).state).toBe("off"); expect(askedOf(["hrv"])).not.toContain("hrv");
  });
  it("training feeling and extra cardio don't hold up a rest day", () => { const { strength: _s, endurance: _e, cardio_min: _m, cardio_kcal: _k, ...rest } = all; expect(checkinStatus(true, rest).state).toBe("done"); expect(checkinStatus(true, { strength: 4 }).state).toBe("part"); expect(checkinStatus(true, { strength: 4 }, ASKED.filter((f) => f !== "strength")).state).toBe("done"); });
  it("a question that is no longer asked doesn't count", () => { expect(checkinStatus(true, { hrv: 60 }, ["hrv"]).state).toBe("none"); });
});
describe("a phone held sideways", () => {
  // Screen 800 wide, 400 high; the app is 400 wide and 800 high, with its top at the left (-90) or the right (90).
  it("finds the same place in the app", () => {
    const w = globalThis as unknown as { window?: unknown }, had = w.window; w.window = { innerWidth: 800, innerHeight: 400 };
    expect(appPoint({ clientX: 0, clientY: 400 }, -90)).toEqual({ x: 0, y: 0 }); expect(appPoint({ clientX: 800, clientY: 0 }, -90)).toEqual({ x: 400, y: 800 });
    expect(appPoint({ clientX: 800, clientY: 0 }, 90)).toEqual({ x: 0, y: 0 }); expect(appPoint({ clientX: 100, clientY: 50 }, 90)).toEqual({ x: 50, y: 700 }); expect(appPoint({ clientX: 7, clientY: 9 }, 0)).toEqual({ x: 7, y: 9 });
    const el = { getBoundingClientRect: () => ({ left: 100, right: 160, top: 50, bottom: 350, width: 60, height: 300 }) } as unknown as Element;
    expect(appRect(el, -90)).toEqual({ left: 50, top: 100, width: 300, height: 60 }); expect(appRect(el, 90)).toEqual({ left: 50, top: 640, width: 300, height: 60 }); w.window = had;
  });
});
