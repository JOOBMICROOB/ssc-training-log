import { T } from "../i18n";
import { addDays } from "./calc";
import { TOPICS, topicsText, type Topic } from "../program/externals";
import type { Guide, SettingsData } from "./types";

/**
 * The weekly check-in of Nutrition: the coach chooses a weekday per athlete. On that day the athlete looks back on the seven
 * days before it (Monday = last Monday up to and including Sunday) and sends the week. It has nothing to do with the training
 * week or with the weekly check-in of Training, which stays the strength coach's.
 */
export const WEEKDAYS = [T("Sunday"), T("Monday"), T("Tuesday"), T("Wednesday"), T("Thursday"), T("Friday"), T("Saturday")];
export const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];
export type Weekly = { day: number; due: string; from: string; to: string; /** the day after this one that asks for a check-in */ next: string; state: "done" | "ahead" | "today" | "overdue"; at?: string; note?: string; topics?: Topic[] };
export const WEEKLY_TEXT: Record<Weekly["state"], string> = { done: T("Completed"), ahead: T("Incomplete"), today: T("Due today"), overdue: T("Overdue") };
const weekday = (iso: string) => new Date(`${iso}T12:00:00`).getDay();

/** Null = the coach asks for no weekly check-in. A day that was just chosen never makes an earlier week late. */
export function weeklyOf(c: Guide["checkin"], sent: SettingsData["weeks"], today: string): Weekly | null {
  if (c?.day == null || !(c.day >= 0 && c.day <= 6)) return null;
  const last = addDays(today, -((weekday(today) - c.day + 7) % 7)), week = (due: string) => ({ day: c.day!, due, from: addDays(due, -7), to: addDays(due, -1), next: addDays(due, 7) });
  if (c.since && last < c.since) return { ...week(addDays(last, 7)), next: addDays(last, 7), state: "ahead" };
  const had = sent?.[last];
  return { ...week(last), state: had ? "done" : last === today ? "today" : "overdue", ...(had ? { at: had.at, note: had.note, topics: had.topics } : {}) };
}
export const NOTE_MAX = 600;
/** "Stress, travel: a wedding on Saturday". Nothing picked = the week went as planned. */
export const weekText = (w: { note?: string; topics?: Topic[] }) => [w.topics?.length ? topicsText({ topics: w.topics, at: 0 }) : w.note ? "" : "Went as planned", w.note].filter(Boolean).join(": ");
/** With this week in it; half a year stays. */
export function sendWeek(sent: SettingsData["weeks"], due: string, told: { topics: Topic[]; note: string }, at = new Date().toISOString()): NonNullable<SettingsData["weeks"]> {
  const text = told.note.trim().slice(0, NOTE_MAX), topics = TOPICS.map((t) => t.key).filter((k) => told.topics.includes(k));
  return Object.fromEntries(Object.entries({ ...sent, [due]: { at, ...(topics.length ? { topics } : {}), ...(text ? { note: text } : {}) } }).sort(([a], [b]) => a.localeCompare(b)).slice(-26));
}
