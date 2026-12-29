import { beforeEach, describe, expect, it, vi } from "vitest";
import { openRpes, openWork, plannedRpe } from "../program/program";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));
const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0 };
  (globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, addEventListener: () => {} };
});
const rest = { rest: true, exercises: [] }, DATE = "2026-12-28";
const set = (targetRpe: string) => ({ targetReps: "5", targetRpe, requiresRpe: true });
const ex = (name: string, sets: unknown[]) => ({ name, mainLift: null, kind: "accessory", scheme: "", sets });
const seed = (...exercises: unknown[]) => mem.set("ssc.dashboard.S", JSON.stringify({ athlete: { firstName: "X" }, publishedWeeks: { [DATE]: { week: [rest, { rest: false, exercises }, rest, rest, rest, rest, rest] } } }));

describe("open RPEs as prescribed", async () => {
  const A = await import("./athleteData");
  const sets = () => A.getDashboard("S").programLogs![DATE].sets!;

  it("reads the coach's RPE, a range as its middle", () => {
    expect(["8", "8,5", "@7", "RPE 9", "7-8", "7–9", "6.5-7"].map(plannedRpe)).toEqual([8, 8.5, 7, 9, 7.5, 8, 7]);
    expect([undefined, "", "easy", "80"].map(plannedRpe)).toEqual([null, null, null, null]);
  });
  it("fills in only what is open and finishes the session", () => {
    seed(ex("Squat", [set("8"), set("8"), set("9")]));
    A.logSet("S", DATE, "0_0", { weightKg: 100, rpe: 9.5 }); A.logSet("S", DATE, "0_1", { weightKg: 102.5, note: "fast" }); A.logSet("S", DATE, "0_2", { failed: true, rpe: null });
    expect(openRpes(A.getSessionFor("S", DATE)).map((o) => o.key)).toEqual(["0_1"]);
    expect(A.rateAsPlanned("S", DATE)).toBe(true);
    expect(sets()["0_0"]).toMatchObject({ weightKg: 100, rpe: 9.5 }); // rated by the athlete: untouched
    expect(sets()["0_1"]).toMatchObject({ weightKg: 102.5, rpe: 8, note: "fast" });
    expect(sets()["0_2"]).toMatchObject({ failed: true, rpe: null });
    const s = A.getSessionFor("S", DATE); expect(s.confirmed).toBe(true); expect(openWork(s).rpeLeft).toBe(0);
    expect(A.getDashboard("S").programLogs![DATE].remindAt).toBeUndefined();
  });
  it("doesn't finish while a set has no RPE from the coach, or a set isn't done", () => {
    seed(ex("Squat", [set("8"), set("")]));
    A.logSet("S", DATE, "0_0", { weightKg: 100 }); A.logSet("S", DATE, "0_1", { weightKg: 100 });
    expect(A.rateAsPlanned("S", DATE)).toBe(false); expect(sets()["0_0"].rpe).toBe(8); expect(sets()["0_1"].rpe ?? null).toBeNull();
    expect(A.getSessionFor("S", DATE).confirmed).toBe(false);
  });
  it("leaves an exercise that wasn't done alone", () => {
    seed(ex("Squat", [set("8")]), ex("Row", [set("7")]));
    A.logSet("S", DATE, "0_0", { weightKg: 100 }); A.setExerciseSkipped("S", DATE, "1", true);
    expect(A.rateAsPlanned("S", DATE)).toBe(true); expect(sets()["1_0"]).toBeUndefined();
  });
});
