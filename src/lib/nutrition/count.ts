/**
 * How many of something (servings, times 100 g, tablespoons) on one ruler. The ruler is not even: 1 to 5 gets half of it, in
 * halves, because nearly everything is in there; 10 to 30 gets the last part in big steps, so a lot is still one move.
 */
export const STOPS: readonly (readonly [number, number])[] = [
  [0.25, 0], [0.5, 0.04], [1, 0.09],
  ...[1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((v, i) => [v, 0.09 + (i + 1) * 0.06125] as const),
  ...[6, 7, 8, 9, 10].map((v, i) => [v, 0.58 + (i + 1) * 0.04] as const),
  ...[12, 15, 20, 25, 30].map((v, i) => [v, 0.78 + (i + 1) * 0.044] as const),
];
export const NUMBERED = [1, 2, 3, 4, 5, 10, 20, 30];

/** Where a number stands on the ruler, 0 to 1; also for what lies between two lines (65 g of 100 g). */
export function placeOf(count: number): number {
  if (!(count > STOPS[0][0])) return 0;
  const i = STOPS.findIndex(([v]) => v >= count); if (i < 0) return 1;
  const [a, pa] = STOPS[i - 1], [b, pb] = STOPS[i];
  return pa + ((count - a) / (b - a)) * (pb - pa);
}
/** The nearest line to a place on the ruler, and how far the finger is from it in steps (−0.5 to 0.5). */
export function countAt(place: number): { count: number; off: number; gap: number } {
  let i = 0; STOPS.forEach(([, p], k) => { if (Math.abs(p - place) < Math.abs(STOPS[i][1] - place)) i = k; });
  const d = place - STOPS[i][1], next = STOPS[i + (d < 0 ? -1 : 1)], gap = next ? Math.abs(next[1] - STOPS[i][1]) : 0;
  return { count: STOPS[i][0], off: gap ? d / gap : 0, gap };
}
/** One tap on − or +. By 100 g a tap is 10 g, for the amounts between the lines; a serving goes by halves, above 5 by one. */
export function stepCount(count: number, way: 1 | -1, fine = false): number {
  const from = way < 0 ? count - 1e-6 : count, by = fine ? (from < 10 ? 0.1 : 0.5) : from < 1 ? 0.25 : from < 5 ? 0.5 : 1;
  const n = way > 0 ? Math.floor(count / by + 1e-6) + 1 : Math.ceil(count / by - 1e-6) - 1;
  return Math.max(fine ? 0.1 : 0.25, Math.round(n * by * 100) / 100);
}
export const countText = (n: number) => (n >= 100 ? String(Math.round(n)) : String(Math.round(n * 100) / 100).replace(".", ","));
