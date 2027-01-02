/** A meet on the shared calendar (coach-managed; every athlete sees it). */
import { LOCALE, T } from "../i18n";
export type Meet = {
  id: string;
  name: string;
  date: string; // first day
  end?: string; // last day, when it runs longer
  dateLabel?: string; // shown instead of the dates while they aren't final ("26 or 27 June 2027")
  monthOnly?: boolean; // only the month is known: no day is marked, nothing counts down
  location: string;
  level: "national" | "international";
  events?: string; // "Classic powerlifting"
  note?: string; // entry requirements
  going: number;
};
type Dated = Pick<Meet, "date" | "end" | "dateLabel" | "monthOnly">;

export const localIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const at = (iso: string) => new Date(`${iso}T00:00:00`);
const lastDayOf = (m: string | Dated) => (typeof m === "string" ? m : m.end && m.end > m.date ? m.end : m.date);

/**
 * A meet stays on every calendar until the day after its last day; from then on
 * only the coach still finds it, under Archive. Nothing is deleted.
 */
export function meetIsOver(m: string | Dated, today = localIso()): boolean {
  const last = at(lastDayOf(m));
  last.setDate(last.getDate() + 1);
  return localIso(last) < today;
}
/** Still to come or going on right now (yesterday's meet is not). */
export const meetAhead = (m: Dated, today = localIso()) => lastDayOf(m) >= today;

/** Every day to mark on a calendar — none while only the month is known. */
export function meetDays(m: Dated): string[] {
  if (m.monthOnly) return [];
  const out: string[] = [];
  const last = lastDayOf(m);
  for (const d = at(m.date); localIso(d) <= last && out.length < 31; d.setDate(d.getDate() + 1)) out.push(localIso(d));
  return out;
}

