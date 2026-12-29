/**
 * A sweat test: weigh before and after training and add what was drunk. An estimate, not a
 * measurement: food, toilet visits and wet clothes move the scale too.
 */
export type Sweat = { change: number; loss: number; pct: number };
/** change in kg (positive = lighter), loss in litres, pct = change as part of the weight before. */
export function sweat(before: number | null, after: number | null, fluidMl: number | null): Sweat | null {
  if (before == null || after == null || fluidMl == null || !(before > 0) || !(after > 0) || fluidMl < 0) return null;
  const change = before - after;
  return { change, loss: change + fluidMl / 1000, pct: (change / before) * 100 };
}
/** Numbers that can't be right: more than 5 litres, or "sweating" less than nothing. */
export const oddSweat = (s: Sweat) => s.loss < -0.05 || s.loss > 5 || Math.abs(s.pct) > 6;
