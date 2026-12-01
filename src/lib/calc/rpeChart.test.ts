import { describe, it, expect } from "vitest";
import { rpePercent, rpeLoadRange, midOf } from "./rpeChart";

describe("rpePercent", () => {
  it("reads the coach's chart", () => {
    expect(rpePercent(1, 10)).toBe(100);
    expect(rpePercent(5, 8)).toBe(81.1);
    expect(rpePercent(12, 6.5)).toBe(58.6);
    expect(rpePercent(3, 9.5)).toBe(90.7);
  });
  it("RPE 6 follows the chart's own rule (6 @ r = 7 @ r+1)", () => {
    for (let r = 1; r <= 11; r++) expect(rpePercent(r, 6)).toBe(rpePercent(r + 1, 7));
    expect(rpePercent(12, 6)).toBeLessThan(rpePercent(12, 6.5)!);
  });
  it("lower RPE is never heavier", () => {
    const rpes = [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6];
    for (let r = 1; r <= 12; r++) for (let i = 1; i < rpes.length; i++) expect(rpePercent(r, rpes[i])!).toBeLessThan(rpePercent(r, rpes[i - 1])!);
  });
  it("interpolates between rows and refuses what's off the chart", () => {
    expect(rpePercent(5, 7.75)).toBeCloseTo((79.9 + 81.1) / 2, 5);
    expect(rpePercent(13, 8)).toBeNull();
    expect(rpePercent(5, 5.5)).toBeNull();
  });
});

describe("midOf", () => {
  it("takes the middle of a range, Belgian commas included", () => {
    expect(midOf("8")).toBe(8);
    expect(midOf("7-8")).toBe(7.5);
    expect(midOf("7,5–8,5")).toBe(8);
    expect(midOf("RPE")).toBeNaN();
  });
});

describe("rpeLoadRange", () => {
  it("1RM × chart %, then ±4%, each end rounded to 2.5", () => {
    // 140 × 81.1% = 113.54 → ×0.96 = 109.0 → 110 ; ×1.04 = 118.1 → 117.5
    expect(rpeLoadRange(140, "5", "8")).toMatchObject({ reps: 5, rpe: 8, pct: 81.1, low: 110, high: 117.5, text: "110-117,5" });
  });
  it("rep and RPE ranges use their middle", () => {
    expect(rpeLoadRange(200, "8-10", "7-8")).toMatchObject({ reps: 9, rpe: 7.5 });
  });
  it("no 1RM or off the chart → nothing", () => {
    expect(rpeLoadRange(0, "5", "8")).toBeNull();
    expect(rpeLoadRange(140, "15", "8")).toBeNull();
  });
});