/** "22 May 2027", "3–4 April 2027", "30 April – 9 May 2027", or the coach's own words. */
export function meetWhen(m: Dated): string {
  if (m.dateLabel) return m.dateLabel;
  const a = at(m.date);
  const month = (d: Date) => d.toLocaleDateString(LOCALE, { month: "long" });
  if (m.monthOnly) return T`${month(a)} ${a.getFullYear()}, date TBD`;
  const b = at(lastDayOf(m));
  const tail = `${b.getDate()} ${month(b)} ${b.getFullYear()}`;
  if (localIso(a) === localIso(b)) return tail;
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${tail}` : `${a.getDate()} ${month(a)} – ${tail}`;
}

/** "9 weeks out", "this week", "on now"; empty while the day isn't known. */
export function meetCountdown(m: Dated, today = localIso()): string {
  if (m.monthOnly) return "";
  if (!meetAhead(m, today)) return T("just finished");
  const days = Math.round((at(m.date).getTime() - at(today).getTime()) / 864e5);
  if (days <= 0) return days === 0 && lastDayOf(m) === today ? T("today") : T("on now");
  const w = Math.round(days / 7);
  return days < 7 ? (days === 1 ? T("tomorrow") : T`in ${days} days`) : w === 1 ? T("1 week out") : T`${w} weeks out`;
}

/**
 * Put a season's meets on the shared calendar once: whatever is already there (also
 * what the coach changed or added) stays exactly as it is.
 */
export function addSeason(current: Meet[], season: Meet[]): Meet[] {
  const ids = new Set(current.map((m) => m.id));
  const same = new Set(current.map((m) => `${m.name.trim().toLowerCase()} ${m.date}`));
  return [...current, ...season.filter((m) => !ids.has(m.id) && !same.has(`${m.name.trim().toLowerCase()} ${m.date}`))];
}

const ALL = "Classic and equipped, powerlifting and bench press";
const MINIMUMS = "Minimums met in the 12 months before the registration date, plus the 14 best registered per weight class";
const nat = (id: string, name: string, date: string, end: string | undefined, location: string, events: string | undefined, note: string, extra: Partial<Meet> = {}): Meet =>
  ({ id: `${id}-27`, name, date, ...(end ? { end } : {}), location, level: "national", ...(events ? { events } : {}), note, going: 0, ...extra });
const int = (id: string, name: string, date: string, end: string | undefined, location: string, events: string, extra: Partial<Meet> = {}): Meet =>
  ({ id: `${id}-27`, name, date, ...(end ? { end } : {}), location, level: "international", events, going: 0, ...extra });

/**
 * The 2027 season. Names are the federations' own (VPF, EPF, IPF): never translate or
 * shorten them. National: the Belgian calendar. International: only the open and
 * junior championships a Belgian lifter can go to, bench press only worlds and
 * Europeans — no courses, masters-only, university or other continents' meets.
 */
export const CALENDAR_2027: Meet[] = [
  nat("kwal-1", "Kwalificatiewedstrijd 1", "2027-02-27", "2027-02-28", "Endgame Functional Fitness (Lochristi)", ALL, "No entry requirements"),
  nat("bk-jun", "BK Junioren", "2027-04-03", "2027-04-04", "TBD (organised by LFPH)", "Classic powerlifting", MINIMUMS),
  nat("kwal-2", "Kwalificatiewedstrijd 2", "2027-05-22", undefined, "BOLD Gym (Sankt Vith)", ALL, "No entry requirements"),
  nat("bk-subjun-masters", "BK Subjunioren & Masters", "2027-06-05", undefined, "TBD (organised by VPF)", "Classic powerlifting", "Sub-juniors: minimums met in the 12 months before the registration date. Masters: 1 meet in those 12 months. Plus the 14 best registered per weight class"),
  nat("team-cup", "National Team Cup", "2027-06-26", "2027-06-27", "TBD (organised by LFPH)", undefined, "TBD", { dateLabel: "26 or 27 June 2027" }),
  nat("vk", "VK Subjunioren, Junioren, Open & Masters", "2027-08-14", "2027-08-15", "TBD", ALL, "1 meet in the 24 months before the registration date"),
  nat("kwal-3", "Kwalificatiewedstrijd 3", "2027-10-09", "2027-10-10", "TBD", ALL, "No entry requirements"),
  nat("bk-open", "BK Open", "2027-10-23", "2027-10-24", "TBD (organised by VPF)", "Classic powerlifting", MINIMUMS),
  nat("strength-tournament", "Strength Tournament", "2027-11-01", "2027-11-30", "TBD", "Classic and equipped powerlifting", "BK Open minimums met in the 12 months before the registration date. Unlike other internationals, two recent meets are not needed", { monthOnly: true }),
  nat("bk-equipped", "BK Equipped", "2027-12-05", undefined, "TBD (organised by VPF)", "Equipped powerlifting", MINIMUMS),
  nat("bk-bench", "BK Bench", "2027-12-05", undefined, "TBD (organised by VPF)", "Classic and equipped bench press", MINIMUMS),

  int("ek-open", "European Open Classic Powerlifting Championships", "2027-03-08", "2027-03-14", "Malmö, Sweden", "Classic powerlifting"),
  int("ek-equipped", "European Sub-Junior, Junior, Open & Masters Equipped Powerlifting Championships", "2027-04-30", "2027-05-09", "Haugesund, Norway", "Equipped powerlifting"),
  int("wk-bench", "World Classic & Equipped Bench Press Championship", "2027-05-13", "2027-05-23", "Istanbul, Turkiye", "Classic and equipped bench press"),
  int("wk-open", "World Classic Open Powerlifting Championships", "2027-06-04", "2027-06-12", "Sun City, South Africa", "Classic powerlifting"),
  int("european-cup", "European Classic & Equipped Powerlifting Cup", "2027-08-26", "2027-08-29", "Merignac, France", "Classic and equipped powerlifting"),
  int("wk-jun", "World Classic Sub-Junior & Junior Powerlifting Championships", "2027-09-02", "2027-09-11", "Druskininkai, Lithuania", "Classic powerlifting"),
  int("ek-bench", "European Sub-Junior, Junior, Open, Masters, and SOI Equipped and Classic Bench Press Championships", "2027-09-18", "2027-09-26", "Batumi, Georgia", "Classic and equipped bench press"),
  int("wk-equipped", "World Sub-Junior & Junior & Open Equipped Powerlifting Championships", "2027-11-04", "2027-11-13", "Kitakyushu, Japan", "Equipped powerlifting"),
  int("sheffield", "SBD Sheffield - Classic Powerlifting", "2027-11-20", undefined, "Sheffield, United Kingdom", "Classic powerlifting", { dateLabel: "20 November 2027, to be confirmed" }),
  int("ek-jun", "European Junior Classic Powerlifting Championships", "2027-12-06", "2027-12-12", "Druskininkai, Lithuania", "Classic powerlifting"),
];

/** Names an earlier version gave these meets; a calendar that already has them gets the official one. */
const EARLIER_NAMES: Record<string, string> = {
  "ek-open-27": "EK Open Classic", "ek-equipped-27": "EK Equipped, all ages", "wk-bench-27": "WK Bench Classic & Equipped", "wk-open-27": "WK Open Classic",
  "european-cup-27": "European Cup Classic & Equipped", "wk-jun-27": "WK Subjunioren & Junioren Classic", "ek-bench-27": "EK Bench Classic & Equipped",
  "wk-equipped-27": "WK Equipped Subjunioren, Junioren & Open", "sheffield-27": "SBD Sheffield", "ek-jun-27": "EK Junioren Classic",
};
/** The same list when nothing has to change. A name the coach typed is never touched. */
export function officialNames(list: Meet[]): Meet[] {
  let changed = false;
  const out = list.map((m) => {
    const official = EARLIER_NAMES[m.id] === m.name && CALENDAR_2027.find((x) => x.id === m.id)?.name;
    if (!official) return m;
    changed = true;
    return { ...m, name: official };
  });
  return changed ? out : list;
}
