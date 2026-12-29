/**
 * Register the PWA service worker (app-shell caching for offline use) and keep it fresh:
 * when a new worker takes control the page reloads once, so installed phones pick up the
 * latest deploy instead of serving a stale build. `ready` can hold that reload back while
 * someone is in the middle of something (also while they look something up in another app);
 * it happens as soon as they are done.
 */
/** The JS and CSS this page was made with, and is every one of them still in the page that is stored now? */
export const sameBuild = (mine: string[], html: string) => mine.length > 0 && mine.every((f) => html.includes(f));
/**
 * A browser can install the very same version again (Chrome after weeks without a restart does it at every visit). Then
 * nothing is new, and reloading would go round in circles in every open tab.
 */
async function isNewer(): Promise<boolean> {
  try {
    // At this moment the previous version can still be stored next to the new one: look in all of them.
    const url = /^\/coach(\/|\.html|$)/.test(window.location.pathname) ? "/coach.html" : "/index.html";
    const pages = (await Promise.all((await caches.keys()).map(async (k) => (await caches.open(k)).match(url)))).filter((r): r is Response => !!r);
    if (!pages.length) return true;
    const mine = [...document.querySelectorAll<HTMLElement>('script[src^="/assets/"], link[rel="stylesheet"][href^="/assets/"]')].map((el) => el.getAttribute("src") ?? el.getAttribute("href") ?? "");
    return !(await Promise.all(pages.map((p) => p.text()))).every((html) => sameBuild(mine, html));
  } catch {
    return true;
  }
}

export function registerSw(ready: () => boolean = () => true) {
  // Not on the dev server: there it would keep serving the previous code.
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", async () => {
    // Only reload for a REAL update (there was already a worker), never on the
    // very first install — and only once.
    if (!hadController || reloading || !(await isNewer()) || reloading) return;
    reloading = true;
    const go = () => { if (!ready()) return false; window.location.reload(); return true; };
    if (go()) return;
    const wait = setInterval(() => { if (go()) clearInterval(wait); }, 1500);
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      reg.update().catch(() => {});
      // Re-check for a new build when the app is reopened / refocused.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") reg.update().catch(() => {});
      });
    }).catch(() => {
      /* SW registration is best-effort; the app still works without it */
    });
  });
}
