import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepRows, keptRows, onlyRows, openRows, readRows, rowsOpen, wipeRows, type Kept, type RowStore } from "./rowCache";

let disk: Record<string, string>;
const memory = () => { const m = new Map<string, Kept>(); return { m, get: async (ids: string[]) => new Map(ids.filter((i) => m.has(i)).map((i) => [i, m.get(i)!])), put: async (r: Map<string, Kept>) => { r.forEach((v, k) => m.set(k, v)); }, ids: async () => [...m.keys()], del: async (ids: string[]) => { ids.forEach((i) => m.delete(i)); }, clear: async () => { m.clear(); } } satisfies RowStore & { m: Map<string, Kept> }; };
const tick = () => new Promise((r) => setTimeout(r, 0));
beforeEach(async () => {
  disk = {};
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => { disk[k] = v; }, removeItem: (k: string) => { delete disk[k]; } });
  await wipeRows();
});

function cloud(rows: Record<string, [string, unknown]>) {
  const asked: string[] = [], breaks = new Set<string>();
  const read = async (cols: string, ids: string[]) => {
    asked.push(`${cols.includes(",data") ? "rows" : "moments"} ${ids.join()}`);
    if (cols.includes(",data") && ids.some((i) => breaks.has(i))) return { data: null, error: { code: "57014" } };
    return { data: ids.filter((i) => rows[i]).map((i) => ({ user_id: i, updated_at: rows[i][0], ...(cols.includes(",data") ? { data: rows[i][1] } : {}) })), error: null };
  };
  const open = async () => { const got: Record<string, unknown> = {}; asked.length = 0; const r = await readRows(read, Object.keys(rows), { held: () => undefined, row: (id, json) => { got[id] = JSON.parse(json); } }); await tick(); return { got, ...r }; };
  return { asked, breaks, open, read };
}

describe("opening again", () => {
  it("reads only what changed, and shows exactly what the cloud has", async () => {
    const s = memory(); await openRows("coach", s);
    const rows: Record<string, [string, unknown]> = { a: ["1", { n: 1 }], b: ["1", { n: 2 }], c: ["1", { n: 3 }] }, c = cloud(rows);
    expect((await c.open()).got).toEqual({ a: { n: 1 }, b: { n: 2 }, c: { n: 3 } });
    expect(c.asked).toEqual(["moments a,b,c", "rows a,b,c"]);
    expect((await c.open()).got).toEqual({ a: { n: 1 }, b: { n: 2 }, c: { n: 3 } });
    expect(c.asked).toEqual(["moments a,b,c"]);
    rows.b = ["2", { n: 20 }];
    expect((await c.open()).got).toEqual({ a: { n: 1 }, b: { n: 20 }, c: { n: 3 } });
    expect(c.asked).toEqual(["moments a,b,c", "rows b"]);
    rows.b = ["1.5", { n: 15 }]; // any other moment counts as changed, also an earlier one
    expect((await c.open()).got.b).toEqual({ n: 15 });
  });
  it("shows nothing of who the database no longer gives, and forgets who left the list", async () => {
    const s = memory(); await openRows("coach", s);
    const rows: Record<string, [string, unknown]> = { a: ["1", 1], b: ["1", 2] }, c = cloud(rows); await c.open();
    delete rows.b; expect((await c.open()).got).toEqual({ a: 1 });
    await onlyRows(["a"]); expect([...s.m.keys()]).toEqual(["a"]);
  });
  it("one that fails doesn't keep the others away, and is asked again next time", async () => {
    await openRows("coach", memory());
    const c = cloud({ a: ["1", 1], b: ["1", 2], c: ["1", 3] }); c.breaks.add("b");
    expect(await c.open()).toMatchObject({ got: { a: 1, c: 3 }, failed: true });
    c.breaks.clear(); expect(await c.open()).toMatchObject({ got: { a: 1, b: 2, c: 3 }, failed: false });
    expect(c.asked).toEqual(["moments a,b,c", "rows b"]);
  });
});

describe("whose it is", () => {
  it("another account on this computer never gets it, and signing out empties it", async () => {
    const s = memory(); await openRows("one", s); keepRows(new Map([["a", { at: "1", json: "1" }]])); await tick();
    expect((await keptRows(["a"])).size).toBe(1);
    await openRows("two", s); expect((await keptRows(["a"])).size).toBe(0);
    keepRows(new Map([["a", { at: "1", json: "1" }]])); await tick(); await wipeRows();
    expect([s.m.size, rowsOpen(), Object.keys(disk)]).toEqual([0, false, []]);
    expect((await keptRows(["a"])).size).toBe(0);
  });
  it("a store that fails or never answers changes nothing", async () => {
    const dead: RowStore = { ...memory(), get: () => new Promise(() => {}), put: async () => { throw new Error("full"); } };
    await openRows("coach", dead); const c = cloud({ a: ["1", 1] });
    expect((await c.open()).got).toEqual({ a: 1 });
    const stuck: RowStore = { ...memory(), clear: async () => { throw new Error("no"); } }; await wipeRows();
    await openRows("other", stuck); expect(rowsOpen()).toBe(false); // couldn't be emptied: not used
  });
});
