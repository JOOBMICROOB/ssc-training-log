/** A tiny IndexedDB store. Food data lives here and not in localStorage, so it can
 *  never take the space a phone needs for its training log. */
export type Kv = { get: <T>(k: string) => Promise<T | undefined>; set: (k: string, v: unknown) => Promise<void>; del: (k: string) => Promise<void> };
export function memoryKv(): Kv & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return { data, get: async <T,>(k: string) => structuredClone(data.get(k)) as T | undefined, set: async (k, v) => { data.set(k, structuredClone(v)); }, del: async (k) => { data.delete(k); } };
}
export function idbKv(name = "ssc-nutrition"): Kv {
  if (typeof indexedDB === "undefined") return memoryKv();
  let opening: Promise<IDBDatabase> | null = null;
  const open = () => (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => { r.result.onclose = () => { opening = null; }; ok(r.result); };
    r.onerror = () => { opening = null; no(r.error); };
  }));
  const run = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest) => {
    const db = await open();
    return new Promise<T>((ok, no) => { const tx = db.transaction("kv", mode), r = f(tx.objectStore("kv")); tx.oncomplete = () => ok(r.result as T); tx.onabort = tx.onerror = () => no(tx.error); });
  };
  return {
    get: <T,>(k: string) => run<T | undefined>("readonly", (s) => s.get(k)),
    set: async (k, v) => { await run("readwrite", (s) => s.put(v, k)); },
    del: async (k) => { await run("readwrite", (s) => s.delete(k)); },
  };
}
