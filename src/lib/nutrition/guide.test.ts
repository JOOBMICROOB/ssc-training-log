import { describe, expect, it } from "vitest";
import { askedOf, ASKED, CHECKIN, checkinStatus, missingWhy, needsWhy, reasonsFor, whyParts, whyText } from "../../app/athlete/nutrition/checkin";
import { appPoint, appRect } from "../../app/athlete/upright";
import { cleanItems, doseReady, doseText, folded, GUIDE, guideAmount, oddAmount, rangeOf, shownRows } from "./guide";
import type { CheckinField, Supplement } from "./types";

describe("guidelines", () => {
  it("the recommended range is 15% either side of the target", () => { expect(rangeOf(400)).toEqual([340, 460]); expect(rangeOf(2150)).toEqual([1828, 2473]); expect(rangeOf(0)).toEqual([0, 0]); });
  it("amounts read naturally", () => {
    expect(guideAmount({ from: 40 }, "g")).toBe("40 g"); expect(guideAmount({ from: 500, to: 750, per: "an hour" }, "ml")).toBe("500 – 750 ml an hour");
    expect(guideAmount({ from: 2500, to: 3000, per: "a day" }, "ml")).toBe("2,5 – 3 L a day"); expect(guideAmount({ from: 500, to: 1000 }, "ml")).toBe("500 – 1000 ml"); expect(guideAmount({ to: 30 }, "g")).toBe("30 g"); expect(guideAmount({ from: 30, to: 30 }, "g")).toBe("30 g"); expect(guideAmount({ note: "x" }, "g")).toBe(""); expect(guideAmount(undefined, "g")).toBe("");
  });
  it("only what the coach filled in shows", () => {
    expect(shownRows({}, "food")).toEqual([]); expect(shownRows({ food: { fiberRest: { from: 30 }, preMeal: { note: "Rice" }, postCarbs: { note: "  " } } }, "food").map((g) => [g.title, g.rows.map((r) => r.key)])).toEqual([["Minimum fiber intake", ["fiberRest"]], ["Pre-workout nutrition", ["preMeal"]]]);
  });
  it("saves without empty parts, with the lowest amount first", () => { expect(cleanItems({ a: { from: 80, to: 60, timing: " Before " }, b: { note: " " }, c: { per: "a day", note: "Sip" }, d: { from: 0 } })).toEqual({ a: { from: 60, to: 80, timing: "Before" }, c: { note: "Sip" }, d: { from: 0 } }); });
  it("catches a slip of the finger", () => { expect([oddAmount(50, "g"), oddAmount(5000, "g"), oddAmount(5000, "ml"), oddAmount(-1, "g"), oddAmount(null, "g")]).toEqual([false, true, false, true, false]); });
  it("a dose with its unit, one tablet without an s", () => { const s = (dose: number | null, unit: string) => doseText({ dose, unit } as Supplement); expect([s(5, "g"), s(1, "tablets"), s(2, "tablets"), s(0.5, "scoops"), s(null, "g")]).toEqual(["5 g", "1 tablet", "2 tablets", "0,5 scoops", ""]); });
});
describe("guidelines with a limit, shown or hidden", () => {
  const row = (part: keyof typeof GUIDE, key: string) => GUIDE[part].flatMap((g) => g.rows).find((r) => r.key === key)!;
  it("a hidden block stays with the coach and not with the athlete", () => {
    const g = { hydration: { daily: { from: 2500, hide: true }, pre: { from: 500 } } };
    expect(shownRows(g, "hydration").flatMap((x) => x.rows.map((r) => r.key))).toEqual(["pre"]); expect(shownRows(g, "hydration", true).flatMap((x) => x.rows.map((r) => r.key))).toEqual(["daily", "pre"]);
    expect(cleanItems({ daily: { from: 2500, hide: true }, pre: { hide: true }, strength: { hide: undefined } })).toEqual({ daily: { from: 2500, hide: true }, pre: { hide: true } });
  });
  it("an old range becomes one amount, and what the coach wrote stays", () => {
    expect(folded({ from: 30, to: 40, note: "Oats" }, row("food", "fiberRest"))).toEqual({ from: 30, note: "Oats" });
    expect(folded({ from: 30, to: 50, timing: "Before training" }, row("rpe", "rpe8"))).toEqual({ from: 30, note: "Before training." });
    expect(folded({ from: 500, to: 750, timing: "Before." }, row("hydration", "pre"))).toEqual({ from: 500, to: 750, note: "Before." });
    expect(folded({ to: 15 }, row("food", "postFat"))).toEqual({ from: 15 }); expect(folded({ from: 60, to: 80, timing: "2 h before" }, row("food", "preMeal"))).toEqual({ from: 60, to: 80, timing: "2 h before" });
    const once = folded({ from: 30, to: 40, note: "Oats" }, row("food", "fiberRest")); expect(folded(once, row("food", "fiberRest"))).toEqual(once);
  });
  it("a supplement has one dose or a range", () => {
    const s = (x: Partial<Supplement>) => ({ dose: null, unit: "mg/kg", ...x }) as Supplement;
    expect(doseText(s({ dose: 3, range: true, dose_to: 6 }))).toBe("3 – 6 mg/kg"); expect(doseText(s({ dose: 3 }))).toBe("3 mg/kg"); expect(doseText(s({ dose: 3, dose_to: 6 }))).toBe("3 mg/kg");
    expect([s({}), s({ dose: 3 }), s({ dose: 3, range: true }), s({ dose: 3, range: true, dose_to: 3 }), s({ dose: 3, range: true, dose_to: 6 }), s({ dose: -1 })].map(doseReady)).toEqual([true, true, false, false, true, false]);
  });
});
describe("an answer that stands out", () => {
  it("asks for words on the hard side of the scale", () => {
    for (const f of Object.keys(CHECKIN) as CheckinField[]) if (CHECKIN[f].scale && f !== "energy") { const high = ["stress", "hunger", "cravings"].includes(f); expect([1, 2, 3, 4, 5].filter((v) => needsWhy(f, v)), f).toEqual(high ? [4, 5] : [1, 2]); }
    expect([4, 6, 6.5, null].map((v) => needsWhy("sleep_hours", v))).toEqual([true, true, false, false]); expect(needsWhy("hrv", 1)).toBe(false);
  });
  it("can't be saved without them, unless it was saved before this was asked", () => {
    expect(missingWhy(ASKED, { mood: 2 }, {})).toBe("mood"); expect(missingWhy(ASKED, { mood: 2, why_mood: " " }, {})).toBe("mood"); expect(missingWhy(ASKED, { mood: 2, why_mood: "Tired" }, {})).toBeUndefined();
    expect(missingWhy(ASKED, { mood: 2 }, { mood: 2 })).toBeUndefined(); expect(missingWhy(ASKED, { mood: 1 }, { mood: 2 })).toBe("mood"); expect(missingWhy(ASKED, { mood: 2, why_mood: "" }, { mood: 2, why_mood: "Tired" })).toBe("mood");
  });
});
describe("the reason, tapped in boxes", () => {
  it("is one line, and comes back as boxes and words", () => {
    for (const [p, n, t] of [[["Travel", "Stress"], " late  flight ", "Stress, travel: late flight"], [["Something else"], "", "Something else"], [[], "Bad night", "Bad night"], [[], " ", ""]] as [string[], string, string][]) expect(whyText(p, n)).toBe(t);
    expect(whyParts("Stress, travel: late: flight")).toEqual({ picked: ["Stress", "Travel"], note: "late: flight" }); expect(whyParts("Tired, long day")).toEqual({ picked: [], note: "Tired, long day" }); expect(whyParts("")).toEqual({ picked: [], note: "" });
  });
  it("never offers the question itself as its reason", () => { expect(reasonsFor("sleep")).not.toContain("Sleep"); expect(reasonsFor("stress")).not.toContain("Stress"); expect(reasonsFor("mood")).toContain("Stress"); });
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
