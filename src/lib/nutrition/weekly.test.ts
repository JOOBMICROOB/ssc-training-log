import { describe, expect, it } from "vitest";
import { sendWeek, weeklyOf, weekText } from "./weekly";
import type { Topic } from "../program/externals";

describe("the weekly nutrition check-in", () => {
  const on = (today: string, sent = {}, day: number | null = 1, since?: string) => weeklyOf({ day, since }, sent, today); // 2026-12-28 is a Monday
  it("looks back on the seven days before the chosen weekday", () => {
    expect(on("2026-12-28")).toMatchObject({ due: "2026-12-28", from: "2026-12-21", to: "2026-12-27", next: "2027-01-04", state: "today" });
    expect(on("2026-12-30", {}, 4)).toMatchObject({ due: "2026-12-24", from: "2026-12-17", to: "2026-12-23", state: "overdue" });
  });
  it("is late until it is sent or the next one comes", () => {
    expect(on("2027-01-03")).toMatchObject({ due: "2026-12-28", state: "overdue" }); expect(on("2027-01-04")).toMatchObject({ due: "2027-01-04", state: "today" });
    expect(on("2027-01-03", { "2026-12-28": { at: "x", note: "Good" } })).toMatchObject({ state: "done", note: "Good", next: "2027-01-04" });
  });
  it("another day never makes an earlier week late", () => {
    expect(on("2026-12-30", {}, 1, "2026-12-30")).toMatchObject({ due: "2027-01-04", from: "2026-12-28", next: "2027-01-04", state: "ahead" }); expect(on("2026-12-30", {}, 3, "2026-12-30")!.state).toBe("today");
  });
  it("nothing without a day", () => { expect(on("2026-12-30", {}, null)).toBeNull(); expect(weeklyOf(undefined, {}, "2026-12-30")).toBeNull(); expect(on("2026-12-30", {}, 0)!.day).toBe(0); });
  it("works across the change of the clock", () => { expect(on("2026-10-26", {}, 0)).toMatchObject({ due: "2026-10-25", from: "2026-10-18", to: "2026-10-24" }); });
  it("keeps half a year, with the words when there are any", () => {
    const l = Array.from({ length: 30 }, (_, i) => `2026-${String(1 + Math.floor(i / 4)).padStart(2, "0")}-0${1 + (i % 4)}`).reduce((o, d) => sendWeek(o, d, { topics: [], note: " " }, "t"), {} as ReturnType<typeof sendWeek>);
    expect(Object.keys(l).length).toBe(26); expect(Object.values(l)[0]).toEqual({ at: "t" }); expect(sendWeek({}, "2026-12-28", { topics: ["travel", "stress"], note: " Fine " }, "t")).toEqual({ "2026-12-28": { at: "t", topics: ["stress", "travel"], note: "Fine" } });
    expect([{ topics: ["stress", "travel"] as Topic[], note: "Fine" }, { note: "Fine" }, {}].map(weekText)).toEqual(["Stress, travel: Fine", "Fine", "Went as planned"]);
  });
});
