const localIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * A meet stays on every calendar on the day itself and the day after; from then on
 * only the coach still finds it, under Archive. Nothing is deleted.
 */
export function meetIsOver(date: string, today = localIso()): boolean {
  const lastDay = new Date(`${date}T00:00:00`);
  lastDay.setDate(lastDay.getDate() + 1);
  return localIso(lastDay) < today;
}
