import type { Session } from "../program/program";

/**
 * Which muscle groups a session trained, and with how many sets, for the share card.
 * Keyword-based (primary movers only): a cue, not an anatomy lesson, so an unknown
 * exercise just adds nothing.
 */

export type Region =
  // front
  | "delts" | "chest" | "biceps" | "forearms" | "abs" | "quads"
  // back — the lats span the whole back (no separate lower-back region); lower-back
  // work lights the lats + glutes, since those almost always fire together.
  | "traps" | "lats" | "triceps" | "glutes" | "hams" | "calves";

// Primary movers per main lift (used first, before name keywords refine).
const LIFT_MUSCLES: Record<"squat" | "bench" | "deadlift", Region[]> = {
  squat: ["quads", "glutes", "hams", "calves"], // whole legs
  bench: ["chest", "triceps", "biceps", "delts"], // chest + arms
  deadlift: ["quads", "hams", "glutes", "calves", "lats", "traps"], // legs + back
};

// Name keyword → regions, for accessories (and to enrich the main lifts).
const NAME_RULES: [RegExp, Region[]][] = [
  [/\bdead(?! ?bug)|block pull|rack pull|rdl|romanian|good ?morning|stiff|back ?ext|hyperext|reverse hyper|45.?degree/i, ["hams", "glutes", "lats"]],
  [/\bleg curl|ham(?!mer)|nordic/i, ["hams"]],
  [/hip thrust|glute/i, ["glutes"]],
  [/\bleg ext|\bquad/i, ["quads"]],
  [/\bsquat|lunge|split squat|leg press|hack|belt squat|step.?up|pistol|sissy/i, ["quads", "glutes"]],
  [/^(?!.*(\brow|reverse|rear)).*(\bbench|larsen|spoto|floor press|chest|fly|flies|pec|pressaround)/i, ["chest", "triceps", "delts"]],
  [/\bdip|push.?up/i, ["chest", "triceps"]],
  [/\bohp|overhead|shoulder press|arnold|military|db press|dumbell press|dumbbell press/i, ["delts", "triceps"]],
  [/\blateral|side raise/i, ["delts"]],
  [/upright row|rear delt|reverse (fly|pec)|face pull/i, ["delts", "traps"]],
  [/\btricep|pushdown|skull|jm press|kickback/i, ["triceps"]],
  [/\brow|pulldown|pull.?up|\bchin|lat pull/i, ["lats", "traps", "biceps"]],
  [/^(?!.*(\bleg|ham(?!mer)|nordic)).*\bcurl/i, ["biceps", "forearms"]],
  [/\bcalf|calve/i, ["calves"]],
  [/\bab |abs|dead ?bug|crunch|plank|rollout|copenhagen|hanging|leg raise|woodchop/i, ["abs"]],
  [/\bforearm|grip|wrist/i, ["forearms"]],
  [/\badduct/i, ["quads"]],
  [/\babduct/i, ["glutes"]],
];

/** The regions in the words an athlete uses. */
const GROUPS: [string, Region[]][] = [
  ["Legs", ["quads", "hams", "calves"]], ["Glutes", ["glutes"]], ["Back", ["lats", "traps"]], ["Chest", ["chest"]],
  ["Shoulders", ["delts"]], ["Arms", ["biceps", "triceps", "forearms"]], ["Core", ["abs"]],
];

export type MuscleSets = { group: string; sets: number };

const loggedSets = (ex: Session["exercises"][number]) => ex.sets.filter((s) => (s.weightKg != null && !s.failed && !s.prefill) || s.done).length;
function regionsOf(ex: Session["exercises"][number]): Set<Region> {
  const hit = new Set<Region>(ex.mainLift ? LIFT_MUSCLES[ex.mainLift] : []), n = ` ${ex.name.toLowerCase()} `;
  for (const [re, regions] of NAME_RULES) if (re.test(n)) regions.forEach((m) => hit.add(m));
  return hit;
}

/** Every region the session trained, for the drawing. */
export const trainedRegions = (session: Session): Region[] => [...new Set(session.exercises.filter(loggedSets).flatMap((ex) => [...regionsOf(ex)]))];

/** The groups with their logged sets, most sets first. */
export function muscleSets(session: Session): MuscleSets[] {
  const count = new Map<string, number>();
  for (const ex of session.exercises) {
    const sets = loggedSets(ex), hit = regionsOf(ex);
    if (sets) for (const [group, regions] of GROUPS) if (regions.some((x) => hit.has(x))) count.set(group, (count.get(group) ?? 0) + sets);
  }
  return [...count].map(([group, sets]) => ({ group, sets })).sort((a, b) => b.sets - a.sets);
}
