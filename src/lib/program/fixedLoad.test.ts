import { describe, it, expect } from "vitest";
import { parseLoadRange, prescribedKg } from "./program";
import { fmtKg } from "../calc/records";

describe("the load a set gets when the athlete just confirms it", () => {
  it("takes the coach's fixed load exactly, commas and quarter kilos included", () => {
    expect(prescribedKg({ fixedLoad: true, targetLoad: "105" })).toBe(105);
    expect(prescribedKg({ fixedLoad: true, targetLoad: "6,25" })).toBe(6.25);
    expect(fmtKg(6.25)).toBe("6,25");
    expect(fmtKg(82.5)).toBe("82,5");
    expect(fmtKg(81.333)).toBe("81,3");
  });
  it("takes the low end of a range, whichever way round it was typed", () => {
    expect(prescribedKg({ fixedLoad: true, targetLoad: "80-85" })).toBe(80);
    expect(prescribedKg({ fixedLoad: true, targetLoad: "85-80" })).toBe(80);
    expect(parseLoadRange("102,5–107,5 kg")).toEqual({ lo: 102.5, hi: 107.5 });
  });
  it("covers AMRAP loads and %1RM", () => {
    expect(prescribedKg({ amrap: true, targetLoad: "100" })).toBe(100);
    expect(prescribedKg({ percentOfMax: true, targetSuggest: "140" })).toBe(140);
  });
  it("is empty when the athlete picks the load", () => {
    expect(prescribedKg({ targetSuggest: "100" })).toBeNull(); // a suggestion is a hint
    expect(prescribedKg({ fixedLoad: true, targetLoad: "bodyweight" })).toBeNull();
    expect(prescribedKg({ fixedLoad: true, targetLoad: "" })).toBeNull();
  });
});
