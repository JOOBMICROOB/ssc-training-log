/**
 * The photo behind "Today's session": another one every time the athlete comes back to the
 * dashboard, all of them once in a random order before one returns.
 *
 * Privacy: these are real athletes at meets. Each file in public/assets/session is blurred evenly,
 * no more than needed: the larger the faces in it, the stronger (about 14% of the width of the
 * largest face), so that nobody can be recognised; they carry no metadata. That blur is in the
 * pixels. Never put a sharp face there and blur it with CSS: anyone could open the file.
 */
export const SESSION_PHOTOS = 12;
const KEY = "ssc.session.photo";

/** The photos still to come, the one on screen first. Never the same one twice in a row. */
export function nextPhotos(left: number[], rnd: () => number = Math.random): number[] {
  const shown = left[0], rest = left.slice(1).filter((n) => Number.isInteger(n) && n >= 1 && n <= SESSION_PHOTOS);
  if (rest.length) return rest;
  const all = Array.from({ length: SESSION_PHOTOS }, (_, i) => i + 1);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  if (all[0] === shown) all.push(all.shift()!);
  return all;
}

const file = (n: number) => `/assets/session/${String(n).padStart(2, "0")}.jpg`;
let left: number[] | null = null;

/** The dashboard opens: turn to the next photo, and fetch the one after it so that it is there at once. */
export function turnSessionPhoto(): string {
  if (!left) { try { const s: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); left = Array.isArray(s) ? s : []; } catch { left = []; } }
  left = nextPhotos(left);
  try { localStorage.setItem(KEY, JSON.stringify(left)); } catch { /* then it starts over next time */ }
  if (left.length > 1 && typeof Image === "function") { const src = file(left[1]); setTimeout(() => { new Image().src = src; }, 1200); }
  return file(left[0]);
}
