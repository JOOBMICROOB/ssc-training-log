/**
 * One exercise, one name. Three things, all pure:
 *  - `nameKey`      are two names the same exercise? "Comp bench", "COMP BENCH PRESS" and
 *                   "competition benchpress" share one key. Used wherever names are matched,
 *                   so an athlete's history stays with the exercise however it was typed.
 *  - `resolveName`  what a coach typed → the way that exercise is written down (stored in CAPS).
 *  - `exName`       how a name is shown: "Comp Benchpress". Display only.
 */

/** Rows, flies, squats… on a bench: there "bench" is the furniture, not the lift. */
const ON_A_BENCH = /\b(ROWS?|FLY|FLYES?|FLIES|CURLS?|DIPS?|SQUATS?|RAISES?|PULL ?OVERS?|EXTENSIONS?|PULLS?|JUMPS?|STEP|SIT|CRUNCH(ES)?|THRUSTS?|SUPPORTED|ON|OFF|FROM|EACH)\b/;

/** The house spelling, word by word. Always CAPS, as names are stored. */
export function standardName(name: string): string {
  let n = name.toUpperCase().replace(/\s+/g, " ").trim()
    .replace(/\bCOMPETITION\b|\bCOMP\.(?=\s|$)/g, "COMP")
    .replace(/\bBENCH[- ]?PRESS(ES)?\b/g, "BENCHPRESS")
    .replace(/\bDEAD[- ]LIFT/g, "DEADLIFT")
    .replace(/\bDUM+B+EL+(S?)\b/g, "DUMBBELL$1");
  if (!n.includes("BENCHPRESS") && !ON_A_BENCH.test(n)) n = n.replace(/\bBENCH\b/, "BENCHPRESS");
  return n;
}

const SINGULAR: Record<string, string> = { ups: "up", abs: "ab", calve: "calf", calves: "calf", flies: "fly", flye: "fly", flyes: "fly" };
const one = (w: string) =>
  SINGULAR[w] ?? (w.length < 4 || !w.endsWith("s") ? w : /(ss|sh|ch|x)es$/.test(w) ? w.slice(0, -2) : /(ss|us|is)$/.test(w) ? w : w.slice(0, -1));

/** The same thing in other words; matched on whole, singular, lower-case words. */
const SAME: [RegExp, string][] = [
  [/\bromanian deadlift\b/g, "rdl"], [/\btouch and go\b/g, "tng"], [/\boverhead press\b/g, "ohp"],
  [/\bsafety (squat )?bar\b/g, "ssb"], [/\bdumbbell\b/g, "db"], [/\bbarbell\b/g, "bb"], [/\bkettlebell\b/g, "kb"],
  [/\bpaused\b/g, "pause"], [/\bmet\b/g, "with"], [/\b(\d) (?:ct|count)\b/g, "$1ct"],
  [/\b(leg|chest) press\b/g, "$1press"], [/\bhack squat\b/g, "hacksquat"], [/\bface pull\b/g, "facepull"],
  [/\b(pull|push|chin|sit|step) up\b/g, "$1up"], [/\b(pull|push) down\b/g, "$1down"], [/\bpress around\b/g, "pressaround"],
  [/\b(mid|close|wide) grip\b/g, "$1grip"], [/\bpull over\b/g, "pullover"],
];
const memo = new Map<string, string>();
/** Spelling, capitals, plurals, hyphens and word order don't count; every real word does. */
export function nameKey(name: string): string {
  let k = memo.get(name);
  if (k === undefined) {
    let s = standardName(name).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/(\d)[-/.](\d)[-/.](\d)(?:[-/.](\d))?/g, "$1$2$3$4")
      .replace(/[^\p{L}\d]+/gu, " ").trim().split(" ").map(one).join(" ");
    for (const [re, to] of SAME) s = s.replace(re, to);
    k = s.split(" ").sort().join(" ");
    if (memo.size > 5000) memo.clear();
    memo.set(name, k);
  }
  return k;
}
export const sameExercise = (a: string, b: string) => nameKey(a) === nameKey(b);

/** Real words that sit one letter from another real word: never "corrected". */
const REAL = new Set(["abductor", "adductor", "abduction", "adduction", "abductie", "adductie"]);
/** One letter wrong, missing, extra, or two swapped. */
function oneOff(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/**
 * What the coach typed, as it should be written down. An exercise from the database always
 * comes back under the database's name, also with one letter wrong in a word ("COMP DEADLFIT").
 * Anything new keeps its own words, in the house spelling.
 */
export function resolveName(typed: string, known: string[]): string {
  const mine = standardName(typed);
  if (!mine) return "";
  const find = (k: string) => known.find((n) => nameKey(n) === k);
  let hit = find(nameKey(typed));
  if (!hit) {
    const words = new Set(known.flatMap((n) => nameKey(n).split(" ")));
    const fixed = nameKey(typed).split(" ").map((w) => {
      if (w.length < 5 || words.has(w) || REAL.has(w)) return w;
      const near = [...words].filter((x) => x.length > 4 && oneOff(w, x));
      return near.length === 1 ? near[0] : w;
    });
    hit = find(fixed.sort().join(" "));
  }
  return hit ? standardName(hit) : mine;
}

const CAPS = new Set(["RPE", "AMRAP", "SBD", "EZ", "OHP", "RM", "FFE", "ISO", "TNG"]);
const SMALL = new Set(["OF", "WITH", "TO", "AND", "ON", "IN", "FOR", "THE", "MET", "PER", "OR", "FROM", "EN", "OP"]);
export function exName(name: string | undefined | null): string {
  let first = true;
  return standardName(name ?? "").replace(/\p{L}+/gu, (w, at: number, all: string) => {
    const start = first;
    first = false;
    if (w === "KG" || w === "CM") return w.toLowerCase();
    if (CAPS.has(w) || (w.length >= 2 && w.length <= 4 && !/[AEIOUYÀ-Ü]/.test(w))) return w;
    if (/\d/.test(all[at - 1] ?? "") && w.length === 1) return w.toLowerCase(); // "30s"
    return !start && SMALL.has(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase();
  });
}

/** Does this exercise answer the search? Finds "comp bench press" under "COMP BENCHPRESS" too. */
export function nameMatches(name: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q || name.toLowerCase().includes(q)) return true;
  const words = nameKey(name).split(" ");
  return nameKey(q).split(" ").every((w) => words.some((x) => x.startsWith(w)));
}
