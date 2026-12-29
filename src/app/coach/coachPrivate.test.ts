import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The cloud: one row per coach, or no table at all.
const cloud: { rows: Record<string, unknown>; mode: "ok" | "down" | "absent"; writes: number } = { rows: {}, mode: "ok", writes: 0 };
const problem = () => (cloud.mode === "down" ? { message: "fetch failed" } : cloud.mode === "absent" ? { code: "PGRST205" } : null);
vi.mock("../../lib/supabase", () => ({
  coachSupabase: { from: () => ({
    select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: async () => (problem() ? { data: null, error: problem() } : { data: cloud.rows[id] ? { data: JSON.parse(JSON.stringify(cloud.rows[id])) } : null, error: null }) }) }),
    upsert: async (r: { user_id: string; data: unknown }) => { if (problem()) return { error: problem() }; cloud.writes++; cloud.rows[r.user_id] = JSON.parse(JSON.stringify(r.data)); return { error: null }; },
  }) },
}));

let disk: Record<string, string>;
const device = async (d: Record<string, string> = {}) => {
  disk = d;
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => { disk[k] = v; }, removeItem: (k: string) => { delete disk[k]; } });
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  vi.resetModules();
  return import("./coachPrivate");
};
beforeEach(() => { vi.useFakeTimers(); cloud.rows = {}; cloud.mode = "ok"; cloud.writes = 0; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("merging two devices", () => {
  it("the last change wins, per field", async () => {
    const { mergePrivate } = await device();
    const m = mergePrivate({ A: { note: "new", disabled: false, t: { note: 9, disabled: 1 } } }, { A: { note: "old", disabled: true, t: { note: 3, disabled: 5 } }, B: { hideMaxes: true } });
    expect(m).toEqual({ A: { note: "new", disabled: true, t: { note: 9, disabled: 5 } }, B: { hideMaxes: true } });
  });
  it("a note that was cleared stays cleared", async () => {
    const { mergePrivate } = await device();
    expect(mergePrivate({ A: { note: "x", t: { note: 2 } } }, { A: { note: "", t: { note: 8 } } }).A.note).toBe("");
  });
  it("old notes from two devices both stay, once", async () => {
    const { mergePrivate } = await device();
    const first = mergePrivate({ A: { note: "knee" } }, { A: { note: "travels in May" } }, 50);
    expect(first.A.note).toBe("travels in May / knee");
    expect(mergePrivate({ A: { note: "knee" } }, first, 60)).toEqual(first);
  });
  it("to-dos come together, and a removed one doesn't come back", async () => {
    const { mergePrivate } = await device();
    const x = { id: "x", text: "call", done: false, at: 1 }, y = { id: "y", text: "video", done: false, at: 2, ts: 2 };
    const m = mergePrivate({ A: { todos: [{ ...x, text: "", gone: true, ts: 9 }] } }, { A: { todos: [x, y] } });
    expect(m.A.todos).toEqual([{ ...x, text: "", gone: true, ts: 9 }, y]);
  });
});

describe("a coach's devices", () => {
  it("what the desktop already had appears on the phone", async () => {
    const pc = await device({ "ssc.coach.overlay": JSON.stringify({ LENA: { note: "knee" } }) });
    await pc.startPrivate("me");
    const phone = await device();
    await phone.startPrivate("me");
    expect(phone.readPrivate().LENA.note).toBe("knee");
    expect(cloud.writes).toBe(1); // reading writes nothing
  });
  it("without internet it waits on the device and goes along later", async () => {
    const phone = await device();
    await phone.startPrivate("me");
    cloud.mode = "down";
    phone.writePrivate({ LENA: { note: "later", t: { note: 5 } } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(phone.readPrivate().LENA.note).toBe("later");
    cloud.mode = "ok";
    await phone.syncPrivate();
    expect((cloud.rows.me as Record<string, { note: string }>).LENA.note).toBe("later");
  });
  it("without the table everything works as before, on the device", async () => {
    cloud.mode = "absent";
    const pc = await device({ "ssc.coach.overlay": JSON.stringify({ LENA: { note: "knee" } }) });
    await pc.startPrivate("me");
    pc.writePrivate({ LENA: { note: "knee, left", t: { note: 5 } } });
    await vi.advanceTimersByTimeAsync(1000);
    await pc.stopPrivate();
    expect(JSON.parse(disk["ssc.coach.overlay"]).LENA.note).toBe("knee, left"); // also for an older version
    await pc.startPrivate("me");
    expect(pc.readPrivate().LENA.note).toBe("knee, left");
  });
  it("another coach on the same computer sees none of it, and signing out clears it", async () => {
    const pc = await device({ "ssc.coach.overlay": JSON.stringify({ LENA: { note: "knee" } }) });
    await pc.startPrivate("me");
    await pc.stopPrivate();
    expect(Object.keys(disk).filter((k) => k !== "ssc.coach.overlay.owner")).toEqual([]);
    await pc.startPrivate("other");
    expect(pc.readPrivate()).toEqual({});
    await pc.stopPrivate();
    await pc.startPrivate("me");
    expect(pc.readPrivate().LENA.note).toBe("knee");
  });
  it("signing out without internet keeps what isn't saved yet", async () => {
    const pc = await device();
    await pc.startPrivate("me");
    cloud.mode = "down";
    pc.writePrivate({ LENA: { note: "later", t: { note: 5 } } });
    await pc.stopPrivate();
    cloud.mode = "ok";
    await pc.startPrivate("me");
    expect(pc.readPrivate().LENA.note).toBe("later");
  });
});
