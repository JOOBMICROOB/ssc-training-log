import { describe, expect, it } from "vitest";
import { addSeason, officialNames, CALENDAR_2027, meetCountdown, meetDays, meetIsOver, meetWhen } from "./meets";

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

describe("meets that run several days, or aren't dated yet", () => {
  const vk = CALENDAR_2027.find((m) => m.id === "vk-27")!;
  const st = CALENDAR_2027.find((m) => m.id === "strength-tournament-27")!;
  it("stay up until the day after the last day", () => {
    expect(meetIsOver(vk, "2027-08-16")).toBe(false);
    expect(meetIsOver(vk, "2027-08-17")).toBe(true);
    expect(meetIsOver(st, "2027-11-20")).toBe(false);
  });
  it("read as a clear date", () => {
    expect(meetWhen(vk)).toBe("14–15 August 2027");
    expect(meetWhen({ date: "2027-04-30", end: "2027-05-09" })).toBe("30 April – 9 May 2027");
    expect(meetWhen({ date: "2027-05-22" })).toBe("22 May 2027");
    expect(meetWhen(st)).toBe("November 2027, date TBD");
  });
  it("mark every day, but none while only the month is known", () => {
    expect(meetDays(vk)).toEqual(["2027-08-14", "2027-08-15"]);
    expect(meetDays({ date: "2027-03-27", end: "2027-03-29" })).toHaveLength(3); // over the clock change
    expect(meetDays(st)).toEqual([]);
    expect(meetCountdown(st, "2027-10-01")).toBe("");
  });
  it("count down, and say when it is on", () => {
    expect(meetCountdown(vk, "2027-07-31")).toBe("2 weeks out");
    expect(meetCountdown(vk, "2027-08-15")).toBe("on now");
    expect(meetCountdown(vk, "2027-08-16")).toBe("just finished");
  });
});

describe("putting the 2027 season on the shared calendar", () => {
  const had = [{ id: "own", name: "Own meet", date: "2027-01-10", location: "X", level: "national" as const, going: 0 }, { id: "x", name: "bk open", date: "2027-10-23", location: "Y", level: "national" as const, going: 0 }];
  it("keeps every meet that was there and adds nothing twice", () => {
    const once = addSeason(had, CALENDAR_2027);
    expect(once.slice(0, 2)).toEqual(had);
    expect(once).toHaveLength(2 + CALENDAR_2027.length - 1); // BK Open was already in
    expect(addSeason(once, CALENDAR_2027)).toEqual(once);
  });
  it("has unique ids and sound dates", () => {
    expect(new Set(CALENDAR_2027.map((m) => m.id)).size).toBe(CALENDAR_2027.length);
    for (const m of CALENDAR_2027) { expect(m.date).toMatch(/^2027-\d\d-\d\d$/); if (m.end) expect(m.end > m.date).toBe(true); }
  });
});

describe("official names", () => {
  it("replaces the names an earlier version made up, never the coach's own", () => {
    const list = [{ ...CALENDAR_2027.find((m) => m.id === "ek-open-27")!, name: "EK Open Classic" }, { ...CALENDAR_2027.find((m) => m.id === "wk-open-27")!, name: "Worlds!" }];
    expect(officialNames(list).map((m) => m.name)).toEqual(["European Open Classic Powerlifting Championships", "Worlds!"]);
    expect(officialNames(CALENDAR_2027)).toBe(CALENDAR_2027);
  });
});
