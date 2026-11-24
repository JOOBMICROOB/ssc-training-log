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
const ex = (name: string) => ({ name, mainLift: null, kind: "accessory", scheme: "1×10", sets: [{ targetReps: "10" }, { targetReps: "10" }] });
const train = (name: string) => ({ rest: false, exercises: [ex(name)] });
// Week of Mon 23 Nov: training Mon + Wed, rest otherwise.
const week = [rest, train("Squat day"), rest, train("Bench day"), rest, rest, rest];
const pain = { exercises: [ex("Leg press"), ex("Cable row")], note: "No axial loading today." };

function seed(withPain = true) {
  mem.set("ssc.dashboard.P", JSON.stringify({
    athlete: { firstName: "Lieze" },
    publishedWeeks: { "2026-11-23": { week, ...(withPain ? { pain } : {}) } },
  }));
}

describe("weekly pain alternative", () => {
  it("is offered on every training day of the week, never on a rest day", async () => {
    const A = await import("./athleteData");
    seed();
    expect(A.getSessionFor("P", "2026-11-23").hasPain).toBe(true);
    expect(A.getSessionFor("P", "2026-11-25").hasPain).toBe(true);
    expect(A.getSessionFor("P", "2026-11-24").hasPain).toBe(false); // rest day
  });

  it("is not offered when the coach made none that week", async () => {
    const A = await import("./athleteData");
    seed(false);
    expect(A.getSessionFor("P", "2026-11-23").hasPain).toBe(false);
  });

  it("swapping in replaces the day's exercises, note and log keys", async () => {
    const A = await import("./athleteData");
    seed();
    A.logSet("P", "2026-11-23", "0_0", { weightKg: 100 }); // a planned set first
    expect(A.setSessionChoice("P", "2026-11-23", "P")).toEqual({ ok: true });
    const s = A.getSessionFor("P", "2026-11-23");
    expect(s.option).toBe("P");
    expect(s.exercises.map((e) => e.name)).toEqual(["Leg press", "Cable row"]);
    expect(s.note).toBe("No axial loading today.");
    expect(s.exercises[0].sets[0].key).toBe("P0_0");
    expect(s.loggedCount).toBe(0); // the planned set doesn't count for the pain session
    A.logSet("P", "2026-11-23", "P0_0", { weightKg: 140 });
    expect(A.getSessionFor("P", "2026-11-23").exercises[0].sets[0].weightKg).toBe(140);
    // Back to planned: the planned set is still there.
    A.setSessionChoice("P", "2026-11-23", "A");
    expect(A.getSessionFor("P", "2026-11-23").exercises[0].sets[0].weightKg).toBe(100);
  });

  it("can be used on ONE day per week", async () => {
    const A = await import("./athleteData");
    seed();
    expect(A.setSessionChoice("P", "2026-11-23", "P").ok).toBe(true);
    expect(A.setSessionChoice("P", "2026-11-25", "P")).toEqual({ ok: false, usedOn: "2026-11-23" });
    expect(A.painUsedOn("P", "2026-11-25")).toBe("2026-11-23");
    expect(A.painUsedOn("P", "2026-11-23")).toBeNull(); // its own day isn't "another day"
    A.setSessionChoice("P", "2026-11-23", "A"); // freed up → can go on Wednesday now
    expect(A.setSessionChoice("P", "2026-11-25", "P").ok).toBe(true);
  });

  it("a completed pain session counts for the streak", async () => {
    const A = await import("./athleteData");
    seed();
    A.setSessionChoice("P", "2026-11-23", "P");
    for (const k of ["P0_0", "P0_1", "P1_0", "P1_1"]) A.logSet("P", "2026-11-23", k, { weightKg: 50 });
    expect(A.streakInfo("P", new Date("2026-11-24T12:00:00")).streak).toBe(1);
  });
});
