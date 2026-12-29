import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));
const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0,
  };
  (globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, addEventListener: () => {} };
  mem.set("ssc.dashboard.S", JSON.stringify({ athlete: { firstName: "X" }, publishedWeeks: { "2026-12-28": { week } } }));
});
const rest = { rest: true, exercises: [] }, set = { targetReps: "5", targetRpe: "8", requiresRpe: true };
const week = [rest, { rest: false, exercises: [{ name: "Squat", mainLift: "squat", kind: "compound", scheme: "2×5", sets: [set, set] }] }, rest, rest, rest, rest, rest];
const DATE = "2026-12-28", NOT = { repsDone: 0, weightKg: null, rpe: null, failed: false }; // a Monday
const load = async () => ({ A: await import("./athleteData"), P: await import("../program/program") });

describe("one set marked as not done", () => {
  it("asks for nothing more, but is not a logged set", async () => {
    const { A, P } = await load();
    A.logSet("S", DATE, "0_0", { weightKg: 100, rpe: 8 });
    A.logSet("S", DATE, "0_1", NOT);
    const s = A.getSessionFor("S", DATE);
    expect(P.openWork(s)).toEqual({ sets: 1, setsLeft: 0, rpeLeft: 0 });
    expect(P.openRpes(s)).toEqual([]);
    expect(s.loggedCount).toBe(1);
  });
  it("alone does not make a training day", async () => {
    const { A } = await load();
    A.logSet("S", DATE, "0_0", NOT);
    A.logSet("S", DATE, "0_1", NOT);
    const s = A.getSessionFor("S", DATE);
    expect([s.loggedCount, s.finished, s.startedAt ?? null]).toEqual([0, false, null]);
    expect(A.getDashboard("S").loggedDays?.[DATE]).toBeTruthy(); // the plan of that day is kept all the same
  });
  it("gets its reps back once a load or an RPE is filled in after all", async () => {
    const { A } = await load();
    A.logSet("S", DATE, "0_0", NOT);
    A.logSet("S", DATE, "0_0", { weightKg: 100, failed: false });
    const st = A.getSessionFor("S", DATE).exercises[0].sets[0];
    expect([st.weightKg, st.repsDone]).toEqual([100, null]);
  });
  it("Undo puts back what stood there, a load the coach filled in still unconfirmed", async () => {
    const { A } = await load();
    A.logSet("S", DATE, "0_0", { ...NOT });
    A.logSet("S", DATE, "0_0", { weightKg: 90, rpe: null, repsDone: null, failed: false, prefill: true });
    const s = A.getSessionFor("S", DATE);
    expect([s.exercises[0].sets[0].weightKg, s.exercises[0].sets[0].prefill, s.loggedCount]).toEqual([90, true, 0]);
  });
  it("keeps an old log of 0 reps with a load as it was", async () => {
    const { P } = await load();
    expect(P.setLogged({ repsDone: 0, weightKg: 100 })).toBe(true);
  });
});
