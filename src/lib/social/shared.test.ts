import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExBest } from "../data/athleteData";
import { nameKey } from "../program/exerciseNames";
import { prOf, prText, shareable } from "./shared";
import { emojiIn, mergeFeed, withReaction, type Post } from "./social";
import { fitSize } from "./video";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));
const st = (o: object) => ({ key: "0_0", targetReps: "5", weightKg: null, prefill: false, failed: false, done: false, repsDone: null, rpe: null, ...o });
const sets = (...l: object[]) => shareable({ sets: l.map((o, i) => st({ key: `0_${i}`, ...o })) } as never);
const best = (maxLoad: number, byReps: Record<number, number>, mainLift: ExBest["mainLift"] = null): ExBest => ({ maxLoad, byReps, byRepsDate: {}, e1rm: 0, mainLift });

describe("what of an exercise can be shared", () => {
  it("only what was really done", () => {
    expect(sets({ weightKg: 100 }, {}, { weightKg: 100, prefill: true }, { weightKg: 120, failed: true }, { repsDone: 0 }, { weightKg: 90, repsDone: 4, rpe: 8.5 }))
      .toEqual([{ key: "0_0", n: 1, kg: 100, reps: 5, secs: null, rpe: null }, { key: "0_5", n: 6, kg: 90, reps: 4, secs: null, rpe: 8.5 }]);
  });
  it("an AMRAP with the coach's load, a set on time with its seconds", () => {
    expect(sets({ amrap: true, targetLoad: "62,5", repsDone: 11 })[0]).toMatchObject({ kg: 62.5, reps: 11 });
    expect(sets({ amrap: true, targetLoad: "light", repsDone: 11 })[0]).toMatchObject({ kg: null, reps: 11 });
    expect(sets({ timed: true, done: true, holdSeconds: "40-60", targetReps: "" })[0]).toMatchObject({ secs: null, reps: null });
    expect(sets({ timed: true, done: true, heldSeconds: 52, weightKg: 10 })[0]).toMatchObject({ secs: 52, kg: 10, reps: null });
  });
});

describe("was it a record", () => {
  const none = () => 0, row = { name: "BARBELL ROW", mainLift: null }, squat = { name: "SQUAT", mainLift: "squat" as const };
  it("heavier than ever, or than ever for this many reps", () => {
    const was = new Map([[nameKey("BARBELL ROW"), best(100, { 1: 100, 5: 80, 8: 75 })]]);
    expect(prOf(row, { kg: 102.5, reps: 3 }, was, none)).toBe("top"); expect(prOf(row, { kg: 82.5, reps: 5 }, was, none)).toBe("reps");
    expect(prOf(row, { kg: 80, reps: 5 }, was, none)).toBeNull(); expect(prOf(row, { kg: 77.5, reps: 4 }, was, none)).toBeNull(); // 80 for five also is a four
    expect(prOf(row, { kg: 60, reps: 12 }, was, none)).toBeNull(); // never did twelve: nothing to compare with
    expect(prOf(row, { kg: null, reps: 12 }, was, none)).toBeNull();
  });
  it("the first time is never one", () => expect(prOf(row, { kg: 100, reps: 5 }, new Map(), none)).toBeNull());
  it("the lift itself also has to beat what the coach filled in, and its variations", () => {
    const was = new Map([[nameKey("SQUAT"), best(150, { 5: 150 }, "squat")], [nameKey("PAUSE SQUAT"), best(170, { 1: 170 }, "squat")], ["leg press", best(300, { 8: 300 }, "squat")]]);
    expect(prOf(squat, { kg: 160, reps: 5 }, was, () => 200)).toBe("reps"); expect(prOf(squat, { kg: 165, reps: 1 }, was, none)).toBeNull();
    expect(prOf(squat, { kg: 172.5, reps: 1 }, was, none)).toBe("top"); expect(prOf(squat, { kg: 172.5, reps: 1 }, was, () => 200)).toBeNull();
    expect(prOf({ name: "PAUSE SQUAT", mainLift: "squat" }, { kg: 175, reps: 1 }, was, () => 200)).toBe("top");
  });
  it("says it short", () => expect([prText("top", 3), prText("reps", 5), prText(null, 5)]).toEqual(["PR", "5RM PR", ""]));
});

