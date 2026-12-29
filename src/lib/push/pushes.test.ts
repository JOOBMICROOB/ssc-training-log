import sw from "../../../public/sw.js?raw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as P from "../../../supabase/functions/daily-notifications/pushes";

vi.mock("../supabase", () => ({ supabase: {}, coachSupabase: {} }));
const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, addEventListener: () => {} };
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0 };
});

const set = { targetReps: "5", requiresRpe: false }, KG = { weightKg: 100 };
const ex = (n: number, name = "ROW") => ({ name, mainLift: null, sets: Array.from({ length: n }, () => set) });
const train = { rest: false, exercises: [ex(2, "SQUAT"), ex(4)], alt: [ex(3)] }, rest = { rest: true, exercises: [] };
const week = [rest, train, rest, train, rest, train, rest]; // Mon, Wed, Fri
const monday = (n: number) => P.addDays("2026-11-02", n * 7);
const full = { sets: { "0_0": KG, "0_1": KG, "1_0": KG, "1_1": KG, "1_2": KG, "1_3": KG } };
/** Eight weeks from Mon 2 Nov, everything logged up to `until`, except `not`. */
const athlete = (until: string, not: string[] = [], more: object = {}): P.AState => {
  const programLogs: Record<string, object> = {};
  for (let i = 0; i < 56; i++) { const d = P.addDays("2026-11-02", i); if (d <= until && [1, 3, 5].includes(new Date(d).getUTCDay()) && !not.includes(d)) programLogs[d] = full; }
  return { athlete: { firstName: "Test" }, publishedWeeks: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [monday(i), { week }])), programLogs, ...more } as unknown as P.AState;
};

describe("the streak in the notifications is the one in the app", () => {
  it("gives the same number and the same open days for a few hundred random athletes", async () => {
    const A = await import("../data/athleteData");
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 300; n++) {
      const s = athlete("2026-01-01") as unknown as Record<string, Record<string, unknown>>;
      const how = 0.15 + rnd() * 0.3; // how often something goes wrong
      for (let i = 0; i < 60; i++) {
        const d = P.addDays("2026-11-02", i), r = rnd();
        if (rnd() > how) s.programLogs[d] = full;
        else if (r < 0.15) s.programLogs[d] = { sets: { "0_0": KG } };
        else if (r < 0.3) s.programLogs[d] = { sets: { "0_0": KG }, skipped: { "1": { at: 1, off: rnd() < 0.3 } } };
        else if (r < 0.4) { s.programLogs[d] = { sets: { B0_0: KG, B0_1: KG } }; (s.sessionChoice ??= {})[d] = rnd() < 0.7 ? "B" : "A"; }
        else if (r < 0.45) (s.streakFreezes ??= {})[d] = { on: rnd() < 0.7, at: 1 };
        else if (r < 0.5) s.programLogs[d] = { finished: rnd() < 0.5, sets: { "0_0": { ...KG, prefill: true } } };
        else if (r < 0.52) s.programLogs[d] = { sets: { "0_0": KG, "0_1": KG, "1_0": rnd() < 0.5 ? KG : { repsDone: 0, weightKg: null }, "1_1": { repsDone: 0, weightKg: null } } }; // sets marked as not done
        else if (r < 0.55) (s.loggedDays ??= {})[d] = rnd() < 0.5 ? rest : { rest: false, exercises: [ex(1)] };
      }
      if (rnd() < 0.3) delete s.publishedWeeks[monday(3)];
      if (rnd() < 0.2) (s as Record<string, unknown>).streakStart = "2026-11-20";
      const today = P.addDays("2026-12-01", Math.floor(rnd() * 34));
      mem.set("ssc.dashboard.R", JSON.stringify(s)); mem.set("x", String(n));
      const app = A.streakInfo("R", new Date(`${today}T12:00:00`)), push = P.streakOf(s as unknown as P.AState, today);
      expect([n, push.streak, push.open]).toEqual([n, app.streak, app.open]);
    }
  });
});

describe("the streak push", () => {
  it("only comes on the last evening the session can still be logged", () => {
    const s = athlete("2026-12-04", ["2026-12-02"]); // Wed missed
    expect(P.streakPush(s, "2026-12-02")).toBeNull();
    expect(P.streakPush(s, "2026-12-03")).toBeNull();
    expect(P.streakPush(s, "2026-12-04")!.body).toContain("Wednesday");
    expect(P.streakPush(s, "2026-12-05")).toBeNull();
    s.programLogs!["2026-12-02"] = full;
    expect(P.streakPush(s, "2026-12-04")).toBeNull();
  });
  it("says what is really at stake: a free miss, or the streak", () => {
    const texts = (s: P.AState) => ["a", "b", "c", "d", "e", "f"].map((w) => P.streakPush(s, "2026-12-04", w)!.body);
    for (const t of texts(athlete("2026-12-04", ["2026-12-02"]))) expect(t).not.toMatch(/drops|gone/);
    for (const t of texts(athlete("2026-12-04", ["2026-12-02", "2026-11-23"]))) expect(t).toContain("drops to 4"); // Wed 25, Fri 27, Mon 30, Fri 4
  });
  it("leaves short streaks alone", () => {
    expect(P.streakPush(athlete("2026-11-06", ["2026-11-04"]), "2026-11-06")).toBeNull();
  });
});

