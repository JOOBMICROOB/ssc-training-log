/**
 * The rows of `app_state` a coach's computer read last, with the moment the database gave them. Opening the console first asks
 * only for those moments: a row that didn't change since comes from here, the others from the cloud. So nothing old is ever
 * shown, and a refresh doesn't read some 15 MB again.
 * IndexedDB, not localStorage (~5 MB in all). It belongs to one account and is wiped when they sign out. Whatever goes wrong
 * here (private window, full disk, an answer that never comes): it simply knows nothing, and everything is read from the cloud.
 */
export type Kept = { at: string; json: string };
export type RowStore = { get: (ids: string[]) => Promise<Map<string, Kept>>; put: (rows: Map<string, Kept>) => Promise<unknown>; ids: () => Promise<string[]>; del: (ids: string[]) => Promise<unknown>; clear: () => Promise<unknown> };
const DB = "ssc-rows", OWNER = "ssc.rows.owner", CAP_MS = 1500;

function idbRows(): RowStore {
  const db = new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("rows");
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  db.catch(() => {}); // each question gets the refusal itself
  const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => () => T): Promise<T> => { const d = await db; return new Promise((ok, no) => { const tx = d.transaction("rows", mode), out = f(tx.objectStore("rows")); tx.oncomplete = () => ok(out()); tx.onerror = tx.onabort = () => no(tx.error); }); };
  return {
    get: (ids) => run("readonly", (s) => { const all = ids.map((id) => [id, s.get(id)] as const); return () => new Map(all.filter(([, r]) => r.result).map(([id, r]) => [id, r.result as Kept])); }),
    put: (rows) => run("readwrite", (s) => { rows.forEach((v, id) => s.put(v, id)); return () => {}; }),
    ids: () => run("readonly", (s) => { const r = s.getAllKeys(); return () => r.result as string[]; }),
    del: (ids) => run("readwrite", (s) => { ids.forEach((id) => s.delete(id)); return () => {}; }),
    clear: () => run("readwrite", (s) => { s.clear(); return () => {}; }),
  };
}
let store: RowStore | null = null; // null = nobody signed in here: nothing is kept and nothing is known
const inTime = <T>(p: Promise<T>, none: T): Promise<T> => { let t: ReturnType<typeof setTimeout>; return Promise.race([p.catch(() => none), new Promise<T>((r) => { t = setTimeout(() => r(none), CAP_MS); })]).finally(() => clearTimeout(t)); };

/** After signing in, before the first reading. What another account left here goes first. */
export async function openRows(owner: string, use?: RowStore): Promise<void> {
  if (!use && typeof indexedDB === "undefined") return;
  try {
    const s = use ?? store ?? idbRows();
    if (localStorage.getItem(OWNER) !== owner) {
      if (!(await inTime(s.clear().then(() => true), false))) return; // can't be sure it is empty: do without
      localStorage.setItem(OWNER, owner);
    }
    store = s;
  } catch { store = null; }
}
export const rowsOpen = () => !!store;
export const keptRows = (ids: string[]): Promise<Map<string, Kept>> => (store ? inTime(store.get(ids), new Map()) : Promise.resolve(new Map()));
export const keepRows = (rows: Map<string, Kept>): void => { if (store && rows.size) void store.put(rows).catch(() => {}); };
/** Who is not on the list any more is not kept either. */
export async function onlyRows(ids: Iterable<string>): Promise<void> {
  const s = store, stay = new Set(ids);
  try { const old = (await s?.ids())?.filter((id) => !stay.has(id)); if (old?.length) await s!.del(old); } catch { /* next time */ }
}
/** Signed out: nothing of the athletes stays on this computer. */
export async function wipeRows(): Promise<void> {
  const s = store; store = null;
  try {
    if (localStorage.getItem(OWNER) == null) return;
    localStorage.removeItem(OWNER); // first: without an owner the next sign-in empties it anyway
    await inTime(Promise.resolve((s ?? idbRows()).clear()), undefined);
  } catch { /* emptied at the next sign-in */ }
}

type Row = { user_id: string; updated_at: string; data?: unknown };
export type ReadRows = (cols: string, ids: string[]) => PromiseLike<{ data: Row[] | null; error: unknown }>;
/**
 * Brings in what changed. `held` = the moment of the copy that is in memory already. Rows come a few at a time: all in one
 * question can run into the database's time limit. `row` gets each row as the text of its data.
 */
export async function readRows(read: ReadRows, ids: string[], o: { held: (id: string) => string | undefined; row: (id: string, json: string, at: string) => void; want?: (id: string, at: string) => boolean; some?: () => void; lanes?: number }): Promise<{ found: string[]; failed: boolean }> {
  const kept = keptRows(ids), first = await read("user_id,updated_at", ids);
  if (first.error) throw first.error;
  const moments = first.data ?? [], have = await kept, todo: string[] = [];
  let failed = false, any = false;
  for (const { user_id: id, updated_at: at } of moments) {
    if ((o.want && !o.want(id, at)) || o.held(id) === at) continue;
    const k = have.get(id);
    if (k?.at === at) { o.row(id, k.json, at); any = true; } else todo.push(id);
  }
  if (any) o.some?.();
  const take = async (part: string[]): Promise<boolean> => {
    const { data, error } = await Promise.resolve(read("user_id,updated_at,data", part)).catch((e: unknown) => ({ data: null, error: e ?? true }));
    if (error) return false;
    const fresh = new Map<string, Kept>();
    for (const r of data ?? []) if (r.data) { const json = JSON.stringify(r.data); o.row(r.user_id, json, r.updated_at); fresh.set(r.user_id, { at: r.updated_at, json }); }
    keepRows(fresh); o.some?.();
    return true;
  };
  const parts = Array.from({ length: Math.ceil(todo.length / 4) }, (_, i) => todo.slice(i * 4, i * 4 + 4));
  const lane = async () => { for (let p = parts.shift(); p; p = parts.shift()) {
    // One that doesn't come through must not keep the three beside it away.
    if (!(await take(p)) && (p.length === 1 || (await Promise.all(p.map((id) => take([id])))).includes(false))) failed = true;
  } };
  await Promise.all(Array.from({ length: o.lanes ?? 2 }, lane));
  return { found: moments.map((m) => m.user_id), failed };
}
