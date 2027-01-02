import { countsForLift, inferLift, nameInLiftFamily } from "../program/deriveRecords";
import { setLogged, setNotDone, setReps, type LoggedSet, type SessionExercise } from "../program/program";
import { nameKey } from "../program/exerciseNames";
import { repMaxRows, type ExBest } from "../data/athleteData";
import type { MainLift } from "../program/program";

/** What a set says on Socials. `pr`: "top" = heavier than ever on this exercise, "reps" = heavier than ever for this many reps. */
export type SharedSet = { key: string; n: number; kg: number | null; reps: number | null; secs: number | null; rpe: number | null };
export type Pr = "top" | "reps" | null;

const num = (s: unknown) => { const v = parseFloat(String(s ?? "").replace(",", ".")); return isFinite(v) && v > 0 ? v : null; };

/** The sets of an exercise that can be shared: really done, not failed. */
export function shareable(ex: Pick<SessionExercise, "sets">): SharedSet[] {
  return ex.sets.flatMap((st: LoggedSet, i) => {
    if (!setLogged(st) || setNotDone(st) || st.failed || (st.amrap && st.repsDone == null)) return [];
    const reps = st.timed ? NaN : setReps(st);
    const kg = st.weightKg != null && !st.prefill ? st.weightKg : st.amrap ? num(st.targetLoad) : null; // an AMRAP is logged in reps, its load is the coach's
    const secs = st.timed ? st.heldSeconds ?? (/^\d+$/.test(String(st.holdSeconds ?? "").trim()) ? +st.holdSeconds! : null) : null;
    return [{ key: st.key, n: i + 1, kg, reps: reps > 0 ? reps : null, secs, rpe: st.rpe ?? null }];
  });
}

/**
 * Was it a record? `was` = the bests from before this set (`exerciseBests` with `before`). The first time an exercise is done is
 * never one. The lift itself (not a variation) also has to beat every variation and the number the coach once filled in, like on Home.
 */
export function prOf(ex: { name: string; mainLift: MainLift | null; competition?: boolean }, set: Pick<SharedSet, "kg" | "reps">, was: Map<string, ExBest>, start: (l: MainLift) => number): Pr {
  const { kg, reps } = set, own = was.get(nameKey(ex.name));
  if (!kg || !reps) return null;
  const lift = ex.mainLift ?? inferLift(ex.name), itself = !!lift && countsForLift(ex, lift) && (ex.competition === true || inferLift(ex.name) === lift);
  let top = own?.maxLoad ?? 0;
  if (itself) { top = Math.max(top, start(lift!)); for (const [name, b] of was) if (b.mainLift === lift && nameInLiftFamily(name, lift!)) top = Math.max(top, b.maxLoad); }
  if (top <= 0) return null;
  if (kg > top) return "top";
  const before = reps > 1 ? repMaxRows(own, reps)[reps - 1]?.kg : null;
  return before != null && kg > before ? "reps" : null;
}
/** "PR", "5RM PR" */
export const prText = (pr: Pr | undefined, reps: number | null) => (pr === "top" ? "PR" : pr === "reps" && reps ? `${reps}RM PR` : "");
