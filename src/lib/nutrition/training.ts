import { blocksOf, classLimit, className, sorted, type TrainingBlock } from "./weight";
import { type DayInfo } from "./calc";
import type { AthleteData } from "./insights";
import { viewDashboard, hasProgramForDate, sessionOnDate } from "../data/athleteData";
import { localIso, meetAhead, meetDays } from "../data/meets";

/**
 * The one place where Nutrition looks at Training: weigh-ins, which days are training
 * days, the weight class and the next meet. It only reads. An athlete without the
 * Training module simply has no program here, and everything keeps working.
 */
export type TrainingSide = Pick<AthleteData, "weights" | "info" | "classLimit" | "className" | "meet"> & { startsOn: number; blocks: TrainingBlock[]; meetDates: { name: string; date: string }[] };

export function trainingSide(athleteId: string, today = localIso()): TrainingSide {
  const d = viewDashboard(athleteId);
  const meets = (d.competitions ?? []).filter((m) => d.optedInComps?.includes(m.id) && !m.monthOnly);
  const meetDay = new Set(meets.flatMap(meetDays)), known = new Map<string, DayInfo>();
  const next = meets.filter((m) => meetAhead(m, today)).sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    weights: sorted(d.bwEntries ?? []),
    info: (date) => {
      let i = known.get(date);
      if (!i) { i = { trains: hasProgramForDate(d, date) ? !sessionOnDate(d, date).rest : null, meet: meetDay.has(date) }; known.set(date, i); }
      return i;
    },
    classLimit: classLimit(d.athlete.goalClass), className: className(d.athlete.goalClass),
    meet: next ? { name: next.name, date: next.date } : null,
    meetDates: meets.map((m) => ({ name: m.name, date: m.date })),
    startsOn: d.weekStartsOn ?? 1, blocks: blocksOf(d.publishedWeeks),
  };
}
