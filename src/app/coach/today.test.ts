import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cloud = { done: [] as string[], fail: false, writes: 0, rows: [] as { user_id: string; updated_at: string; data: unknown }[], asked: [] as string[], breaks: "" };
vi.mock("../../lib/supabase", () => {
  const channel = () => ({ on: () => channel(), subscribe: () => channel(), unsubscribe() {} });
  const from = (t: string) => t === "app_state"
    ? { select: (cols: string) => ({ in: async (_: string, ids: string[]) => {
        cloud.asked.push(`${cols.includes("data") ? "rows" : "moments"} ${ids.join(",")}`);
        if (cols.includes("data") && ids.includes(cloud.breaks)) return { data: null, error: { code: "57014" } };
        return { data: cloud.rows.filter((r) => ids.includes(r.user_id)).map((r) => (cols.includes("data") ? r : { user_id: r.user_id, updated_at: r.updated_at })), error: null };
      } }) }
    : { select: () => ({ eq: () => ({ maybeSingle: async () => (cloud.fail ? { data: null, error: { message: "offline" } } : { data: { data: cloud.done }, error: null }) }) }),
        upsert: async (r: { data: string[] }) => { cloud.writes++; cloud.done = r.data; return { error: null }; } };
  const c = { from, channel, auth: {} };
  return { supabase: c, coachSupabase: c };
});

let disk: Record<string, string>;
beforeEach(() => {
  disk = {};
  Object.assign(cloud, { done: [], fail: false, writes: 0, rows: [], asked: [], breaks: "" });
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => { disk[k] = v; }, removeItem: (k: string) => { delete disk[k]; } });
  vi.stubGlobal("window", { setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} });
  vi.resetModules();
});
afterEach(() => { vi.unstubAllGlobals(); });
const load = async () => ({ ...(await import("./today")), ...(await import("../../lib/data/athleteData")) });

// Trains Monday, Wednesday, Friday; weeks start on Monday. 2027-02-01 is a Monday.
const lift = (name: string) => ({ name, exercises: [{ name: "SQUAT", sets: [{ kind: "work", reps: "5", rpe: "7" }] }] });
const rest = { name: "Rest", rest: true, exercises: [] };
const week = (weekName: string, blockName = "BLOCK 2") => ({ weekName, blockName, week: [rest, lift("DAY 1"), rest, lift("DAY 2"), rest, lift("DAY 3"), rest] });
const log = { sets: { "0_0": { weightKg: 100 } }, sessionRpe: null };
const weeks = { "2027-02-01": week("WEEK 3"), "2027-02-08": week("WEEK 4"), "2027-02-15": week("DELOAD") };
type D = import("../../lib/data/athleteData").DashboardData;
const dash = (x: object) => ({ weekStartsOn: 1, publishedWeeks: weeks, programLogs: {}, ...x }) as unknown as D;

describe("heavy week", () => {
  it("reads the number in the week's name, and a deload is never one", async () => {
    const { signalsOf } = await load();
    expect(signalsOf(dash({}), "2027-02-05").week).toMatchObject({ n: 3, total: 3, done: 0, next: { date: "2027-02-05" } });
    const w4 = signalsOf(dash({ programLogs: { "2027-02-08": log } }), "2027-02-09").week!;
    expect(w4).toMatchObject({ n: 4, done: 1, total: 3, next: { date: "2027-02-10", name: "SQUAT SESSION" } });
    expect(signalsOf(dash({}), "2027-02-16").week!.n).toBe(0);
    expect(signalsOf(dash({}), "2027-03-20").week).toBeNull(); // the program is over
  });
  it("counts the weeks of the block when they have no number", async () => {
    const { weekNumber } = await load();
    const w = { "2027-01-04": week("", "A"), "2027-01-11": week("", "B"), "2027-01-18": week("", "B") } as unknown as D["publishedWeeks"];
    expect(weekNumber(w, "2027-01-18")).toBe(2);
  });
});

