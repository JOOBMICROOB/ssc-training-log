import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));
const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear(); vi.useRealTimers();
  (globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, addEventListener: () => {} };
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0 };
});
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

describe("weigh-ins, shared by Training and Nutrition", async () => {
  const { getDashboard, logBodyweight, mergeDashboard, removeWeighIn, saveWeighIn } = await import("./athleteData");
  const kg = (d: { bwEntries: { date: string; kg: number }[] }, date: string) => d.bwEntries.find((e) => e.date === date)?.kg;

  it("adds and corrects a day, keeps the list in order and refuses nonsense", () => {
    expect(saveWeighIn("T1", day(1), 70.2)).toBe(true); expect(saveWeighIn("T1", day(5), 71)).toBe(true); expect(saveWeighIn("T1", day(5), 70.8)).toBe(true);
    expect(getDashboard("T1").bwEntries.map((e) => e.kg)).toEqual([70.8, 70.2]); expect(getDashboard("T1").bodyweight.value).toContain("70");
    expect(saveWeighIn("T1", day(-1), 70)).toBe(false); expect(saveWeighIn("T1", day(1), 7)).toBe(false); expect(saveWeighIn("T1", "yesterday", 70)).toBe(false);
  });
  it("the same day logged in Training is the same weigh-in", () => {
    logBodyweight("T2", "69,8"); saveWeighIn("T2", day(0), 69.6); expect(getDashboard("T2").bwEntries).toHaveLength(1); expect(logBodyweight("T2", "70").status).toBe("exists");
  });
  it("a removed weigh-in doesn't come back from another device", () => {
    saveWeighIn("T3", day(2), 80); const old = structuredClone(getDashboard("T3")); removeWeighIn("T3", day(2));
    expect(kg(mergeDashboard(old, getDashboard("T3")), day(2))).toBeUndefined(); expect(kg(mergeDashboard(getDashboard("T3"), old), day(2))).toBeUndefined();
  });
  it("a removed day typed in again stays, also with its own earlier time", async () => {
    saveWeighIn("T4", day(3), 80); removeWeighIn("T4", day(3)); const server = structuredClone(getDashboard("T4"));
    await new Promise((r) => setTimeout(r, 5)); saveWeighIn("T4", day(3), 81, Date.now() - 3 * 864e5);
    expect(kg(mergeDashboard(server, getDashboard("T4")), day(3))).toBe(81);
    removeWeighIn("T4", day(0)); await new Promise((r) => setTimeout(r, 5)); logBodyweight("T4", "82"); expect(kg(mergeDashboard(server, getDashboard("T4")), day(0))).toBe(82);
  });
  it("the correction typed last wins on every device; entries of before keep working", () => {
    const base = getDashboard("T5"), a = { ...base, bwEntries: [{ date: day(1), kg: 70, at: 1000, saved: 5000 }] }, b = { ...base, bwEntries: [{ date: day(1), kg: 71, at: 2000 }] };
    expect(kg(mergeDashboard(a, b), day(1))).toBe(70); expect(kg(mergeDashboard(b, a), day(1))).toBe(70);
    const x = { ...base, bwEntries: [{ date: day(1), kg: 60 }, { date: day(2), kg: 61 }] }, y = { ...base, bwEntries: [{ date: day(1), kg: 62 }] };
    expect(kg(mergeDashboard(x, y), day(1))).toBe(62); expect(kg(mergeDashboard(x, y), day(2))).toBe(61);
  });
});