describe("the bests from before a set", () => {
  const mem = new Map<string, string>();
  beforeEach(() => { vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) }); vi.stubGlobal("window", { setTimeout: () => 0, addEventListener: () => {} }); });
  afterEach(() => { vi.unstubAllGlobals(); mem.clear(); });
  it("leaves out the set itself and everything after it", async () => {
    const { exerciseBests } = await import("../data/athleteData");
    const ex = (n: number) => ({ rest: false, exercises: [{ name: "SQUAT", mainLift: "squat", sets: Array.from({ length: n }, () => ({ targetReps: "5" })) }] });
    mem.set("ssc.dashboard.A1", JSON.stringify({ loggedDays: { "2027-01-04": ex(1), "2027-01-06": ex(3), "2027-01-08": ex(1) }, programLogs: { "2027-01-04": { sets: { "0_0": { weightKg: 100 } } }, "2027-01-06": { sets: { "0_0": { weightKg: 110 }, "0_1": { weightKg: 120 }, "0_2": { weightKg: 130 } } }, "2027-01-08": { sets: { "0_0": { weightKg: 140 } } } } }));
    const top = (b?: { date: string; key: string }) => exerciseBests("A1", undefined, b).get("squat")?.maxLoad;
    expect(top()).toBe(140); expect(top({ date: "2027-01-06", key: "0_1" })).toBe(110); expect(top({ date: "2027-01-06", key: "0_0" })).toBe(100); expect(top({ date: "2027-01-04", key: "0_0" })).toBeUndefined();
  });
});

it("one answer per person: again takes it back, another one replaces it", () => {
  const a = withReaction([{ e: "💪", name: "Tess", me: false }], "🔥", "You"); expect(a).toEqual({ list: [{ e: "💪", name: "Tess", me: false }, { e: "🔥", name: "You", me: true }], emoji: "🔥" });
  expect(withReaction(a.list, "👏", "You").list.filter((r) => r.me).map((r) => r.e)).toEqual(["👏"]); expect(withReaction(a.list, "🔥", "You")).toEqual({ list: [{ e: "💪", name: "Tess", me: false }], emoji: null });
});
it("a video gets smaller, never larger, always in even numbers", () => {
  expect(fitSize(2160, 3840)).toEqual({ w: 720, h: 1280 }); expect(fitSize(1920, 1080)).toEqual({ w: 1280, h: 720 }); expect(fitSize(640, 481)).toEqual({ w: 640, h: 480 }); expect(fitSize(3000, 3000)).toEqual({ w: 960, h: 960 });
});
it("any emoji is an answer, words and numbers never", () => {
  for (const e of ["🔥", "❤️", "👏🏽", "🏋️‍♀️", "🇧🇪", "⭐", "☝️", "🏴󠁧󠁢󠁷󠁬󠁳󠁿"]) expect(emojiIn(e), e).toBe(e);
  expect(emojiIn("top 💯")).toBe("💯"); expect(emojiIn("🔥💪")).toBe("💪"); for (const t of ["", "nice", "10", ":)", "é", "あ", "<b>"]) expect(emojiIn(t), t).toBeNull();
});
it("the newest page on top of what was there, without a gap", () => {
  const p = (...ids: number[]) => ids.map((id) => ({ id: String(id) }) as Post), ids = (l: Post[]) => l.map((x) => +x.id);
  expect(ids(mergeFeed(p(5, 4, 3, 2, 1), p(7, 6, 5, 3)))).toEqual([7, 6, 5, 3, 2, 1]); // 4 was taken down
  expect(ids(mergeFeed(p(3, 2, 1), p(9, 8, 7)))).toEqual([9, 8, 7]); expect(ids(mergeFeed([], p(2, 1)))).toEqual([2, 1]); expect(ids(mergeFeed(p(1), [])))
    .toEqual([]);
});

it("an address is used again only while it works", async () => {
  const { stillGood } = await import("./social");
  expect(stillGood({ a: { u: "x", until: 10 }, b: { u: "y", until: 5 }, c: { u: "", until: 99 } }, 7)).toEqual({ a: { u: "x", until: 10 } });
});
