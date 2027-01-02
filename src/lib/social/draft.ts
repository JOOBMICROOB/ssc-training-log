import type { NewPost } from "./social";

/** What a coach is writing for Socials: a message, a set, a video, or some of these together. */
export type PostDraft = { text: string; /** the fields of the set are shown */ open: boolean; exercise: string; sets: string; reps: string; kg: string };
export const emptyDraft = (): PostDraft => ({ text: "", open: false, exercise: "", sets: "", reps: "", kg: "" });

const LIMIT = { sets: 50, reps: 500, kg: 1000 } as const, NAME = { sets: "Sets", reps: "Reps", kg: "Kg" } as const;
/** What goes to the database, a text when something isn't right, or null when there is nothing to post yet. */
export function draftPost(d: PostDraft, film: boolean, nameOf: (typed: string) => string): Omit<NewPost, "day"> | string | null {
  const n: Record<keyof typeof LIMIT, number | null> = { sets: null, reps: null, kg: null };
  const note = d.text.trim() || null, typed = d.exercise.trim();
  for (const k of ["sets", "reps", "kg"] as const) {
    const t = d[k].trim().replace(",", ".");
    if (!t) continue;
    const v = Number(t);
    if (!(v > 0 && v <= LIMIT[k]) || (k !== "kg" && !Number.isInteger(v))) return `${NAME[k]}: fill in ${k === "kg" ? "a number" : "a whole number"} up to ${LIMIT[k]}.`;
    n[k] = v;
  }
  if (!typed && (n.sets || n.reps || n.kg)) return "Fill in which exercise it is.";
  if (!typed && !note && !film) return null;
  return { exercise: typed ? nameOf(typed).slice(0, 80) : null, ...n, secs: null, rpe: null, pr: null, note };
}
