import { describe, it, expect } from "vitest";
import { soft, softDate } from "./softText";

describe("soft", () => {
  it("calms all-caps labels, keeps abbreviations", () => {
    expect(soft("SQUAT + BENCH")).toBe("Squat + bench");
    expect(soft("SSB SQUAT")).toBe("SSB squat");
    expect(soft("DB ROW")).toBe("DB row");
    expect(soft("3 WEEKS OUT · BK OPEN")).toBe("3 weeks out · BK open");
    expect(soft("69 KG")).toBe("69 KG"); // too short to be a shouted label
  });
  it("leaves text the coach typed normally untouched", () => {
    expect(soft("Paused Bench")).toBe("Paused Bench");
    expect(soft("RDL")).toBe("RDL");
    expect(soft(undefined)).toBe("");
  });
  it("softens dates", () => {
    expect(softDate("Due SUN 3 JAN")).toBe("Due Sun 3 Jan");
    expect(softDate("21 DEC 2026")).toBe("21 Dec 2026");
  });
});
