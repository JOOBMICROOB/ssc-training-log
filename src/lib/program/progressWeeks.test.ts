import { describe, it, expect } from "vitest";
import { getSession, type WeekTemplate } from "./program";
import { liftProgress, weekTonnage } from "./progress";

const rest = { rest: true, exercises: [] };
const day = (reps: string) => ({ rest: false, exercises: [{ name: "Squat", mainLift: "squat", kind: "compound", competition: true, scheme: "", sets: [{ targetReps: reps }] }] });
const empty = [rest, rest, rest, rest, rest, rest, rest] as unknown as WeekTemplate;
const w1 = [rest, day("5"), rest, rest, rest, rest, rest] as unknown as WeekTemplate;
const w2 = [rest, rest, day("1"), rest, rest, rest, rest] as unknown as WeekTemplate;
const logs = { "2026-12-21": { sets: { "0_0": { weightKg: 120 } } }, "2026-12-29": { sets: { "0_0": { weightKg: 150 } } } };
const on = (d: string) => getSession(d < "2026-12-28" ? w1 : w2, logs, d);

describe("progress over published weeks", () => {
  it("reads every week against its own program", () => {
    const p = liftProgress(empty, logs, "squat", 1, "2026-12-30", 0, 4, on);
    expect(p.weeks.map((w) => w.e1rm)).toEqual([0, 0, 140, 150]);
    expect(p.currentE1rm).toBe(150);
  });
  it("tonnage of this week and of the block", () => {
    expect(weekTonnage(empty, logs, 1, "2026-12-30", "week", null, "squat", on).sessions.map((s) => s.tonnage)).toEqual([150]);
    expect(weekTonnage(empty, logs, 1, "2026-12-30", "block", "2026-12-21", "squat", on).sessions.map((s) => s.tonnage)).toEqual([600, 150]);
  });
});
