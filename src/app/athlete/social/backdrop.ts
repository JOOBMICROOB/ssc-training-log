/**
 * The photo behind the chat (Noa, 2 January 2027): the photos on white paper of "Today's session", another one at every visit.
 * Here they are the whole upright photo (public/assets/socials), made with exactly the blur of the one in public/assets/session:
 * it is in the pixels, never put a sharp one there.
 * `x` = which part stays when the screen is narrower than the photo, in %. `l` / `r` = the colour of its paper
 * left and right: on a computer the page is wider than the photo, and there the paper goes on in that colour.
 */
export const BACKDROPS: { n: number; x: number; l: string; r: string }[] = [
  { n: 13, x: 70, l: "#f6f6f6", r: "#f6f6f6" }, { n: 14, x: 78, l: "#f2f2f2", r: "#f2f2f2" },
  { n: 15, x: 30, l: "#f6f6f6", r: "#f6f6f6" }, { n: 16, x: 60, l: "#f6f6f6", r: "#f6f6f6" },
  { n: 17, x: 50, l: "#f9f9f9", r: "#f9f9f9" }, { n: 18, x: 50, l: "#f0f0f0", r: "#f0f0f0" },
  { n: 19, x: 50, l: "#dbdbda", r: "#efefef" }, { n: 20, x: 50, l: "#efefef", r: "#efefef" },
  { n: 21, x: 50, l: "#dcdcdc", r: "#efefef" }, { n: 22, x: 50, l: "#efefef", r: "#efefef" },
  { n: 24, x: 50, l: "#efefef", r: "#efefef" },
];

/** Another one than the last. */
export const otherThan = (last: number, rnd: () => number = Math.random) => { const c = BACKDROPS.filter((b) => b.n !== last); return c[Math.min(c.length - 1, Math.floor(rnd() * c.length))]; };

const upright = (n: number) => `/assets/socials/${n}.webp`;
let next = otherThan(0);
const fetched = new Set<number>();
/** Fetches the photo of the next visit, so that it slides in with the page. */
export function warmBackdrop(): void {
  const { n } = next;
  if (fetched.has(n) || typeof Image === "undefined") return;
  fetched.add(n);
  const img = new Image(); img.onerror = () => fetched.delete(n); img.src = upright(n);
}
/** The photo of this visit. */
export const backdrop = () => ({ ...next, src: upright(next.n) });
/** The visit is over: another one next time. */
export function turnBackdrop(): void { next = otherThan(next.n); warmBackdrop(); }
