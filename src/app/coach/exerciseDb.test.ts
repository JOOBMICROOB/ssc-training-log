import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; } });
vi.stubGlobal("window", { setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} });
const { addExercise, getExerciseRpe, loadExercises } = await import("./coachProgram");

describe("the exercise database", () => {
  beforeEach(() => {
    mem.clear();
    mem.set("ssc.shared.exercises", JSON.stringify([
      { id: "a", name: "COMP BENCH PRESS", group: "bench", video: "https://clip" },
      { id: "b", name: "Comp bench", group: "bench", rpe: "last" },
      { id: "c", name: "PAUSED BENCH", group: "bench" },
      { id: "d", name: "COMP BENCHPRESS", group: "bench" },
    ]));
  });
  it("shows an exercise once and keeps the clip and RPE rule of its doubles", () => {
    expect(loadExercises()).toEqual([
      { id: "d", name: "COMP BENCHPRESS", group: "bench", video: "https://clip", rpe: "last" },
      { id: "c", name: "PAUSED BENCHPRESS", group: "bench" },
    ]);
    expect(getExerciseRpe("comp bench")).toBe("last");
  });
  it("doesn't rewrite what is stored just by looking", () => {
    const before = mem.get("ssc.shared.exercises");
    loadExercises();
    expect(mem.get("ssc.shared.exercises")).toBe(before);
  });
  it("adds only what isn't there yet", () => {
    addExercise({ id: "x", name: "competition bench press", group: "bench" });
    expect(loadExercises()).toHaveLength(2);
    addExercise({ id: "y", name: "spoto bench", group: "bench" });
    expect(loadExercises()[0].name).toBe("SPOTO BENCHPRESS");
  });
});
