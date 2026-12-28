import { describe, it, expect } from "vitest";
import { changesBetween, evenly, followChart, mapNumbers, progress, setBlockRpe, stepRow, usualRpe } from "./progression";
import { deloadWeek, progressWeek, type Day, type ExRow, type Program, type Week } from "./coachProgram";
import { rpeLoadRange } from "../../lib/calc/rpeChart";

const row = (id: string, name: string, over: Partial<ExRow> = {}): ExRow => ({ id, name, cue: "", video: "", sets: 3, reps: "5", intensity: "rpe", value: "7", scheme: "Top set", mainLift: null, ...over });
const day = (id: string, weekday: number, exercises: ExRow[] = []): Day => ({ id, weekday, rest: !exercises.length, exercises });
const wk = (n: number, mon: ExRow[], name = `WEEK ${n}`): Week => ({ id: `w${n}`, name, status: "draft", startDate: `2027-01-${String(4 + 7 * (n - 1)).padStart(2, "0")}`, days: [day(`d${n}`, 1, mon), day(`r${n}`, 3)] });
const rows = (n: number) => [row(`a${n}`, "COMP SQUAT"), row(`b${n}`, "BENCH", { intensity: "fixed", value: "100" }), row(`c${n}`, "LEG CURL", { value: "9.5", scheme: "Accessory" })];
const prog = (weeks: Week[]): Program => ({ athleteId: "T", mesocycles: [{ id: "m", name: "B", color: "", weeks }] });
const vals = (p: Program, i: number) => p.mesocycles[0].weeks[i].days[0].exercises.map((e) => e.value);

describe("one exercise", () => {
  it("raises an RPE, keeps a range a range and stops at 10", () => {
    expect(stepRow(row("x", "SQUAT"), { rpe: 1 }).value).toBe("8");
    expect(stepRow(row("x", "SQUAT", { value: "7-8" }), { rpe: 0.5 }).value).toBe("7.5-8.5");
    expect(stepRow(row("x", "SQUAT", { value: "7,5" }), { rpe: 1 }).value).toBe("8,5");
    expect(stepRow(row("x", "SQUAT", { value: "9-10" }), { rpe: 1 }).value).toBe("10");
    const top = row("x", "SQUAT", { value: "10" });
    expect(stepRow(top, { rpe: 1 })).toBe(top);
  });
  it("raises loads by 3% on 2.5 kg, suggested loads too", () => {
    const fixed = (value: string) => row("x", "BENCH", { intensity: "fixed", value });
    expect(stepRow(fixed("100"), { pct: 3 }).value).toBe("102.5");
    expect(stepRow(fixed("182,5"), { pct: 3 }).value).toBe("187,5");
    expect(stepRow(fixed("30"), { pct: 3 }).value).toBe("30");
    expect(stepRow(row("x", "ROW", { suggest: "110-117,5" }), { pct: 3 }).suggest).toBe("112,5-120");
    expect(stepRow(row("x", "SQUAT", { intensity: "percent", value: "80" }), { pct: 3 }).value).toBe("82.5");
  });
  it("leaves back-offs, linked loads and holds alone", () => {
    for (const intensity of ["backoff", "linkpct", "seconds"] as const) {
      const r = row("x", "SQUAT", { intensity, value: "8" });
      expect(stepRow(r, { rpe: 1, pct: 3, kg: 2.5, points: 2 })).toBe(r);
    }
  });
  it("treats an AMRAP's number as a load, not an RPE", () => {
    const r = row("x", "BENCH", { reps: "AMRAP", value: "100", goalRpe: "8" });
    expect(stepRow(r, { rpe: 1 })).toMatchObject({ value: "100", goalRpe: "9" });
    expect(stepRow(r, { pct: 3 }).value).toBe("102.5");
  });
  it("moves a suggestion from the chart along, not one typed by hand", () => {
    const rms = { squat: 150 };
    const fromChart = row("x", "SQUAT", { suggest: rpeLoadRange(150, "5", "7")!.text });
    expect(stepRow(fromChart, { rpe: 1 }, rms).suggest).toBe(rpeLoadRange(150, "5", "8")!.text);
    const typed = row("x", "SQUAT", { suggest: "120" });
    expect(stepRow(typed, { rpe: 1 }, rms).suggest).toBe("120");
    expect(followChart(fromChart, { ...fromChart, reps: "3" }, rms).suggest).toBe(rpeLoadRange(150, "3", "7")!.text);
  });
  it("mapNumbers leaves text around the numbers", () => expect(mapNumbers("8-10 p.s.", (n) => n + 1)).toBe("9-11 p.s."));
});

