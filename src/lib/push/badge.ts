import { cantWait, subscribeDashboard } from "../data/athleteData";

/**
 * The 1 on the app's icon. Never a count, and only for what matters today (`cantWait`). While the app is closed the
 * service worker puts it there, with a notification that matters (public/sw.js); opening the app looks again.
 * iPhone: only on the home screen with notifications on. Android shows its own dot with a notification.
 */
type Badging = { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
let shown: boolean | null = null;

function show(on: boolean, again = false) {
  if (on === shown && !again) return;
  shown = on;
  const nav = navigator as Badging;
  void (on ? nav.setAppBadge?.(1) : nav.clearAppBadge?.())?.catch(() => {}); // not allowed on this phone: no badge then
}

/** Keeps the 1 right as long as this athlete is signed in. Without the Training module there is nothing to show. */
export function keepBadge(athleteId: string | null): () => void {
  if (!athleteId) { show(false, true); return () => {}; }
  const look = () => show(cantWait(athleteId) !== null), again = () => show(cantWait(athleteId) !== null, true);
  again();
  const off = subscribeDashboard(look);
  document.addEventListener("visibilitychange", again); // a new day, or a notification came in meanwhile
  return () => { off(); document.removeEventListener("visibilitychange", again); };
}
