import { describe, it, expect } from "vitest";
import * as ops from "./programOps";
import { landing } from "./OrderList";
import { toTemplate, type Program, type ExRow, type Week, type Day } from "./coachProgram";

const row = (id: string, name: string, over: Partial<ExRow> = {}): ExRow => ({ id, name, cue: "", video: "", sets: 3, reps: "5", intensity: "rpe", value: "7", scheme: "Top set", mainLift: null, ...over });
const day = (id: string, weekday: number, exercises: ExRow[] = [], over: Partial<Day> = {}): Day => ({ id, weekday, rest: !exercises.length, exercises, ...over });
const wk = (n: number, start: string, mon: ExRow[], over: Partial<Week> = {}): Week => ({
  id: `w${n}`, name: `WEEK ${n}`, status: "published", startDate: start,
  days: [day(`${n}mo`, 1, mon), day(`${n}tu`, 2), day(`${n}we`, 3, [row(`${n}row`, "ROW")]), day(`${n}th`, 4), day(`${n}fr`, 5), day(`${n}sa`, 6), day(`${n}su`, 0)], ...over,
});
const prog = (): Program => ({
  athleteId: "T", currentWeekId: "w1",
  mesocycles: [{ id: "m1", name: "B1", color: "#000", weeks: [
    wk(1, "2027-01-04", [row("a1", "SQUAT", { value: "6" }), row("b1", "BENCH"), row("c1", "SQUAT", { intensity: "linkpct", value: "10", linkEi: 0 })]),
    wk(2, "2027-01-11", [row("a2", "SQUAT", { value: "6" }), row("b2", "BENCH")]),
    wk(3, "2027-01-18", [row("a3", "SQUAT", { value: "6" }), row("b3", "BENCH")]),
  ] }, { id: "m2", name: "B2", color: "#000", weeks: [wk(9, "2027-03-01", [])] }],
});
const W = (p: Program, id: string) => ops.findWeek(p, id)!.week;
const mon = (p: Program, n: number) => W(p, `w${n}`).days.find((d) => d.weekday === 1)!.exercises;
const monday = (n: number): ops.Loc => ({ dayId: `${n}mo` });

describe("editing exercises", () => {
  it("only touches the week that is edited", () => {
    const p = prog();
    const q = ops.patchRow(p, { weekId: "w2", loc: monday(2), exId: "a2" }, { value: "8" });
    expect(mon(q, 2)[0].value).toBe("8");
    expect(W(q, "w1")).toBe(W(p, "w1"));
    expect(q.mesocycles[1]).toBe(p.mesocycles[1]);
  });
  it("keeps a linked load on its source when rows move, and lets go when the source is removed", () => {
    const p = prog();
    const down = ops.nudgeRow(p, { weekId: "w1", loc: monday(1), exId: "a1" }, 1); // bench, squat, linked
    expect(mon(down, 1).map((e) => e.id)).toEqual(["b1", "a1", "c1"]);
    expect(mon(down, 1)[2].linkEi).toBe(1);
    expect(mon(ops.removeRow(p, { weekId: "w1", loc: monday(1), exId: "b1" }), 1)[1].linkEi).toBe(0);
    expect(mon(ops.removeRow(p, { weekId: "w1", loc: monday(1), exId: "a1" }), 1)[1].linkEi).toBeUndefined();
  });
  it("moves on a drop inside the week, copies on a drop into another week", () => {
    const p = prog();
    const moved = ops.dropRow(p, { weekId: "w1", loc: monday(1), exId: "b1" }, { weekId: "w1", loc: { dayId: "1we" }, before: "1row" });
    expect(mon(moved, 1).map((e) => e.id)).toEqual(["a1", "c1"]);
    expect(W(moved, "w1").days[2].exercises.map((e) => e.id)).toEqual(["b1", "1row"]);
    const copied = ops.dropRow(p, { weekId: "w1", loc: monday(1), exId: "b1" }, { weekId: "w2", loc: monday(2), before: null });
    expect(mon(copied, 1)).toHaveLength(3);
    expect(mon(copied, 2)[2]).toMatchObject({ name: "BENCH" });
    expect(mon(copied, 2)[2].id).not.toBe("b1");
  });
  it("dropping an exercise on itself changes nothing", () => {
    const p = prog();
    expect(ops.dropRow(p, { weekId: "w1", loc: monday(1), exId: "b1" }, { weekId: "w1", loc: monday(1), before: "b1" })).toBe(p);
  });
  it("edits Option B and the pain alternative apart from the session", () => {
    let p = ops.addRow(prog(), "w1", { dayId: "1mo", alt: true }, row("x", "LEG PRESS"));
    p = ops.addRow(p, "w1", { pain: true }, row("y", "BIKE"));
    p = ops.patchRow(p, { weekId: "w1", loc: { dayId: "1mo", alt: true }, exId: "x" }, { sets: 5 });
    expect(W(p, "w1").days[0].alt![0].sets).toBe(5);
    expect(W(p, "w1").pain).toHaveLength(1);
    expect(mon(p, 1)).toHaveLength(3);
  });
});

