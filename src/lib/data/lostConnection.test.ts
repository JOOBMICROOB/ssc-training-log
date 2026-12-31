import { beforeEach, describe, expect, it, vi } from "vitest";

/** One row in a pretend cloud. supabase-js answers a lost connection with `error`, it never throws. */
const cloud = vi.hoisted(() => ({ row: null as { data: Record<string, unknown> } | null, reads: true, writes: true, wrote: 0, strict: false }));
vi.mock("../supabase", () => {
  const lost = { message: "TypeError: Failed to fetch", code: "" };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe: () => {} };
  // Like the real one: the same name gives the same channel, and following it twice is an error.
  type Ch = { open: boolean; on: () => Ch; subscribe: () => Ch; unsubscribe: () => void };
  const byName = new Map<string, Ch>(), named = (n: string): Ch => { let c = byName.get(n); if (!c) { const x: Ch = { open: false, on: () => { if (x.open) throw new Error(`cannot add callbacks to ${n} after subscribe()`); return x; }, subscribe: () => { x.open = true; return x; }, unsubscribe: () => { byName.delete(n); } }; byName.set(n, (c = x)); } return c; };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } }, error: null }) },
    channel: (n: string) => (cloud.strict ? named(n) : channel),
    from: () => ({
      select: () => ({ in: async () => (cloud.reads ? { data: [{ user_id: "u1", updated_at: String(cloud.wrote), ...structuredClone(cloud.row) }], error: null } : { data: null, error: lost }), eq: () => ({ maybeSingle: async () => (cloud.reads ? { data: structuredClone(cloud.row), error: null } : { data: null, error: lost }) }) }),
      upsert: async (v: { data: Record<string, unknown> }) => { if (!cloud.writes) return { error: lost }; cloud.wrote++; cloud.row = { data: structuredClone(v.data) }; return { error: null }; },
    }),
  };
  return { supabase: client, coachSupabase: client };
});

let retry: (() => void)[] = [];
const mem = new Map<string, string>();
beforeEach(() => {
  vi.resetModules(); mem.clear(); retry = [];
  Object.assign(cloud, { row: { data: { athlete: { firstName: "LENA" }, bwEntries: [{ date: "2026-01-01", kg: 70 }] } }, reads: true, writes: true, wrote: 0, strict: false });
  Object.assign(globalThis, {
    window: { setTimeout: (f: () => void) => { retry.push(f); return 0; }, addEventListener: () => {} },
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), key: () => null, length: 0 },
  });
});
const settle = () => new Promise((r) => setTimeout(r, 10));
const open = async () => { const d = await import("./athleteData"); d.enableCoachSync(); await d.hydrateAthletes([{ athleteId: "LENA", userId: "u1" }]); return d; };
const age = () => (cloud.row!.data.athlete as { age?: string }).age;

describe("a coach saving on a bad connection", () => {
  it("keeps the change and sends it once the connection is back", async () => {
    const d = await open();
    cloud.reads = cloud.writes = false;
    d.setAthleteInfo("LENA", { age: "27" }); await settle();
    expect(d.hasPendingSync()).toBe(true);
    cloud.reads = cloud.writes = true;
    retry.pop()!(); await settle();
    expect(age()).toBe("27");
    expect(d.hasPendingSync()).toBe(false);
  });
  it("never writes over a cloud copy it could not read", async () => {
    const d = await open();
    cloud.row!.data.bwEntries = [{ date: "2026-01-01", kg: 70 }, { date: "2026-01-02", kg: 71 }]; // logged by the athlete meanwhile
    cloud.reads = false;
    d.setAthleteInfo("LENA", { age: "27" }); await settle();
    expect(cloud.wrote).toBe(0);
    cloud.reads = true;
    retry.pop()!(); await settle();
    expect(age()).toBe("27");
    expect(cloud.row!.data.bwEntries).toHaveLength(2);
  });
  it("a refresh in between does not throw the waiting change away", async () => {
    const d = await open();
    cloud.writes = false;
    d.setAthleteInfo("LENA", { age: "27" }); await settle();
    await d.hydrateAthletes([{ athleteId: "LENA", userId: "u1" }]);
    expect(d.getDashboard("LENA").athlete.age).toBe("27");
  });
});

it("two syncs at the same time follow the row once", async () => {
  cloud.strict = true; const d = await import("./athleteData");
  await Promise.all([d.hydrateFromServer("LENA"), d.hydrateFromServer("LENA")]); await d.hydrateFromServer("LENA");
  expect(d.getDashboard("LENA").athlete.firstName).toBe("LENA");
});
