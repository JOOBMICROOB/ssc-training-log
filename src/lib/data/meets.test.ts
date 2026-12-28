import { describe, expect, it } from "vitest";
import { meetIsOver } from "./meets";

describe("a meet that is over", () => {
  it("stays on the day itself and the day after, then goes", () => {
    expect(meetIsOver("2026-12-26", "2026-12-26")).toBe(false);
    expect(meetIsOver("2026-12-26", "2026-12-27")).toBe(false);
    expect(meetIsOver("2026-12-26", "2026-12-28")).toBe(true);
    expect(meetIsOver("2027-02-14", "2026-12-28")).toBe(false);
  });
  it("counts across new year and the clock change", () => {
    expect(meetIsOver("2026-12-31", "2027-01-01")).toBe(false);
    expect(meetIsOver("2026-12-31", "2027-01-02")).toBe(true);
    expect(meetIsOver("2027-03-27", "2027-03-28")).toBe(false);
    expect(meetIsOver("2027-03-27", "2027-03-29")).toBe(true);
  });
});
