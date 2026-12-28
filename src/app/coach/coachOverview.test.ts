import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const rest = { rest: true, exercises: [] };
const squatDay = { rest: false, exercises: [{ name: "COMP SQUAT", mainLift: "squat", kind: "compound", scheme: "", clip: false, competition: true, sets: [{ targetReps: "5", targetRpe: "8", requiresRpe: true }] }] };
const week = [rest, squatDay, rest, rest, rest, rest, rest]; // Monday trains

let data: typeof import("./coachData");
let planning: typeof import("./coachPlanning");
let backup: typeof import("./downloadBackup");
beforeAll(async () => {
  vi.stubGlobal("window", { setTimeout, addEventListener() {}, clearTimeout });
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; },
  });
  store.set("ssc.dashboard.T1", JSON.stringify({
    weekStartsOn: 1, blockStart: "2026-12-21",
    publishedWeeks: { "2026-12-21": { week, blockName: "BLOCK 1", weekName: "WEEK 1" }, "2026-12-28": { week, blockName: "BLOCK 1", weekName: "WEEK 2" } },
    programLogs: {
      "2026-12-21": { sets: { "0_0": { weightKg: 100, rpe: 8 } } },
      "2026-12-28": { sets: { "0_0": { weightKg: 105, prefill: true } } }, // planned load only, not trained
    },
  }));
  data = await import("./coachData");
  planning = await import("./coachPlanning");
  backup = await import("./downloadBackup");
});
beforeEach(() => vi.useRealTimers());

describe("coach overview", () => {
  it("shows the last day really logged, not a pre-filled one", () => {
    const r = data.lastLoggedOf("T1", "2026-12-28");
    expect(r.what).toMatch(/squat/i);
    expect(r.when).toMatch(/21 Dec/);
  });
  it("says so when nothing was logged", () => {
    expect(data.lastLoggedOf("NOBODY", "2026-12-28").what).toBe("Nothing yet");
  });
  it("counts weeks in the athlete's app as written when there is no builder copy", () => {
    expect([...planning.plannedWeeks("T1").keys()]).toEqual(["2026-12-21", "2026-12-28"]);
    expect(planning.programStatus("T1", "2026-12-28").state).toBe("due");
  });
  it("puts every athlete's logs in the backup", () => {
    const b = backup.backupData([{ athleteId: "T1", name: "Test" }]);
    expect(b.athletes[0].dashboard.programLogs["2026-12-21"].sets!["0_0"].weightKg).toBe(100);
    expect(Object.keys(b.athletes[0].dashboard.publishedWeeks ?? {})).toHaveLength(2);
  });
});
