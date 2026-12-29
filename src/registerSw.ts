/**
 * Register the PWA service worker (app-shell caching for offline use) and keep it fresh:
 * when a new worker takes control the page reloads once, so installed phones pick up the
 * latest deploy instead of serving a stale build. `ready` can hold that reload back while
 * someone is in the middle of something (also while they look something up in another app);
 * it happens as soon as they are done.
 */
export function registerSw(ready: () => boolean = () => true) {
  // Not on the dev server: there it would keep serving the previous code.
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Only reload for a REAL update (there was already a worker), never on the
    // very first install — and only once.
    if (!hadController || reloading) return;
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
