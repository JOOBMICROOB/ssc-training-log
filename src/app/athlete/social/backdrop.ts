/**
 * The photo behind the chat (Noa, 2 January 2027): the photos on white paper of "Today's session", another one at every visit.
 * Here they are the whole upright photo (public/assets/socials), made with exactly the blur of the one in public/assets/session:
 * it is in the pixels, never put a sharp one there. The console on a computer is wide and takes the lying one.
 * `x` = which part stays when the screen is narrower than the photo, in %.
 */
import { photoFile } from "../sessionPhoto";

export const BACKDROPS: { n: number; x: number }[] = [
  { n: 13, x: 70 }, { n: 14, x: 78 }, { n: 15, x: 30 }, { n: 16, x: 60 }, { n: 17, x: 50 }, { n: 18, x: 50 }, { n: 19, x: 50 },
  { n: 20, x: 50 }, { n: 21, x: 50 }, { n: 22, x: 50 }, { n: 24, x: 50 },
];
/** When the console has room for the lying photo: the line of the phone layout (usePhone). */
export const WIDE = "(min-width: 861px)";

/** Another one than the last. */
export const otherThan = (last: number, rnd: () => number = Math.random) => { const c = BACKDROPS.filter((b) => b.n !== last); return c[Math.min(c.length - 1, Math.floor(rnd() * c.length))]; };

const upright = (n: number) => `/assets/socials/${n}.webp`;
let next = otherThan(0);
const fetched = new Set<string>();
/** Fetches the photo of the next visit, so that it slides in with the page. */
export function warmBackdrop(boss = false): void {
  if (typeof Image === "undefined") return;
  const src = boss && matchMedia(WIDE).matches ? photoFile(next.n) : upright(next.n);
  if (fetched.has(src)) return;
  fetched.add(src);
  const img = new Image(); img.onerror = () => fetched.delete(src); img.src = src;
}
/** The photo of this visit. */
export const backdrop = () => ({ src: upright(next.n), wide: photoFile(next.n), x: next.x });
/** The visit is over: another one next time. */
export function turnBackdrop(boss = false): void { next = otherThan(next.n); warmBackdrop(boss); }
