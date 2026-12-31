import { beforeEach, describe, expect, it, vi } from "vitest";

/** A gym: the phone of one athlete, the cloud, and a connection that is slow, gone, or lets the coach in between. */
type Data = Record<string, unknown>;
const cloud = vi.hoisted(() => ({ row: null as { data: Data; updated_at: string } | null, n: 0, up: true, signedIn: true as boolean | "nosignal", gate: null as Promise<void> | null, beforeWrite: null as (() => void) | null, live: null as ((p: unknown) => void) | null, writes: 0, reads: 0 }));
const stamp = () => `2026-12-31T10:00:00.${String(++cloud.n).padStart(6, "0")}+00:00`;
const put = (data: Data) => { cloud.row = { data: structuredClone(data), updated_at: stamp() }; };
vi.mock("../supabase", () => {
  const lost = { message: "TypeError: Failed to fetch", code: "" }, see = () => (cloud.signedIn === true ? cloud.row : null);
  const channel = { on: (_e: string, f: { table: string }, cb: (p: unknown) => void) => { if (f.table === "app_state") cloud.live = cb; return channel; }, subscribe: () => channel, unsubscribe: () => {} };
  const write = async (data: Data, at?: string) => {
    const body = structuredClone(data); await cloud.gate; cloud.beforeWrite?.(); cloud.beforeWrite = null;
    if (!cloud.up) return { data: null, error: lost };
    if (cloud.signedIn !== true) return at ? { data: [], error: null } : { data: null, error: { code: "42501", message: "row-level security" } };
    if (at && cloud.row?.updated_at !== at) return { data: [], error: null };
    cloud.writes++; cloud.row = { data: JSON.parse(JSON.stringify(body)) as Data, updated_at: `2026-12-31T10:00:00.${String(++cloud.n).padStart(6, "0")}+00:00` };
    return { data: [{ updated_at: cloud.row.updated_at }], error: null };
  };
  const client = {
    auth: { getSession: async () => (cloud.signedIn === true ? { data: { session: { user: { id: "u1" } } }, error: null } : { data: { session: null }, error: cloud.signedIn === "nosignal" ? { name: "AuthRetryableFetchError" } : null }) },
    channel: () => channel,
    from: (t: string) => ({
      select: (cols: string) => Object.assign(Promise.resolve({ data: [], error: null }), { eq: () => ({ maybeSingle: async () => { await cloud.gate; if (t !== "app_state") return { data: null, error: null }; if (/data/.test(cols)) cloud.reads++; return cloud.up ? { data: structuredClone(see()), error: null } : { data: null, error: lost }; } }) }),
      update: (v: { data: Data }) => ({ eq: () => ({ eq: (_c: string, at: string) => ({ select: () => write(v.data, at) }) }) }),
      upsert: (v: { data: Data }) => write(v.data),
    }),
  };
  return { supabase: client, coachSupabase: client };
});

let timers: (() => void)[] = [], on: Record<string, (() => void)[]> = {};
const mem = new Map<string, string>(); let full = false;
const ex = [{ name: "SQUAT", mainLift: "squat", kind: "compound", scheme: "4×5", sets: Array(4).fill({ targetReps: "5", targetRpe: "8", requiresRpe: true }) }];
const program = (blockName: string) => ({ "2026-12-28": { blockName, week: Array.from({ length: 7 }, () => ({ rest: false, exercises: ex })) } });
const DAY = "2026-12-28", set = (weightKg: number) => ({ weightKg, rpe: 7 });
beforeEach(() => {
  mem.clear(); full = false; reopen();
  Object.assign(cloud, { n: 0, up: true, signedIn: true, gate: null, beforeWrite: null, live: null, writes: 0, reads: 0 });
  put({ athlete: { firstName: "LENA" }, publishedWeeks: program("old"), programLogs: { [DAY]: { sets: { "0_0": set(100) } } }, bwEntries: [], notes: { sent: [] } });
});
function reopen() { // the app is closed and opened again: only what is stored is still there
  vi.resetModules(); timers = []; on = {};
  Object.assign(globalThis, {
    window: { setTimeout: (f: () => void) => { timers.push(f); return timers.length; }, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, addEventListener: (e: string, f: () => void) => void (on[e] ??= []).push(f) },
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error("QuotaExceededError"); mem.set(k, v); }, removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0 },
  });
}
const settle = () => new Promise((r) => setTimeout(r, 12));
const open = async () => { const d = await import("./athleteData"); await d.hydrateFromServer("LENA"); await settle(); return d; };
const kg = (x: unknown, k: string) => ((x as { programLogs: Record<string, { sets: Record<string, { weightKg?: number }> }> }).programLogs[DAY]?.sets[k])?.weightKg;
const week = () => (cloud.row!.data.publishedWeeks as Record<string, { blockName: string }>)["2026-12-28"].blockName;
const hold = () => { let go = () => {}; cloud.gate = new Promise((r) => { go = () => { cloud.gate = null; r(); }; }); return () => { go(); return settle(); }; };
const online = () => { cloud.up = true; on.online.forEach((f) => f()); return settle(); };

