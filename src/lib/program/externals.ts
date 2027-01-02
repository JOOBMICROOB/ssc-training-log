/**
 * "Externals": what plays outside training (sleep, stress, travel…), told to the coach in a few taps.
 * One report per training week, keyed by the first day of that week; sending again replaces it.
 * No topics = all normal. Nothing here ever changes a program: the coach reads it and decides.
 */
import { LOCALE, T } from "../i18n";

export type Topic = "sleep" | "stress" | "work" | "pain" | "sick" | "travel" | "food" | "motivation";
export type Externals = { topics: Topic[]; /** a lot instead of a bit */ lot?: boolean; /** only this day, not the whole week */ day?: string; note?: string; at: number };
export type ExternalsMap = Record<string, Externals>;
export type Seen = Record<string, number>;

export const TOPICS: { key: Topic; name: string }[] = [
  { key: "sleep", name: "Sleep" }, { key: "stress", name: "Stress" },
  { key: "work", name: "Work or school" }, { key: "pain", name: "Pain" },
  { key: "sick", name: "Sick" }, { key: "travel", name: "Travel" },
  { key: "food", name: "Food or weight" }, { key: "motivation", name: "Motivation" },
];
export const NOTE_MAX = 300;

const DAY = 86_400_000, days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const localDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** The week (its first day) a date falls in, among the reported ones. */
export function weekWith(m: ExternalsMap | undefined, date: string): string | null {
  return Object.keys(m ?? {}).filter((w) => days(w, date) >= 0 && days(w, date) < 7).sort().pop() ?? null;
}
/** Told ahead ("exams next week") still counts as open for the week itself, until they look at it again. */
export const reportedDuring = (m: ExternalsMap | undefined, week: string) => { const r = m?.[week]; return !!r && localDay(r.at) >= week; };

/** The check-in is due on the last day of the athlete's own training week; from two days before that it asks for attention. */
export function checkinDue(week: string, today: string): { soon: boolean; text: string } {
  const last = new Date(`${week}T12:00:00`); last.setDate(last.getDate() + 6);
  const left = days(today, localDay(last.getTime()));
  return left > 2 ? { soon: false, text: T("To do") } : { soon: true, text: left <= 0 ? T("Due today") : left === 1 ? T("Due tomorrow") : T`Due ${last.toLocaleDateString(LOCALE, { weekday: "long" })}` };
}

export const isNew = (m: ExternalsMap | undefined, seen: Seen | undefined, week: string) => { const r = m?.[week]; return !!r && r.topics.length > 0 && r.at > (seen?.[week] ?? 0); };
/** Reports the coach hasn't ticked off yet, from last week on: older ones are history. */
export const newWeeks = (m: ExternalsMap | undefined, seen: Seen | undefined, today: string) => Object.keys(m ?? {}).filter((w) => isNew(m, seen, w) && days(w, today) < 14).sort();

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Sleep, stress" in the order of the list, so the same report always reads the same. */
export const topicsText = (r: Externals) => cap(TOPICS.filter((t) => r.topics.includes(t.key)).map((t) => T(t.name).toLowerCase()).join(", "));
/** "Sleep, stress: a lot, only Tue 29 Dec" */
export function externalsText(r: Externals): string {
  if (!r.topics.length) return T("All normal");
  const day = r.day && new Date(`${r.day}T12:00:00`).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  return `${topicsText(r)}: ${r.lot ? T("a lot") : T("a bit")}${day ? T`, only ${day}` : ""}`;
}

/** What a nutrition athlete's own check-ins say, for the strength coach: averages of these alone, never food (0027). */
export type Averages = { days: number; sleep_hours: number | string | null; sleep: number | string | null; stress: number | string | null; recovery: number | string | null };
export type Recovery = { days: number; items: { text: string; low: boolean }[] };
export function recoveryOf(a: Averages | null | undefined): Recovery | null {
  if (!a?.days) return null;
  const num = (v: number | string | null) => (v == null ? null : Number(v)), n = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");
  const hours = num(a.sleep_hours), sleep = num(a.sleep), stress = num(a.stress), rec = num(a.recovery), items: Recovery["items"] = [];
  if (sleep != null || hours != null) items.push({ text: `Sleep ${[sleep != null && `${n(sleep)} of 5`, hours != null && `${n(hours)} h`].filter(Boolean).join(", ")}`, low: (sleep != null && sleep <= 2.5) || (hours != null && hours < 6) });
  if (stress != null) items.push({ text: `Stress ${n(stress)} of 5`, low: stress >= 3.5 });
  if (rec != null) items.push({ text: `Recovery ${n(rec)} of 5`, low: rec <= 2.5 });
  return items.length ? { days: a.days, items } : null;
}
