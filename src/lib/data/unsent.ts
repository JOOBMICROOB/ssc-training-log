/**
 * What a device changed since it last agreed with the cloud. A phone that was offline holds an old copy of everything, and only
 * a few things in it are its own: those go on top of what the cloud has now. The rest never goes back, or a phone that wakes up
 * with last week's program would undo what the coach published meanwhile.
 */
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);

/** The same content; the order of the fields doesn't matter (the database keeps its own) and a missing field equals an empty one. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x ?? null, b[i] ?? null));
  if (!isObj(a) || !isObj(b)) return false;
  for (const k of Object.keys(a)) if (!same(a[k], b[k])) return false;
  for (const k of Object.keys(b)) if (b[k] !== undefined && a[k] === undefined) return false;
  return true;
}

/** These are put together per item, by their own moments (`mergeDashboard`): they go along whole. */
const OWN_MERGE = new Set(["bwEntries", "bwRemoved", "notes", "blockNotes", "gyms", "streakFreezes", "externals", "externalsSeen", "shopOrders", "logClears", "loggedDays", "adherenceHistory", "programEpoch"]);
/** How far something is taken apart: a week of the program stays whole, a log goes down to one set (date, sets, set). */
const DEPTH: Record<string, number> = { programLogs: 3 };

function lay(base: unknown, mine: unknown, cloud: unknown, depth: number): unknown {
  if (same(base, mine)) return cloud === undefined ? mine : cloud; // not touched here: the cloud's; gone there is up to the merge, as before
  if (depth > 0 && isObj(mine) && isObj(cloud)) {
    const was = isObj(base) ? base : {}, out: Obj = {};
    for (const k of new Set([...Object.keys(cloud), ...Object.keys(mine)])) {
      if (mine[k] === undefined && was[k] !== undefined) continue; // taken away on this device
      const v = lay(was[k], mine[k], cloud[k], depth - 1);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return mine;
}

/** `mine` with everything this device didn't change since `base` replaced by what the cloud has. */
export function rebase<T extends object>(base: Partial<T>, mine: T, cloud: Partial<T>): T {
  const b = base as Obj, m = mine as Obj, c = cloud as Obj, out: Obj = {};
  for (const k of Object.keys(m)) out[k] = OWN_MERGE.has(k) ? m[k] : lay(b[k], m[k], c[k], DEPTH[k] ?? 1);
  // A cleared program: the newest side counts as a whole, that is for the merge to decide.
  if ((m.programEpoch ?? 0) !== (c.programEpoch ?? 0)) out.publishedWeeks = m.publishedWeeks;
  return out as T;
}

/** Moments of the database, to the microsecond: is `a` from before `b`? */
export function before(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const us = (s: string): [number, number] => [Date.parse(s), +((s.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6) || 0)], [x, y] = [us(a), us(b)];
  return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
}