describe("not trained for a while", () => {
  it("two missed sessions, never one, and never today's", async () => {
    const { signalsOf } = await load();
    expect(signalsOf(dash({ programLogs: { "2027-02-08": log } }), "2027-02-12").quiet).toBeNull(); // missed Wednesday only
    expect(signalsOf(dash({ programLogs: { "2027-02-08": log } }), "2027-02-13").quiet).toEqual({ days: 5, missed: 2 });
    expect(signalsOf(dash({ programLogs: { "2027-02-08": log, "2027-02-13": log } }), "2027-02-13").quiet).toBeNull(); // back today
  });
  it("time off, a frozen day and a program that ended are not missed", async () => {
    const { signalsOf } = await load();
    const off = { id: "x", type: "vacation", title: "Off", date: "2027-02-09", endDate: "2027-02-12" };
    expect(signalsOf(dash({ programLogs: { "2027-02-08": log }, events: [off] }), "2027-02-13").quiet).toBeNull();
    expect(signalsOf(dash({ programLogs: { "2027-02-08": log }, streakFreezes: { "2027-02-10": { on: true, at: 1 } } }), "2027-02-13").quiet).toBeNull();
    expect(signalsOf(dash({ programLogs: { "2027-02-08": log } }), "2027-03-01").quiet).toBeNull();
  });
  it("a load the coach filled in is no training", async () => {
    const { signalsOf } = await load();
    const pre = { sets: { "0_0": { weightKg: 100, prefill: true } } };
    expect(signalsOf(dash({ programLogs: { "2027-02-10": pre, "2027-02-12": pre } }), "2027-02-13").quiet).toEqual({ days: null, missed: 6 });
  });
});

it("pain: only of the last session, from 5", async () => {
  const { signalsOf } = await load();
  expect(signalsOf(dash({ programLogs: { "2027-02-08": { ...log, pain: 6 } } }), "2027-02-09").pain).toEqual({ date: "2027-02-08", value: 6 });
  expect(signalsOf(dash({ programLogs: { "2027-02-08": { ...log, pain: 6 }, "2027-02-10": { ...log, pain: 1 } } }), "2027-02-10").pain).toBeNull();
  expect(signalsOf(dash({ programLogs: { "2027-02-08": { ...log, pain: 6 } } }), "2027-02-16").pain).toBeNull();
});

it("checked off comes back in time, and can be taken back", async () => {
  const { isTicked, quietKey, painKey } = await load();
  const D = 86_400_000, now = 100 * D, q = { days: 8, missed: 3 };
  expect(isTicked({ [quietKey]: now - 2 * D }, quietKey, now, q)).toBe(true);
  expect(isTicked({ [quietKey]: now - 4 * D }, quietKey, now, q)).toBe(false);
  expect(isTicked({ [quietKey]: now - 4 * D }, quietKey, now, { days: null, missed: 9 })).toBe(true);
  expect(isTicked({ [painKey("2027-02-08")]: now - 20 * D }, painKey("2027-02-08"), now)).toBe(true);
  expect(isTicked({ [quietKey]: -now }, quietKey, now, q)).toBe(false);
  const { mergePrivate } = await import("./coachPrivate");
  expect(mergePrivate({ A: { ticked: { k: -now } } }, { A: { ticked: { k: now - 5 } } }, now).A.ticked!.k).toBe(-now);
  expect(mergePrivate({ A: { ticked: { old: now - 40 * D } } }, {}, now)).toEqual({});
});

