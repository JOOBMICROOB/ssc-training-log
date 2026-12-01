/**
 * RPE → %1RM (reps 1–12, RPE 6–10) for the builder's "suggested load" helper.
 *
 * Rows 6.5–10 are the coach's chart as given. That chart follows one rule — one RPE
 * lower equals one more rep (8 @ 1 rep = 10 @ 3 reps = 92.2%) — so RPE 6 is that
 * rule applied (6 @ r = 7 @ r+1); only 6 @ 12 lies past the chart and is extended
 * by its last step. (The second chart agrees within ~1% up to 8 reps; at 9–10 reps
 * it would make RPE 6 heavier than RPE 6.5, so it isn't used there.)
 */
const CHART: Record<string, number[]> = {
  "10": [100.0, 95.5, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0],
  "9.5": [97.8, 93.9, 90.7, 87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7],
  "9": [95.5, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0, 65.3],
  "8.5": [93.9, 90.7, 87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64.0],
  "8": [92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0, 65.3, 62.6],
  "7.5": [90.7, 87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64.0, 61.3],
  "7": [89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0, 65.3, 62.6, 59.9],
  "6.5": [87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64.0, 61.3, 58.6],
  "6": [86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0, 65.3, 62.6, 59.9, 57.3],
};

/** % of 1RM for `reps` at `rpe` (RPE between chart rows is interpolated). null if off the chart. */
export function rpePercent(reps: number, rpe: number): number | null {
  if (!Number.isInteger(reps) || reps < 1 || reps > 12 || !isFinite(rpe) || rpe < 6 || rpe > 10) return null;
  const lo = Math.floor(rpe * 2) / 2;
  const hi = Math.ceil(rpe * 2) / 2;
  const at = (r: number) => CHART[String(r)][reps - 1];
  if (lo === hi) return at(lo);
  return at(lo) + ((at(hi) - at(lo)) * (rpe - lo)) / (hi - lo);
}

/** A prescribed number or range ("8", "7-8", "7,5–8,5") → its midpoint. */
export function midOf(s: string): number {
  const nums = (String(s ?? "").replace(/,/g, ".").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (!nums.length) return NaN;
  return nums.length === 1 ? nums[0] : (nums[0] + nums[nums.length - 1]) / 2;
}

const round2p5 = (kg: number) => Math.round(kg / 2.5) * 2.5;
const fmt = (kg: number) => String(kg).replace(".", ",");

export type RpeLoad = { reps: number; rpe: number; pct: number; low: number; high: number; text: string };

/**
 * Suggested load range for reps × RPE off a 1RM: the chart's % of the 1RM, then
 * −4% / +4% around it, each end rounded to 2.5 kg ("110-117,5"). A rep range uses
 * its middle (8-10 → 9), an RPE range its middle (7-8 → 7.5).
 */
export function rpeLoadRange(oneRm: number, repsText: string, rpeText: string): RpeLoad | null {
  const reps = Math.round(midOf(repsText));
  const rpe = midOf(rpeText);
  const pct = rpePercent(reps, rpe);
  if (!oneRm || oneRm <= 0 || pct == null) return null;
  const kg = (oneRm * pct) / 100;
  const low = round2p5(kg * 0.96);
  const high = round2p5(kg * 1.04);
  return { reps, rpe, pct, low, high, text: low === high ? fmt(low) : `${fmt(low)}-${fmt(high)}` };
}
