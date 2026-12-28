import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0,
  };
  (globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, addEventListener: () => {} };
});

const rest = { rest: true, exercises: [] };
const ex = (name: string) => ({ name, mainLift: null, kind: "accessory", scheme: "2×10", sets: [{ targetReps: "10" }, { targetReps: "10" }] });
const week = [rest, { rest: false, exercises: [ex("Leg curl"), ex("Cable row")] }, rest, rest, rest, rest, rest];
const DATE = "2026-12-28"; // a Monday

function seed() {
  mem.set("ssc.dashboard.S", JSON.stringify({ athlete: { firstName: "X" }, publishedWeeks: { "2026-12-28": { week } } }));
}

describe("exercise marked as not done", () => {
  it("marks, carries the reason, and undoes", async () => {
    const A = await import("./athleteData");
    seed();
    A.setExerciseSkipped("S", DATE, "1", true, "pain");
    let s = A.getSessionFor("S", DATE);
    expect(s.exercises[1].skipped).toEqual({ reason: "pain" });
    expect(s.exercises[0].skipped).toBeNull();
    A.setExerciseSkipped("S", DATE, "1", false);
    s = A.getSessionFor("S", DATE);
    expect(s.exercises[1].skipped).toBeNull();
  });

  it("never touches logged sets and doesn't count as logged", async () => {
    const A = await import("./athleteData");
    seed();
    A.logSet("S", DATE, "0_0", { weightKg: 40 });
    A.setExerciseSkipped("S", DATE, "1", true);
    const s = A.getSessionFor("S", DATE);
    expect(s.exercises[0].sets[0].weightKg).toBe(40);
    expect(s.loggedCount).toBe(1); // the skipped exercise adds nothing
  });

  it("a fully logged session with one skipped exercise is complete (no reminder)", async () => {
    const A = await import("./athleteData");
    seed();
    A.logSet("S", DATE, "0_0", { weightKg: 40 });
    A.logSet("S", DATE, "0_1", { weightKg: 40 });
    expect(A.getDashboard("S").programLogs[DATE].remindAt).toBeDefined(); // cable row still open
    A.setExerciseSkipped("S", DATE, "1", true, "time");
    expect(A.getDashboard("S").programLogs[DATE].remindAt).toBeUndefined();
  });

  it("a session with a skipped exercise can be finished", async () => {
    const A = await import("./athleteData");
    const { openWork } = await import("../program/program");
    seed();
    A.logSet("S", DATE, "0_0", { weightKg: 40 });
    A.logSet("S", DATE, "0_1", { weightKg: 40 });
    expect(openWork(A.getSessionFor("S", DATE))).toEqual({ sets: 4, setsLeft: 2, rpeLeft: 0 });
    A.setExerciseSkipped("S", DATE, "1", true);
    expect(openWork(A.getSessionFor("S", DATE))).toEqual({ sets: 2, setsLeft: 0, rpeLeft: 0 });
  });
});
