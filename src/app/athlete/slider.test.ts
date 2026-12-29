import { describe, expect, it, vi } from "vitest";
vi.mock("./icons", () => ({ icon: () => "" }));
import { nearest, numbered, repsSpan } from "./slider";

describe("the ruler for reps", () => {
  const span = (t: string, now: number | null = null) => { const s = repsSpan(t, now); return [s.values[0], s.values[s.values.length - 1], s.start]; };
  it("is short for a few reps and long for many, so one step is a bigger or smaller move", () => {
    expect(span("1")).toEqual([1, 4, 1]);
    expect(span("5")).toEqual([2, 8, 5]);
    expect(span("8-10")).toEqual([4, 14, 8]);
    expect(span("20")).toEqual([10, 28, 20]);
  });
  it("starts at what was logged and always holds it", () => {
    expect(span("5", 3)).toEqual([2, 8, 3]);
    expect(span("5", 1)).toEqual([1, 8, 1]);
    expect(span("5", 15)).toEqual([2, 15, 15]);
  });
  it("leaves room above when it is as many as possible", () => {
    expect(span("AMRAP")).toEqual([1, 20, 5]);
    expect(span("AMRAP", 24)).toEqual([1, 29, 24]);
    expect(span("5+")).toEqual([2, 15, 5]);
    expect(repsSpan("AMRAP").goal).toBeNull();
  });
  it("marks what the coach asked", () => {
    expect(repsSpan("8-10").goal).toEqual([8, 10]);
    expect(repsSpan("5").goal).toEqual([5, 5]);
  });
  it("starts at the prescription for a set that was marked as not done", () => expect(span("5", 0)).toEqual([2, 8, 5]));
});

describe("the ruler", () => {
  it("numbers only what fits", () => {
    expect(numbered([5, 5.5, 6, 6.5, 7])).toEqual([5, 6, 7]);
    expect(numbered(Array.from({ length: 29 }, (_, i) => i + 1))).toEqual([5, 10, 15, 20, 25]);
  });
  it("finds the nearest value", () => { expect(nearest([5, 5.5, 6], 5.6)).toBe(1); expect(nearest([5, 5.5, 6], 2)).toBe(0); });
});