describe("a new week made from another", () => {
  const src = wk(1, [row("a", "BENCH", { reps: "AMRAP", value: "100" }), row("b", "SQUAT", { intensity: "backoff", value: "8" }), row("c", "ROW", { value: "7-8" })]);
  it("keeps an AMRAP's load (it used to become 10 kg)", () => {
    expect(progressWeek(src, "W2").days[0].exercises.map((e) => e.value)).toEqual(["100", "8", "7-8"]);
    expect(deloadWeek(src, "DELOAD").days[0].exercises.map((e) => e.value)).toEqual(["100", "8", "6-7"]);
  });
  it("progresses what it should", () => {
    expect(progressWeek(src, "W2", { rpeDelta: 0.5, fixedDelta: 2.5, loadPct: 2 }).days[0].exercises.map((e) => e.value)).toEqual(["102.5", "8", "7.5-8.5"]);
  });
});

describe("a week or a whole block", () => {
  const p = prog([wk(1, rows(1)), wk(2, rows(2)), wk(3, rows(3), "DELOAD"), wk(4, rows(4))]);
  it("only this week", () => {
    const q = progress(p, "w2", { step: { rpe: 1 }, scope: "week" });
    expect(vals(q, 1)).toEqual(["8", "100", "10"]);
    expect(q.mesocycles[0].weeks[0]).toBe(p.mesocycles[0].weeks[0]);
    expect(vals(q, 3)).toEqual(["7", "100", "9.5"]);
    expect(changesBetween(p, q).map((c) => [c.name, c.from, c.to])).toEqual([["COMP SQUAT", "RPE 7", "RPE 8"], ["LEG CURL", "RPE 9.5", "RPE 10"]]);
  });
  it("this week and later, without the deload", () => {
    const q = progress(p, "w2", { step: { rpe: 1 }, scope: "later", pick: { families: ["squat"] } });
    expect([0, 1, 2, 3].map((i) => vals(q, i)[0])).toEqual(["7", "8", "7", "8"]);
    expect(vals(q, 1)[2]).toBe("9.5");
  });
  it("builds up from this week", () => {
    const q = progress(p, "w1", { step: { kg: 2.5 }, scope: "build" });
    expect([0, 1, 2, 3].map((i) => vals(q, i)[1])).toEqual(["100", "102.5", "100", "105"]);
    // 3% of a light load is lost on rounding in one week, but not over the block.
    const light = prog([1, 2, 3, 4].map((n) => wk(n, [row(`l${n}`, "CURL", { intensity: "fixed", value: "30" })])));
    expect([0, 1, 2, 3].map((i) => vals(progress(light, "w1", { step: { pct: 3 }, scope: "build" }), i)[0])).toEqual(["30", "30", "32.5", "32.5"]);
  });
  it("never touches a day that is already logged", () => {
    const q = progress(p, "w1", { step: { rpe: 1 }, scope: "later" }, {}, (w) => w.id === "w1");
    expect(vals(q, 0)).toEqual(vals(p, 0));
    expect(vals(q, 1)[0]).toBe("8");
  });
  it("sets one RPE per week, only on what runs on RPE", () => {
    const q = setBlockRpe(p, "m", ["7", "8", null, "9"], { schemes: ["Top set"] });
    expect([0, 1, 2, 3].map((i) => vals(q, i))).toEqual([["7", "100", "9.5"], ["8", "100", "9.5"], ["7", "100", "9.5"], ["9", "100", "9.5"]]);
    expect(evenly(7, 9.5, 6)).toEqual([7, 7.5, 8, 8.5, 9, 9.5]);
    expect(usualRpe(p.mesocycles[0].weeks[0], { families: ["squat"] })).toBe("7");
  });
});
