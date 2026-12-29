import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));
const mem = new Map<string, string>();
const rest = { rest: true, exercises: [] }, set = { targetReps: "5", targetRpe: "8", requiresRpe: true };
const day = (name: string) => ({ rest: false, exercises: [{ name, mainLift: "squat", kind: "compound", scheme: "4×5", sets: [set, set, set, set] }] });
const DATE = "2026-12-28"; // a Monday
const week = [rest, { ...day("Squat"), alt: day("Front squat").exercises }, rest, rest, rest, rest, rest];
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${DATE}T18:00:00`) });
  mem.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
  });
  vi.stubGlobal("window", { setTimeout: () => 0, addEventListener: () => {} });
  mem.set("ssc.dashboard.S", JSON.stringify({ athlete: { firstName: "X" }, publishedWeeks: { [DATE]: { week } } }));
});
afterEach(() => vi.useRealTimers());
const OK = { weightKg: 100, rpe: 8 };
const card = (A: typeof import("./athleteData")) => A.getDashboardModel("S").todayCard;

describe("today's session is only done when it is", () => {
  it("says what is still open, also at three quarters", async () => {
    const A = await import("./athleteData");
    expect(card(A)).toMatchObject({ done: false, part: "", sub: "Tap to open today's session" });
    for (const k of ["0_0", "0_1", "0_2"]) A.logSet("S", DATE, k, OK);
    expect(card(A)).toMatchObject({ done: false, part: "3 of 4 sets", sub: "3 of 4 sets logged, 1 to go" });
    expect(A.getSessionFor("S", DATE).finished).toBe(false);
    A.logSet("S", DATE, "0_3", { weightKg: 100 });
    expect(card(A)).toMatchObject({ done: false, sub: "All sets logged, 1 RPE to rate" });
    A.logSet("S", DATE, "0_3", { rpe: 9 });
    expect(card(A)).toMatchObject({ done: true, part: "", title: "Session done for the day" });
  });
  it("is done with a set marked as not done", async () => {
    const A = await import("./athleteData");
    for (const k of ["0_0", "0_1", "0_2"]) A.logSet("S", DATE, k, OK);
    A.logSet("S", DATE, "0_3", { repsDone: 0, weightKg: null, rpe: null, failed: false });
    expect(card(A).done).toBe(true);
  });
  it("does not call a session that closed by itself done, but the streak keeps counting it", async () => {
    const A = await import("./athleteData");
    A.logSet("S", DATE, "0_0", OK); A.logSet("S", DATE, "0_1", { weightKg: 100 });
    vi.setSystemTime(new Date(`${DATE}T21:00:00`));
    A.autoLockStaleSessions("S");
    const s = A.getSessionFor("S", DATE);
    expect([s.confirmed, s.finished]).toEqual([true, false]);
    expect(card(A)).toMatchObject({ done: false, sub: "2 of 4 sets logged, 2 to go" });
    expect(A.getWeekFor("S", DATE, DATE).find((d) => d.date === DATE)!.status).toBe("started");
    expect(A.streakInfo("S").streak).toBe(1);
  });
});

describe("the console's dashboards, kept unpacked", () => {
  it("are the same object until something changes, and show a change at once", async () => {
    const A = await import("./athleteData");
    A.enableCoachSync(); // a coach's device: every athlete in memory
    const before = A.viewDashboard("S"), model = A.getDashboardModel("S");
    expect(A.viewDashboard("S")).toBe(before);
    expect(A.getDashboardModel("S")).toBe(model);
    A.logSet("S", DATE, "0_0", OK);
    expect(A.viewDashboard("S")).not.toBe(before);
    expect(A.viewDashboard("S").programLogs[DATE].sets!["0_0"].weightKg).toBe(100);
    expect(A.getDashboardModel("S").todayCard.part).toBe("1 of 4 sets");
    const meets = A.getDashboardModel("S").competitions.length;
    mem.set("ssc.shared.competitions", "[]"); // the shared calendar changed
    expect([meets > 0, A.getDashboardModel("S").competitions.length]).toEqual([true, 0]);
    vi.setSystemTime(new Date("2026-12-29T09:00:00")); // the next morning
    expect(A.getDashboardModel("S").todayCard.rest).toBe(true);
  });
  it("can't be changed by accident, while a copy to edit still can", async () => {
    const A = await import("./athleteData");
    A.enableCoachSync();
    mem.set("ssc.dashboard.S", "{}");
    expect(() => { (A.viewDashboard("S") as { weekLockOff?: boolean }).weekLockOff = true; }).toThrow();
    const own = A.getDashboard("S"); own.weekLockOff = true;
    expect(A.viewDashboard("S").weekLockOff).not.toBe(true);
  });
});