describe("across the block", () => {
  it("ramps one slot evenly over all weeks", () => {
    const p = ops.rampRow(prog(), "w1", "1mo", "a1", 6, 8);
    expect([1, 2, 3].map((n) => mon(p, n)[0].value)).toEqual(["6", "7", "8"]);
    expect(mon(p, 2)[1].value).toBe("7"); // bench untouched
  });
  it("auto-ramp fills in the weeks before the edited one and keeps week 1", () => {
    const p = ops.patchRow(prog(), { weekId: "w3", loc: monday(3), exId: "a3" }, { value: "9" });
    const q = ops.autoRamp(p, "w3", "3mo", "a3", "value");
    expect([1, 2, 3].map((n) => mon(q, n)[0].value)).toEqual(["6", "7.5", "9"]);
  });
  it("pushes an exercise to later weeks only", () => {
    const p = ops.patchRow(prog(), { weekId: "w2", loc: monday(2), exId: "b2" }, { name: "CLOSE GRIP" });
    const q = ops.pushRowLater(p, "w2", "2mo", "b2");
    expect([1, 2, 3].map((n) => mon(q, n)[1].name)).toEqual(["BENCH", "CLOSE GRIP", "CLOSE GRIP"]);
  });
});

describe("weeks and days", () => {
  it("never puts a copied week on a date that is taken", () => {
    const { program, ids } = ops.copyForward(prog(), "m1", "w1", 2, { rpeDelta: 1 });
    const weeks = program.mesocycles[0].weeks;
    expect(weeks.map((w) => w.startDate)).toEqual(["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"]);
    expect(weeks.slice(3).map((w) => w.id)).toEqual(ids);
    expect(weeks[4].days[0].exercises[0].value).toBe("8"); // 6 → 7 → 8
    expect(weeks.slice(3).every((w) => w.status === "draft")).toBe(true);
    expect(ops.addDeload(prog(), "m1", "w1").program.mesocycles[0].weeks[3]).toMatchObject({ name: "DELOAD", startDate: "2027-01-25" });
  });
  it("swaps two days, copies to the next empty one, and clears", () => {
    const p = ops.moveDay(prog(), "w1", "1mo", 3);
    expect(W(p, "w1").days.find((d) => d.id === "1mo")!.weekday).toBe(3);
    expect(W(p, "w1").days.find((d) => d.id === "1we")!.weekday).toBe(1);
    const dup = ops.duplicateDay(prog(), "w1", "1mo")!;
    expect(W(dup, "w1").days[1].exercises.map((e) => e.name)).toEqual(["SQUAT", "BENCH", "SQUAT"]);
    expect(W(dup, "w1").days[1].rest).toBe(false);
    expect(toTemplate(W(ops.clearDay(prog(), "w1", "1mo"), "w1"))[1].rest).toBe(true);
  });
  it("removes a week, and the block with its last week", () => {
    const p = ops.removeWeek(prog(), "w1");
    expect(p.currentWeekId).toBeUndefined();
    expect(p.mesocycles[0].weeks).toHaveLength(2);
    expect(ops.removeWeek(prog(), "w9").mesocycles).toHaveLength(1);
  });
  it("picks the usual scheme for a new name without touching a load set on purpose", () => {
    expect(ops.smartScheme([row("a", "COMP SQUAT")], "a")).toEqual({ scheme: "Top set" });
    expect(ops.smartScheme([row("a", "SQUAT"), row("b", "PAUSED SQUAT")], "b")).toEqual({ scheme: "Working set" });
    expect(ops.smartScheme([row("a", "LATERAL RAISE")], "a")).toEqual({ scheme: "Accessory", intensity: "failure", value: "" });
    expect(ops.smartScheme([row("a", "LATERAL RAISE", { intensity: "fixed", value: "8" })], "a")).toEqual({ scheme: "Accessory" });
  });
});

describe("the order of a session", () => {
  const boxes = [0, 58, 116, 174].map((top) => ({ top, height: 58 }));
  it("a dragged line lands past every neighbour whose middle it passed", () => {
    expect(landing(boxes, 0, 20)).toBe(0);
    expect(landing(boxes, 0, 60)).toBe(1);
    expect(landing(boxes, 0, 900)).toBe(3);
    expect(landing(boxes, 3, -120)).toBe(1);
    expect(landing(boxes, 2, -900)).toBe(0);
  });
  it("says which load lost the exercise it hung on", () => {
    const p = prog(), r = { weekId: "w1", loc: monday(1), exId: "a1" };
    expect(ops.lostLink(p, ops.nudgeRow(p, r, 1), r)).toBeUndefined(); // still before the linked one
    const last = ops.dropRow(p, r, { weekId: "w1", loc: monday(1), before: null });
    expect(mon(last, 1).map((e) => e.id)).toEqual(["b1", "c1", "a1"]);
    expect(ops.lostLink(p, last, r)?.id).toBe("c1");
  });
});