describe("logging on a bad connection", () => {
  it("sets logged while an earlier one is still being sent stay on the screen, and all arrive", async () => {
    const d = await open(), seen: (number | undefined)[] = [], go = hold(); cloud.writes = 0;
    d.logSet("LENA", DAY, "0_1", { weightKg: 41 }); d.logSet("LENA", DAY, "0_2", { weightKg: 42 });
    d.subscribeDashboard(() => seen.push(kg(d.getDashboard("LENA"), "0_3")));
    await settle(); d.logSet("LENA", DAY, "0_3", { weightKg: 43 }); d.logSet("LENA", DAY, "0_1", { weightKg: 44 });
    await go(); await settle();
    expect(seen.every((x) => x === 43)).toBe(true);
    expect([kg(cloud.row!.data, "0_1"), kg(cloud.row!.data, "0_2"), kg(cloud.row!.data, "0_3")]).toEqual([44, 42, 43]);
    expect(cloud.writes).toBeLessThanOrEqual(2); // together, not one upload per set
    expect(d.hasPendingSync()).toBe(false);
  });
  it("a corrected set survives closing the app before it was sent", async () => {
    let d = await open(); cloud.up = false;
    d.logSet("LENA", DAY, "0_0", { weightKg: 105 }); await settle();
    expect(d.syncState("LENA")).toBe("waiting");
    reopen(); d = await open(); // still no signal
    expect(kg(d.getDashboard("LENA"), "0_0")).toBe(105);
    reopen(); cloud.up = true; d = await open(); await settle();
    expect(kg(cloud.row!.data, "0_0")).toBe(105); expect(d.syncState("LENA")).toBe("ok");
  });
  it("opened without internet: everything goes by itself once it is back", async () => {
    mem.set("ssc.dashboard.LENA", JSON.stringify(cloud.row!.data));
    cloud.up = false; cloud.signedIn = "nosignal";
    const d = await open(); d.logSet("LENA", DAY, "0_1", { weightKg: 60 }); await settle();
    expect(d.syncState("LENA")).toBe("waiting");
    cloud.signedIn = true; await online(); await settle();
    expect(kg(cloud.row!.data, "0_1")).toBe(60);
  });
  it("a phone that is full keeps the training while the app is open, and sends it", async () => {
    const d = await open(); full = true;
    d.logSet("LENA", DAY, "0_1", { weightKg: 60 }); expect(kg(d.getDashboard("LENA"), "0_1")).toBe(60);
    await settle(); expect(kg(cloud.row!.data, "0_1")).toBe(60);
  });
});

describe("the coach changes something meanwhile", () => {
  const publish = (name: string) => put({ ...cloud.row!.data, publishedWeeks: program(name) });
  it("a phone that was offline never puts the old program back", async () => {
    const d = await open(); cloud.up = false;
    d.logSet("LENA", DAY, "0_1", { weightKg: 60 }); await settle();
    publish("new"); await online(); await settle();
    expect(week()).toBe("new"); expect(kg(cloud.row!.data, "0_1")).toBe(60);
    expect(d.getDashboard("LENA").publishedWeeks?.["2026-12-28"].blockName).toBe("new");
  });
  it("nor when it comes in between reading and writing", async () => {
    const d = await open(); cloud.beforeWrite = () => publish("in between");
    d.logSet("LENA", DAY, "0_1", { weightKg: 60 }); await settle();
    expect(week()).toBe("in between"); expect(kg(cloud.row!.data, "0_1")).toBe(60);
  });
  it("nor after closing the app", async () => {
    let d = await open(); cloud.up = false; d.logSet("LENA", DAY, "0_1", { weightKg: 60 }); await settle();
    publish("new"); cloud.up = true; reopen(); d = await open(); await settle();
    expect(week()).toBe("new"); expect(kg(cloud.row!.data, "0_1")).toBe(60);
  });
  it("cleared by the coach stays cleared", async () => {
    const d = await open(); cloud.up = false; d.logSet("LENA", "2026-12-30", "0_0", { weightKg: 60 }); await settle();
    put({ ...cloud.row!.data, publishedWeeks: {}, programEpoch: 5 }); await online(); await settle();
    expect(cloud.row!.data.publishedWeeks).toEqual({});
  });
  it("an answer that was overtaken doesn't bring the old value back", async () => {
    const d = await open(), old = structuredClone(cloud.row!);
    d.logSet("LENA", DAY, "0_0", { weightKg: 110 }); await settle();
    cloud.live!({ new: old }); await settle();
    expect(kg(d.getDashboard("LENA"), "0_0")).toBe(110); expect(kg(cloud.row!.data, "0_0")).toBe(110);
  });
});

describe("the login ran out", () => {
  it("nothing is thrown away, and the athlete is told", async () => {
    let d = await open(); cloud.signedIn = false;
    d.logSet("LENA", DAY, "0_1", { weightKg: 60 }); await settle();
    expect(d.syncState("LENA")).toBe("signin");
    reopen(); d = await open(); expect(d.syncState("LENA")).toBe("signin");
    cloud.signedIn = true; await d.hydrateFromServer("LENA"); await settle();
    expect(kg(cloud.row!.data, "0_1")).toBe(60); expect(d.syncState("LENA")).toBe("ok");
  });
});

it("an empty phone never overwrites a real account, also not with a weigh-in on it", async () => {
  cloud.row!.data.prs = [{ name: "SQUAT" }]; cloud.up = false;
  const d = await open(); d.logBodyweight("LENA", "70"); await settle();
  await online(); await settle();
  expect(cloud.row!.data.prs).toEqual([{ name: "SQUAT" }]); expect((cloud.row!.data.athlete as Data).firstName).toBe("LENA");
  expect(cloud.row!.data.bwEntries).toHaveLength(1); expect(kg(cloud.row!.data, "0_0")).toBe(100);
});
it("nothing changed = nothing is sent, and asking again reads one line instead of everything", async () => {
  let d = await open(); await settle(); const w = cloud.writes, r = cloud.reads;
  await d.hydrateFromServer("LENA"); expect(cloud.reads).toBe(r);
  reopen(); d = await open(); expect(cloud.writes).toBe(w);
});
