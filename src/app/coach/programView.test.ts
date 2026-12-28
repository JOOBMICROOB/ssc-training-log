import { describe, it, expect } from "vitest";
import { loggedIndex, setLine } from "./programView";

const n = (...names: string[]) => names.map((name) => ({ name }));

describe("logged numbers on an edited plan", () => {
  it("stay on their own exercise when the order changes or one is added", () => {
    expect(loggedIndex(n("SQUAT", "BENCH", "ROW"), n("SQUAT", "BENCH", "ROW"))).toEqual([0, 1, 2]);
    expect(loggedIndex(n("BENCH", "SQUAT"), n("SQUAT", "BENCH"))).toEqual([1, 0]);
    expect(loggedIndex(n("DIPS", "SQUAT"), n("SQUAT"))).toEqual([undefined, 0]);
  });
  it("keep a top set and its working sets apart", () => {
    expect(loggedIndex(n("BENCH", "SQUAT", "SQUAT"), n("SQUAT", "SQUAT", "BENCH"))).toEqual([2, 0, 1]);
  });
  it("follow the slot when an exercise was only renamed", () => {
    expect(loggedIndex(n("COMP SQUAT", "BENCH"), n("SQUAT", "BENCH"))).toEqual([0, 1]);
  });
});

it("reads as one line", () => {
  expect(setLine("5", "RPE 8")).toBe("5 @ RPE 8");
  expect(setLine("8", "to failure")).toBe("8 to failure");
  expect(setLine("", "40-60 s")).toBe("40-60 s");
});