describe("the evening push", () => {
  it("only on a training day with nothing logged, one push an evening", () => {
    expect(P.sessionPush(athlete("2026-12-01"), "2026-12-02")).not.toBeNull();
    expect(P.sessionPush(athlete("2026-12-02"), "2026-12-02")).toBeNull();
    expect(P.sessionPush(athlete("2026-12-01"), "2026-12-01")).toBeNull();
    expect(P.sessionPush(athlete("2026-12-01", [], { programLogs: { "2026-12-02": { skipped: { "0": {}, "1": {} } } } }), "2026-12-02")).toBeNull();
    const both = athlete("2026-12-03", ["2026-12-02"]);
    expect(P.streakPush(both, "2026-12-04")).not.toBeNull();
    expect(P.sessionPush(both, "2026-12-04")).toBeNull();
  });
  it("says goodbye the third time and is quiet after that", () => {
    const s = athlete("2026-11-06", ["2026-11-06"]); // stopped after two sessions
    const titles = ["2026-11-06", "2026-11-09", "2026-11-11", "2026-11-13", "2026-11-16"].map((d) => P.sessionPush(s, d)?.title ?? null);
    expect(titles.slice(1)).toEqual(["Round two?", "We'll stop bugging you 🤐", null, null]);
  });
  it("is quiet when the program has run out", () => {
    expect(P.sessionPush(athlete("2026-12-27"), "2027-01-04")).toBeNull();
  });
});

describe("the morning push", () => {
  it("asks for the check-in on the last day of the week, unless it is in", () => {
    expect(P.morningPushes(athlete("2026-12-01"), "2026-12-06")).toHaveLength(1);
    expect(P.morningPushes(athlete("2026-12-01"), "2026-12-05")).toHaveLength(0);
    expect(P.morningPushes(athlete("2026-12-01", [], { checkin: { submitted: true, weekStart: "2026-11-30" } }), "2026-12-06")).toHaveLength(0);
  });
  it("counts down to a meet the athlete does", () => {
    const s = athlete("2026-12-01", [], { optedInComps: ["m"], competitions: [{ id: "m", name: "Test Open", date: "2026-12-23" }, { id: "x", name: "Other", date: "2026-12-23" }] });
    expect(P.morningPushes(s, "2026-12-02")).toEqual([{ title: "3 weeks out", body: "Test Open is getting real. Trust the plan." }]);
    expect(P.morningPushes(s, "2026-12-22")[0].title).toContain("Tomorrow");
    expect(P.morningPushes(s, "2026-12-03")).toEqual([]);
  });
});

describe("the 1 on the app's icon", () => {
  /** The real service worker, with a push coming in. */
  const arrives = (d: object) => {
    const on: Record<string, (e: object) => void> = {}, badge: number[] = [];
    const self = { addEventListener: (k: string, f: (e: object) => void) => { on[k] = f; }, navigator: { setAppBadge: (n: number) => { badge.push(n); return Promise.resolve(); } }, registration: { showNotification: () => Promise.resolve() } };
    new Function("self", sw)(self);
    on.push({ data: { json: () => d }, waitUntil: () => {} });
    return badge;
  };
  const who = ["a", "b", "c", "d", "e", "f"], sent = (slot: string, p: P.Push | null) => arrives({ ...p, tag: `ssc-${slot}` });
  it("comes with the check-in, the streak and a word from the coach", () => {
    for (const w of who) {
      expect(sent("morning", P.morningPushes(athlete("2026-12-06"), "2026-12-06", w)[0])).toEqual([1]);
      expect(sent("streak", P.streakPush(athlete("2026-12-04", ["2026-12-02"]), "2026-12-04", w))).toEqual([1]);
    }
    expect(sent("program", { title: "Fresh program", body: "Go see" })).toEqual([1]);
  });
  it("stays away for an ordinary reminder or a meet weeks ahead", () => {
    const meet = athlete("2026-12-01", [], { optedInComps: ["m"], competitions: [{ id: "m", name: "Test Open", date: "2026-12-23" }] });
    for (const w of who) {
      expect(sent("evening", P.sessionPush(athlete("2026-12-01"), "2026-12-02", w))).toEqual([]);
      expect(sent("session-reminder", P.unfinishedPush("2026-12-02", w))).toEqual([]);
      expect(sent("morning", P.morningPushes(meet, "2026-12-02", w)[0])).toEqual([]);
    }
  });
  it("is the same in the app: the last day of the check-in and the last evening for the streak", async () => {
    const A = await import("../data/athleteData");
    const wait = (s: P.AState, day: string) => { mem.set("ssc.dashboard.B", JSON.stringify(s)); return A.cantWait("B", new Date(`${day}T12:00:00`)); };
    expect(wait(athlete("2026-12-06"), "2026-12-05")).toBeNull();
    expect(wait(athlete("2026-12-06"), "2026-12-06")).toBe("checkin");
    expect(wait(athlete("2026-12-06", [], { checkin: { submitted: true, weekStart: "2026-11-30" } }), "2026-12-06")).toBeNull();
    expect(wait(athlete("2026-12-04", ["2026-12-02"]), "2026-12-03")).toBeNull();
    expect(wait(athlete("2026-12-04", ["2026-12-02"]), "2026-12-04")).toBe("streak");
    mem.delete("ssc.dashboard.C");
    expect(A.cantWait("C", new Date("2026-12-06T12:00:00"))).toBeNull(); // nothing loaded yet
  });
});