describe("shop orders", () => {
  const order = (at: string) => ({ at, size: "M", cart: { tee: 1 }, note: "" });
  it("a second order doesn't push the first away, also between two devices", async () => {
    const { mergeDashboard, ordersOf } = await load();
    const phone = dash({ shopSubmitted: order("2027-02-02"), shopOrders: [order("2027-02-01"), order("2027-02-02")] }), old = dash({ shopSubmitted: order("2027-02-01") });
    expect(ordersOf(mergeDashboard(old, phone)).map((o) => o.at)).toEqual(["2027-02-02", "2027-02-01"]);
    expect(ordersOf(old).map((o) => o.at)).toEqual(["2027-02-01"]); // sent with an older version
    expect(ordersOf(dash({ shopSubmitted: { ...order("2027-02-01"), cart: {} } }))).toEqual([]);
  });
  it("handled: adds to what another device handled, and is put back when the cloud doesn't take it", async () => {
    const { setOrderDone, ordersDone } = await load();
    cloud.done = ["a"];
    expect(await setOrderDone(["b"], true)).toBe(true);
    expect(cloud.done).toEqual(["a", "b"]);
    expect(ordersDone()).toEqual(["a", "b"]);
    await setOrderDone(["a"], false);
    expect(cloud.done).toEqual(["b"]);
    cloud.fail = true;
    expect(await setOrderDone(["c"], true)).toBe(false);
    expect(ordersDone()).toEqual(["b"]);
  });
});

it("other coaches' athletes: only what changed is read again, and one bad part doesn't lose the rest", async () => {
  const { enableCoachSync, hydrateAthletesReadonly, isLoaded, teamRead } = await load();
  enableCoachSync();
  const list = [1, 2, 3, 4, 5, 6].map((n) => ({ athleteId: `A${n}`, userId: `u${n}` }));
  cloud.rows = list.map((a) => ({ user_id: a.userId, updated_at: "1", data: { athlete: { firstName: a.athleteId } } }));
  cloud.breaks = "u6";
  await hydrateAthletesReadonly(list);
  expect(teamRead).toEqual({ asked: 6, got: 6, failed: true });
  expect([isLoaded("A1"), isLoaded("A4"), isLoaded("A6")]).toEqual([true, true, false]);
  cloud.breaks = ""; cloud.asked = [];
  cloud.rows[1].updated_at = "2";
  await hydrateAthletesReadonly(list);
  expect(cloud.asked).toEqual(["moments u1,u2,u3,u4,u5,u6", "rows u2,u6"]);
  expect(teamRead.failed).toBe(false);
});

describe("filter and order of time", () => {
  const at = (d: string, h = 12) => new Date(`${d}T${String(h).padStart(2, "0")}:00:00`).getTime();
  const list = [
    { kind: "message", who: "A", at: at("2027-02-12", 9) }, { kind: "order", who: "B", at: at("2027-02-13", 8) }, { kind: "pain", who: "A", at: at("2027-02-13") },
    { kind: "quiet", who: "C", at: at("2027-02-01") }, { kind: "heavy", who: "A", at: at("2027-02-08") }, { kind: "checkin", who: "B", at: at("2027-01-20") },
  ] as import("./today").Entry[];
  it("a heading per day, newest or oldest first", async () => {
    const { byDay } = await load();
    const flat = (o: "new" | "old") => byDay(list.filter((x) => x.kind !== "heavy"), "2027-02-13", o).map((g) => `${g.title}: ${g.items.map((i) => i.kind)}`);
    expect(flat("new")).toEqual(["Today: pain,order", "Yesterday: message", "Earlier: quiet,checkin"]);
    expect(flat("old")).toEqual(["Earlier: checkin,quiet", "Yesterday: message", "Today: order,pain"]);
  });
  it("by topic and by athlete; the heavy week only when asked for", async () => {
    const { shows } = await load();
    const n = (k: import("./today").Kind | "all", who = "") => list.filter((x) => shows(x, k, who)).length;
    expect([n("all"), n("all", "A"), n("heavy"), n("message", "B")]).toEqual([5, 2, 1, 0]);
  });
});

it("reading a message keeps the moment it was sent, so an earlier clean-up can't take it away", async () => {
  const { markNoteChecked, sentNotes, viewDashboard } = await load();
  const notes = { tags: [], wipe: 100, sent: [1, 2, 3].map((n) => ({ date: "2027-02-08", text: `note ${n}`, sentAt: 100 + n })) };
  disk["ssc.dashboard.N1"] = JSON.stringify({ athlete: { firstName: "N" }, notes });
  const ids = sentNotes(viewDashboard("N1")).map((n) => n.id);
  markNoteChecked("N1", ids[0], ids[2]);
  expect(sentNotes(viewDashboard("N1")).map((n) => !!n.checkedAt)).toEqual([true, false, true]);
});

