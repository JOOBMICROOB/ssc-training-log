/**
 * The photo behind "Today's session": another one every day, the same for everyone.
 *
 * Privacy: these are real athletes at meets. The files in public/assets/session are
 * blurred in the pixels themselves (a face is about 3×3 samples) and carry no metadata.
 * Never put a sharp photo there and blur it with CSS: anyone could open the file.
 */
export const SESSION_PHOTOS = 11;

/** Changes at the athlete's own midnight, whatever the time zone or clock change. */
export function sessionPhoto(d = new Date()): string {
  const day = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  return `/assets/session/${String((day % SESSION_PHOTOS) + 1).padStart(2, "0")}.jpg`;
}
