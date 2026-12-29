import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkinDue, externalsText, isNew, newWeeks, recoveryOf, reportedDuring, weekWith, type Externals } from "../program/externals";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));
const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, addEventListener: () => {} };
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0,
  };
});
const at = (iso: string) => new Date(iso).getTime();
const rep = (over: Partial<Externals> = {}): Externals => ({ topics: ["sleep"], at: 10, ...over });

describe("what the coach reads", () => {
  it("one line, always in the same order", () => {
    expect(externalsText(rep({ topics: ["stress", "sleep"], lot: true }))).toBe("Sleep, stress: a lot");
    expect(externalsText(rep({ topics: ["food"] }))).toBe("Food or weight: a bit");
    expect(externalsText(rep({ topics: [] }))).toBe("All normal");
    expect(externalsText(rep({ topics: ["travel"], day: "2026-12-29" }))).toBe("Travel: a bit, only Tue 29 Dec");
  });
  it("finds the week a date falls in", () => {
    const m = { "2026-12-21": rep(), "2026-12-28": rep() };
    expect(weekWith(m, "2026-12-27")).toBe("2026-12-21");
    expect(weekWith(m, "2026-12-28")).toBe("2026-12-28");
    expect(weekWith(m, "2027-01-04")).toBeNull();
    expect(weekWith(undefined, "2027-01-04")).toBeNull();
  });
  it("is new until it was seen, and again after a change; normal or old is never new", () => {
    const m = { "2026-12-28": rep({ at: 50 }), "2026-12-21": rep({ topics: [], at: 50 }), "2026-11-02": rep({ at: 50 }), "2027-01-04": rep({ at: 50 }) };
    expect(newWeeks(m, {}, "2026-12-29")).toEqual(["2026-12-28", "2027-01-04"]);
    expect(newWeeks(m, { "2026-12-28": 50 }, "2026-12-29")).toEqual(["2027-01-04"]);
    expect(isNew(m, { "2026-12-28": 40 }, "2026-12-28")).toBe(true);
  });
  it("asks for attention in the last three days of the athlete's own training week", () => {
    const from = (week: string, ...d: string[]) => d.map((x) => checkinDue(week, x).text);
    expect(from("2026-12-28", "2026-12-28", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03")).toEqual(["To do", "To do", "Due Sunday", "Due tomorrow", "Due today"]);
    expect(from("2026-12-24", "2026-12-27", "2026-12-28", "2026-12-30")).toEqual(["To do", "Due Wednesday", "Due today"]); // starts on a Thursday
    expect(checkinDue("2026-12-28", "2026-12-31").soon).toBe(false);
    expect(checkinDue("2026-12-28", "2027-01-01").soon).toBe(true);
    expect(checkinDue("2026-10-19", "2026-10-25").text).toBe("Due today"); // the clock goes back that night
  });
  it("sleep, stress and recovery: only what is filled in, low is marked", () => {
    expect(recoveryOf(null)).toBeNull();
    expect(recoveryOf({ days: 0, sleep: null, sleep_hours: null, stress: null, recovery: null })).toBeNull();
    expect(recoveryOf({ days: 5, sleep: "2.4", sleep_hours: 6.5, stress: 2, recovery: null })).toEqual({ days: 5, items: [{ text: "Sleep 2,4 of 5, 6,5 h", low: true }, { text: "Stress 2 of 5", low: false }] });
  });
});

describe("sending and keeping", () => {
  const setup = async () => {
    const A = await import("./athleteData");
    const week = A.externalWeeks("X").now;
    const next = A.externalWeeks("X").next;
    return { A, week, next };
  };
  it("a report counts as this week's check-in and the old scores stay", async () => {
    const { A, week, next } = await setup();
    expect(A.getDashboardModel("X").weeklySubmitted).toBe(false);
    A.sendExternals("X", next, { topics: ["travel"], lot: true });
    expect(A.getDashboardModel("X").weeklySubmitted).toBe(false); // about next week only
    A.sendExternals("X", week, { topics: [], note: "ignored", lot: true });
    const d = A.getDashboard("X");
    expect(A.getDashboardModel("X").weeklySubmitted).toBe(true);
    expect(d.externals![week]).toEqual({ topics: [], at: expect.any(Number) });
    expect(d.externals![next].topics).toEqual(["travel"]);
    expect(d.checkin).toMatchObject({ weekStart: week, submitted: true }); // the reminder looks here
    expect(d.checkin.scores).toBeTruthy();
  });
  it("follows the first day of the athlete's own training week, not Monday", async () => {
    const { A } = await setup();
    const from = (startsOn: number, day: string) => {
      const id = `W${startsOn}`;
      mem.set(`ssc.dashboard.${id}`, JSON.stringify({ athlete: { firstName: "X" }, weekStartsOn: startsOn }));
      const { now } = A.externalWeeks(id, new Date(`${day}T10:00:00`));
      return [now, checkinDue(now, day).text];
    };
    expect(from(1, "2026-12-30")).toEqual(["2026-12-28", "To do"]); // Monday to Sunday
    expect(from(4, "2026-12-30")).toEqual(["2026-12-24", "Due today"]); // Thursday to Wednesday, the same day
    expect(from(4, "2026-12-31")).toEqual(["2026-12-31", "To do"]);
    expect(from(6, "2026-12-30")).toEqual(["2026-12-26", "Due Friday"]); // Saturday to Friday
  });
  it("told ahead doesn't count for that week until they look again", () => {
    const m = { "2026-12-28": rep({ at: at("2026-12-26T12:00:00") }) };
    expect(reportedDuring(m, "2026-12-28")).toBe(false);
    expect(reportedDuring({ "2026-12-28": rep({ at: at("2026-12-28T07:00:00") }) }, "2026-12-28")).toBe(true);
  });
  it("two devices: the newest report per week wins, no week gets lost, seen stays seen", async () => {
    const { A } = await setup();
    const base = A.getDashboard("X");
    const server = { ...base, externals: { a: rep({ at: 20, note: "new" }), b: rep({ at: 5 }) }, externalsSeen: { a: 30 } };
    const stale = { ...base, externals: { a: rep({ at: 10, note: "old" }), c: rep({ at: 7 }) }, externalsSeen: { a: 10, c: 9 } };
    for (const m of [A.mergeDashboard(server, stale), A.mergeDashboard(stale, server)]) {
      expect(Object.keys(m.externals!).sort()).toEqual(["a", "b", "c"]);
      expect(m.externals!.a.note).toBe("new");
      expect(m.externalsSeen).toEqual({ a: 30, c: 9 });
    }
    const { externals: _e, externalsSeen: _s, ...old } = stale; // a phone still on the version before
    expect(A.mergeDashboard(server, old as typeof base).externals).toEqual(server.externals);
  });
  it("the coach marks it seen; a change by the athlete makes it new", async () => {
    const { A, week } = await setup();
    A.sendExternals("X", week, { topics: ["pain"] });
    A.markExternalsSeen("X", [week]);
    let d = A.getDashboard("X");
    expect(isNew(d.externals, d.externalsSeen, week)).toBe(false);
    expect(isNew({ [week]: rep({ at: Date.now() + 5 }) }, d.externalsSeen, week)).toBe(true);
    d = A.getDashboard("X");
    expect(d.externals![week].topics).toEqual(["pain"]);
  });
});
