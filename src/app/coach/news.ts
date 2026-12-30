import type { Entry, Kind } from "./today";

/** What is news for a coach who is working: something an athlete did just now. What only the calendar brings (weeks, heavy week) is not. */
const NEWS: Kind[] = ["message", "checkin", "pr", "pain", "order"];
/** A moment, so what is put right at once never shows. A record waits longer: a load is easily typed wrong. */
const WAIT: Partial<Record<Kind, number>> = { pr: 60_000, pain: 20_000 }, SHORT = 1500;
export type Note<T> = { id: string; item: T };

/** Which things are new since the console was opened. What was there when an athlete was first read is not. */
export class News<T extends Entry & { key: string }> {
  private user = ""; private known = new Set<string>(); private people = new Set<string>(); private waiting = new Map<string, number>();
  /** `again` = look once more after so many ms. */
  take(items: T[], /** every athlete that is read */ read: string[], user: string, now: number): { fresh: Note<T>[]; again: number } {
    if (user !== this.user) { this.forget(); this.user = user; }
    const fresh: Note<T>[] = [], here = new Set<string>(), first = new Set<string>();
    let again = 0;
    for (const it of items) {
      if (!NEWS.includes(it.kind)) continue;
      here.add(it.key);
      if (!this.people.has(it.who)) first.add(it.who);
      if (this.known.has(it.key)) continue;
      if (first.has(it.who)) { this.known.add(it.key); continue; }
      const since = this.waiting.get(it.key) ?? now, left = (WAIT[it.kind] ?? SHORT) - (now - since);
      this.waiting.set(it.key, since);
      if (left > 0) { again = again ? Math.min(again, left) : left; continue; }
      this.waiting.delete(it.key); this.known.add(it.key); fresh.push({ id: it.key, item: it });
    }
    for (const k of this.waiting.keys()) if (!here.has(k)) this.waiting.delete(k); // taken back in time
    for (const w of read) this.people.add(w); // also who has nothing open, or their first message would be missed
    return { fresh, again };
  }
  forget() { this.known.clear(); this.people.clear(); this.waiting.clear(); }
}

// ---- on or off, per computer ----
const KEY = "ssc.coach.notes";
export const notesOn = (): boolean => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
export const setNotesOn = (on: boolean) => { try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, "off"); } catch { /* until the page is closed */ } };
