import { describe, expect, it } from "vitest";
import type { AthleteData } from "../../../lib/nutrition/insights";
import type { DayRow, DayTotals, Plan } from "../../../lib/nutrition/types";
import { against, answerMark, askedIn, atLeast, avgMark, dayOf, landing, RECENT, sentFor, spansOf, weekOf } from "./recap";

const TODAY = "2027-01-01"; // a Friday
const plan: Plan = { id: "p", user_id: "u", valid_from: "2026-12-01", phase: "gain", label: "", targets: { base: { kcal: 3000, protein: 160, carbs: 400, fat: 80, water: 3000 }, rest: { kcal: 2600, protein: 160, carbs: 300, fat: 80, water: 3000 } }, schedule: { training: [1, 3, 5] }, goal: {}, message: "", deleted: false, client_at: 0 } as Plan;
const ate = (date: string, kcal: number, protein: number, carbs: number, fat: number, fiber = 30): [string, DayTotals] => [date, { user_id: "u", date, items: 5, kcal, protein, carbs, fat, fiber }];
const day = (date: string, water_ml: number, checkin = {}): [string, DayRow] => [date, { user_id: "u", date, water_ml, day_type: null, checkin, client_at: 0 } as DayRow];
const data = (totals: [string, DayTotals][], days: [string, DayRow][] = []): AthleteData => ({ plans: [plan], totals: new Map(totals), days: new Map(days), weights: [], info: () => ({ trains: null, meet: false }), classLimit: null, className: "", meet: null });

describe("the colour of a value", () => {
  it("uses the range the athlete sees: 15% either side, and twice that", () => { expect([3000, 3450, 2550, 3451, 2549, 3900, 2100, 3901, 2099].map((v) => against(v, 3000))).toEqual(["good", "good", "good", "near", "near", "near", "near", "off", "off"]); expect(against(100, null)).toBeNull(); });
  it("more water or fiber than asked is fine", () => { expect(atLeast(5000, 3000)).toBe("good"); expect(atLeast(2300, 3000)).toBe("near"); expect(atLeast(1000, 3000)).toBe("off"); });
  it("a high number is the hard side for stress, hunger and cravings", () => { expect(answerMark("stress", 5)).toBe("off"); expect(answerMark("stress", 1)).toBe("good"); expect(answerMark("sleep", 5)).toBe("good"); expect(answerMark("sleep", 2)).toBe("near"); expect(answerMark("mood", 3)).toBeNull(); expect(answerMark("steps", 9000)).toBeNull(); expect(answerMark("sleep_hours", 5)).toBe("off"); expect(answerMark("supp", 2)).toBe("near"); });
});
describe("a day and a week", () => {
  const d = data([ate("2026-12-28", 3000, 160, 400, 80), ate("2026-12-29", 2600, 160, 500, 80), ate("2026-12-30", 700, 40, 90, 20), ate(TODAY, 900, 50, 100, 30)], [day("2026-12-28", 3200, { sleep: 4 }), day("2026-12-30", 1000, { stress: 4, steps: 8000 })]);
  it("is held against the target of that kind of day", () => { const a = dayOf(d, {}, "2026-12-29", TODAY); expect(a.type).toBe("rest"); expect(a.target?.kcal).toBe(2600); expect(a.mark).toMatchObject({ kcal: "good", carbs: "off" }); expect(a.hit).toBe(3); });
  it("half logged, still going on or empty: the numbers stay, without a colour", () => { for (const x of ["2026-12-30", TODAY, "2026-12-31", "2027-01-02"]) { const a = dayOf(d, {}, x, TODAY); expect(a.hit).toBeNull(); expect(a.mark.kcal).toBeUndefined(); } expect(dayOf(d, {}, "2026-12-30", TODAY)).toMatchObject({ state: "part", value: { kcal: 700 }, mark: { water: "off" } }); expect(dayOf(d, {}, TODAY, TODAY).state).toBe("today"); });
  it("counts the days inside the range over the days that count", () => { const w = weekOf(d, {}, "2026-12-28", "2027-01-03", TODAY); expect(w.days).toHaveLength(7); expect(w.of).toBe(2); expect(w.hits).toEqual({ kcal: 2, protein: 2, carbs: 1, fat: 2 }); expect(w.avg.kcal).toBe(2800); expect(avgMark(w.avg, "kcal")).toBe("good"); });
  it("fiber has a colour only when the coach set a minimum", () => { expect(dayOf(d, {}, "2026-12-28", TODAY).mark.fiber).toBeNull(); expect(dayOf(d, { food: { fiberTraining: { from: 30 } } }, "2026-12-28", TODAY).mark.fiber).toBe("good"); });
  it("only asks room for what was answered", () => { expect(askedIn(d, ["2026-12-28", "2026-12-30"]).map(([, l]) => l)).toEqual([[], ["sleep"], ["stress"], ["steps"]]); });
});
describe("which weeks", () => {
  const t = { startsOn: 1, blocks: [{ name: "OLD", from: "2026-04-06", to: "2026-05-03" }, { name: "VOLUME", from: "2026-11-02", to: "2026-11-29" }, { name: "PEAK", from: "2026-12-21", to: "2027-01-17" }], weekNames: { "2026-12-28": "WEEK TWO" } };
  it("blocks, the newest first, without weeks that still have to start or are too old", () => { const s = spansOf(t, TODAY, "2026-07-03"); expect(s.map((x) => x.name)).toEqual(["PEAK", "VOLUME", "Last 12 weeks"]); expect(s[0].weeks.map((w) => w.name)).toEqual(["Week 1", "WEEK TWO"]); expect(s[2].weeks).toHaveLength(12); });
  it("opens on the week that runs; without a program, or between two blocks, in the last twelve weeks", () => { const at = (x: typeof t, today = TODAY) => { const l = landing(spansOf(x, today, "2026-07-03"), today); return [l.span.id, l.week.from]; }; expect(at(t)).toEqual(["2026-12-21", "2026-12-28"]); expect(at({ ...t, blocks: [] })).toEqual([RECENT, "2026-12-28"]); expect(at(t, "2026-12-09")).toEqual([RECENT, "2026-12-07"]); });
  it("a week that starts on Sunday stays one", () => { const s = spansOf({ startsOn: 0, blocks: [], weekNames: {} }, TODAY, "2026-07-03"); expect(s[0].weeks.at(-1)).toMatchObject({ from: "2026-12-27", to: "2027-01-02" }); });
  it("the weekly check-in belongs to the week it looks back on", () => { const w = { from: "2026-12-21", to: "2026-12-27", name: "" }; expect(sentFor({ "2026-12-28": { at: "", note: "a" } }, w)?.note).toBe("a"); expect(sentFor({ "2026-12-26": { at: "", note: "b" } }, w)?.note).toBe("b"); expect(sentFor({ "2026-12-21": { at: "" } }, w)).toBeNull(); });
});
