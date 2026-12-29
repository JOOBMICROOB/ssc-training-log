import { beforeEach, describe, expect, it, vi } from "vitest";
import { walkStreak, type StreakDay } from "./streak";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));

/** Days written from old to new, the last one is today (Wed 30 Dec): D done, s started, . rest, x missed. */
const KIND: Record<string, StreakDay> = { D: "done", s: "started", ".": "rest", x: "missed" };
const run = (days: string) => {
  const at = (d: string) => days.length - 1 - Math.round((Date.UTC(2026, 11, 30) - Date.parse(`${d}T00:00:00Z`)) / 864e5);
  return walkStreak((d) => (days[at(d)] ? KIND[days[at(d)]] : "rest"), "2026-12-30");
};

describe("the day streak", () => {
  it("counts training days; rest days and today don't break it", () => {
    expect(run("D.D.D.D").streak).toBe(4);
    expect(run("D.D.D.x")).toMatchObject({ streak: 3, breakDay: null, open: [] });
  });
  it("a session that was only started neither counts nor breaks", () => {
    expect(run("D.D.s.s.s.D").streak).toBe(3);
  });
  it("a missed session stays open for two days", () => {
    expect(run("D.D.Dx.")).toMatchObject({ streak: 3, open: ["2026-12-29"], forgiven: [] });
    expect(run("D.D.x..")).toMatchObject({ streak: 2, open: ["2026-12-28"], forgiven: [] });
    expect(run("D.D.x...")).toMatchObject({ streak: 2, open: [], forgiven: ["2026-12-27"] });
  });
  it("forgives one missed session per two weeks, a second one ends it", () => {
    expect(run("D.D.x.D.D.D")).toMatchObject({ streak: 5, breakDay: null });
    expect(run("D.D.x.D.x.D.D.")).toMatchObject({ streak: 3, breakDay: "2026-12-21" });
    expect(run(`D.x${"D.".repeat(6)}.x.D.D.`)).toMatchObject({ streak: 9, breakDay: null }); // exactly two weeks apart
  });
  it("someone who stopped training has no streak", () => {
    expect(run("D.D.D.x.x.x.x.").streak).toBe(0);
  });
  it("nothing is forgiven when there is no streak behind it", () => {
    expect(run("......x...D").forgiven).toEqual([]);
  });
});

describe("what counts as done", () => {
  const mem = new Map<string, string>();
  beforeEach(() => {
    mem.clear();
    (globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, addEventListener: () => {} };
    (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0 };
  });
  const set = { targetReps: "5", requiresRpe: false }, rest = { rest: true, exercises: [] };
  const day = { rest: false, exercises: [{ name: "SQUAT", mainLift: "squat", sets: [set, set] }, { name: "ROW", mainLift: null, sets: [set, set, set, set] }] };
  const week = [rest, day, rest, rest, rest, rest, rest], KG = { weightKg: 100 };
  const streakWith = async (log: object) => {
    const A = await import("../data/athleteData");
    mem.set("ssc.dashboard.K", JSON.stringify({ athlete: { firstName: "Test" }, publishedWeeks: { "2026-12-14": { week }, "2026-12-21": { week } }, programLogs: { "2026-12-14": { sets: { "0_0": KG, "0_1": KG, "1_0": KG, "1_1": KG, "1_2": KG, "1_3": KG } }, "2026-12-21": log } }));
    const { streak, forgiven } = A.streakInfo("K", new Date("2026-12-26T12:00:00"));
    return [streak, forgiven.length];
  };
  it("half of the sets is enough, less only keeps the streak", async () => {
    expect(await streakWith({ sets: { "0_0": KG, "0_1": KG, "1_0": KG } })).toEqual([2, 0]);
    expect(await streakWith({ sets: { "0_0": KG } })).toEqual([1, 0]);
  });
  it("an exercise marked as not done is left out", async () => {
    expect(await streakWith({ sets: { "0_0": KG }, skipped: { "1": { at: 1 } } })).toEqual([2, 0]);
    expect(await streakWith({ skipped: { "0": { at: 1 }, "1": { at: 1 } } })).toEqual([1, 0]);
  });
  it("a load the coach filled in is not training", async () => {
    expect(await streakWith({ sets: { "0_0": { ...KG, prefill: true }, "0_1": { ...KG, prefill: true }, "1_0": { ...KG, prefill: true } } })).toEqual([1, 1]);
  });
  it("sets logged under another option still show the athlete was there", async () => {
    expect(await streakWith({ sets: { B0_0: KG } })).toEqual([1, 0]);
  });
});
