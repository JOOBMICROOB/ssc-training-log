import { describe, expect, it } from "vitest";
import type { Session } from "../program/program";
import { bodyMapSvg } from "./bodyMap";
import { buildShareData, fmtDuration, shareOptions } from "./sessionCard";

const set = (weightKg: number | null, targetReps: string, more = {}) => ({ weightKg, targetReps, repsDone: null, failed: false, prefill: false, done: false, ...more });
const ex = (name: string, mainLift: string | null, ...sets: unknown[]) => ({ name, mainLift, sets });
const session = (...exercises: unknown[]) => ({ exercises, startedAt: null, editedAt: null }) as unknown as Session;

describe("share cards", () => {
  it("shows the heaviest real set of each lift, with the reps that were done", () => {
    const d = buildShareData(session(ex("SQUAT", "squat", set(100, "5"), set(112.5, "3", { repsDone: 2 }), set(140, "1", { failed: true }), set(150, "1", { prefill: true })), ex("LEG CURL", null, set(25, "12"))), [{ lift: "Squat", value: "110 kg" }]);
    expect(d.lifts).toEqual([{ name: "Squat", kg: "112,5 kg", reps: "2", pr: true }]);
    expect(d.setsCount).toBe(3); expect(d.volume).toBe("1 025 kg"); expect(d.weekly).toBeUndefined();
  });
  it("a day without squat, bench or deadlift shows its first three exercises", () => {
    const d = buildShareData(session(...["LEG PRESS", "CABLE ROW", "LEG CURL", "CALF RAISE"].map((n) => ex(n, null, set(50, "10")))), []);
    expect(d.lifts.map((l) => l.name)).toEqual(["Leg Press", "Cable Row", "Leg Curl"]);
  });
  it("offers only the slides there is something for", () => {
    expect(shareOptions(buildShareData(session(ex("SOMETHING", null, set(20, "10"))), [])).map((o) => o.n)).toEqual([1]);
    const all = buildShareData(session(ex("SQUAT", "squat", set(100, "1"))), [], [session(ex("BENCH", "bench", set(62.5, "1")), ex("DL", "deadlift", set(130, "1")))]);
    expect(shareOptions(all).map((o) => o.n)).toEqual([1, 2, 3]); expect(all.weekly?.total).toBe("292,5 kg");
  });
  it("counts the sets per muscle group, once per exercise, most first", () => {
    const d = buildShareData(session(ex("PAUSED SQUAT", "squat", set(100, "5"), set(100, "5"), set(100, "5", { prefill: true })), ex("LEG CURL", null, set(25, "12")), ex("LATERAL RAISE", null, set(10, "15"))), []);
    expect(d.muscles).toEqual([{ group: "Legs", sets: 3 }, { group: "Glutes", sets: 2 }, { group: "Shoulders", sets: 1 }]);
  });
  it("lights only what was trained, as a man or a woman", () => {
    const paths = (svg: string) => svg.split("#9ed0ff").length - 1;
    expect(paths(bodyMapSvg([], false, "#9ed0ff"))).toBe(0); expect(paths(bodyMapSvg(["chest"], false, "#9ed0ff"))).toBe(2); expect(paths(bodyMapSvg(["delts"], true, "#9ed0ff"))).toBe(4);
    expect(bodyMapSvg(["chest"], true, "#fff")).not.toBe(bodyMapSvg(["chest"], false, "#fff")); expect(bodyMapSvg(["chest", "lats"], true, "#fff")).not.toContain("NaN");
  });
  it("recognises exercises by name without mixing them up", () => {
    const groups = (name: string) => buildShareData(session(ex(name, null, set(50, "10"))), []).muscles.map((m) => m.group).sort().join(" ");
    expect(["LEG CURL", "HAMMER CURL", "CHEST SUPPORTED ROW", "REVERSE FLY", "MACHINE CHEST PRESS", "CHIN UP", "HIP THRUST", "DEAD BUG", "LATERAL RAISE", "DB BENCH PRESS"].map(groups))
      .toEqual(["Legs", "Arms", "Arms Back", "Back Shoulders", "Arms Chest Shoulders", "Arms Back", "Glutes", "Core", "Shoulders", "Arms Chest Shoulders"]);
  });
  it("writes the time without seconds, and not when it was typed in afterwards", () => {
    expect([12e3, 48 * 6e4, 72 * 6e4, 60 * 6e4].map(fmtDuration)).toEqual(["", "48 min", "1 h 12", "1 h 00"]);
  });
});