it("archived: not read again, unless they did something in the app since", async () => {
  const t = Date.parse("2027-02-10T00:00:00Z");
  const { enableCoachSync, hydrateAthletesReadonly, isLoaded, teamRead } = await load();
  enableCoachSync();
  Object.assign(teamRead, { asked: 3, got: 3, failed: false });
  cloud.rows = [{ user_id: "u1", updated_at: "2027-02-09T10:00:00Z", data: { athlete: { firstName: "Stopped" } } }, { user_id: "u2", updated_at: "2027-02-11T10:00:00Z", data: { athlete: { firstName: "Back" } } }];
  await hydrateAthletesReadonly([{ athleteId: "S1", userId: "u1", since: t, aside: true }, { athleteId: "S2", userId: "u2", since: t, aside: true }]);
  expect([isLoaded("S1"), isLoaded("S2")]).toEqual([false, true]);
  expect(teamRead).toEqual({ asked: 3, got: 3, failed: false }); // says nothing about the other coaches' athletes
});

describe("new records", () => {
  const on = (name: string, kg: number, more: object = {}) => ({ programLogs: { "2027-02-01": { sets: { "0_0": { weightKg: 100 } } }, "2027-02-08": { sets: { "0_0": { weightKg: kg, ...more } } } }, publishedWeeks: { "2027-02-01": week("WEEK 3"), "2027-02-08": { ...week("WEEK 4"), week: [rest, { name: "DAY 1", exercises: [{ name, sets: [{ targetReps: "5", targetRpe: "7", requiresRpe: false }] }] }, rest, rest, rest, rest, rest] } } });
  const records = async (x: object, today = "2027-02-09") => (await load()).signalsOf(dash(x), today).records;
  it("is heavier than everything before it, for a week", async () => {
    expect(await records(on("SQUAT", 105))).toEqual([{ lift: "squat", date: "2027-02-08", kg: 105, reps: 5, up: 5 }]);
    expect(await records(on("SQUAT", 105), "2027-02-14")).toHaveLength(1);
    expect(await records(on("SQUAT", 105), "2027-02-15")).toEqual([]);
    expect(await records(on("SQUAT", 100))).toEqual([]);
  });
  it("is never a failed set, a load that was only filled in, or another exercise", async () => {
    expect(await records(on("SQUAT", 105, { failed: true }))).toEqual([]);
    expect(await records(on("SQUAT", 105, { prefill: true }))).toEqual([]);
    expect(await records(on("SQUAT", 105, { repsDone: 0 }))).toEqual([]);
    expect(await records(on("LEG PRESS", 300))).toEqual([]);
  });
  it("needs something to beat: the first bench is none, and the number the coach filled in counts", async () => {
    expect(await records(on("BENCH PRESS", 80))).toEqual([]);
    expect(await records({ ...on("BENCH PRESS", 80), prs: [{ lift: "BENCH PRESS", key: "bench", value: "77,5", date: "", delta: "+0" }] })).toEqual([{ lift: "bench", date: "2027-02-08", kg: 80, reps: 5, up: 2.5 }]);
    expect(await records({ ...on("SQUAT", 105), prs: [{ lift: "SQUAT", key: "squat", value: "110", date: "", delta: "+0" }] })).toEqual([]);
  });
});

it("put with another coach in this coach's own list: no longer theirs, wherever the database still has them", async () => {
  const { isMine } = await import("./coachData");
  const who = (o: object) => isMine({ owned: false, shared: false, onlyHere: false, coachId: "noa", ...o }, "noa");
  expect([who({ owned: true }), who({ shared: true, coachId: "mika" })]).toEqual([true, true]);
  expect(who({ owned: true, onlyHere: true, coachId: "maxim" })).toBe(false);
  expect(who({ coachId: "maxim" })).toBe(false);
  expect(who({ shared: true, onlyHere: true })).toBe(true); // an old mark that says "mine" hides nobody who is shared
});
