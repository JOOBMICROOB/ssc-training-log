import { describe, expect, it } from "vitest";
import { blockIsOver, landingWeek, type Program } from "./coachProgram";

const block = (id: string, starts: (string | undefined)[]) =>
  ({ id, name: id, color: "", weeks: starts.map((startDate, i) => ({ id: `${id}w${i + 1}`, name: `WEEK ${i + 1}`, status: "draft", days: [], startDate })) });
const program = (...mesocycles: ReturnType<typeof block>[]) => ({ athleteId: "T", mesocycles, currentWeekId: mesocycles[0].weeks[0].id }) as unknown as Program;
const over = (p: Program, today: string) => p.mesocycles.filter((m) => blockIsOver(p, m, today)).map((m) => m.id);

const p = program(block("A", ["2026-11-02", "2026-11-09"]), block("B", ["2026-12-21", "2026-12-28"]), block("C", ["2027-01-04"]), block("D", [undefined]));

describe("opening a program", () => {
  it("lands on this week, not on the first block", () => {
    const l = landingWeek(p, "2026-12-30");
    expect([l.meso.id, l.week.id]).toEqual(["B", "Bw2"]);
  });
  it("puts only finished blocks away: not the running, coming or undated ones", () => {
    expect(over(p, "2026-12-30")).toEqual(["A"]);
    expect(over(p, "2027-01-05")).toEqual(["A", "B"]);
  });
  it("keeps the last block open when the program ran out", () => {
    const old = program(block("A", ["2026-10-05"]), block("B", ["2026-11-02"]));
    expect(over(old, "2026-12-30")).toEqual(["A"]);
    expect(landingWeek(old, "2026-12-30").week.id).toBe("Bw1");
  });
});
