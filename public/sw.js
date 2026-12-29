/* SSC Training Log — service worker.
   App-shell caching so the app opens offline (add-to-homescreen PWA).

   IMPORTANT: bump CACHE on every meaningful change to this file. A changed
   sw.js is what makes the browser install a new worker, drop the old caches,
   and (with skipWaiting + clients.claim + the reload hook in main.tsx) pull the
   latest deploy onto installed phones instead of serving a stale build forever.

   Navigations + the app's HTML are network-first (a new deploy always wins);
   content-hashed assets are cache-first (immutable). Supabase is never cached. */
const CACHE = "ssc-shell-v142";
const SHELL = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

// The page plus the exact JS/CSS it was built with, stored together: an update
// either lands whole or not at all (then the previous version keeps working and
// the browser tries again later), also on a bad connection in the gym.
self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const page = await fetch("/index.html", { cache: "reload" });
    if (!page.ok) throw new Error("no page");
    const files = [...(await page.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
    const cache = await caches.open(CACHE);
    await cache.addAll([...SHELL, ...files]);
    await cache.put("/index.html", page);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});

// Web push: show the notification the coach sent (e.g. a new program).
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { /* plain text / empty */ }
  e.waitUntil(self.registration.showNotification(d.title || "SSC Training", {
    body: d.body || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: d.url || "/" },
    tag: d.tag || "ssc",
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      for (const c of cs) if ("focus" in c) return c.focus();
      return self.clients.openWindow(url);
    }),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Never cache Supabase (data/auth/realtime) — always network.
  if (url.hostname.endsWith(".supabase.co")) return;
  if (/^\/(auth|rest|functions|realtime)\/v1\//.test(url.pathname)) return; // the same, in the local sandbox

  // App navigations + HTML → network-first so a fresh deploy is picked up the
  // moment the phone is online; offline, the page that was stored with its files.
  if (req.mode === "navigate" || (url.origin === self.location.origin && url.pathname.endsWith(".html"))) {
    e.respondWith(fetch(req).catch(() => caches.match("/index.html")));
    return;
  }

  // Fonts: kept too, so the app looks the same offline.
  const font = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (url.origin !== self.location.origin && !font) return;

  // Content-hashed assets (JS/CSS/images/fonts) → cache-first; a new build has
  // new filenames, so this never serves stale code. A file that is gone comes
  // back as the page itself (see _redirects): never keep that.
  e.respondWith(
    caches.match(req).then((hit) =>
      hit ||
      (font ? fetch(req.url, { mode: "cors", credentials: "omit" }) : fetch(req)).then((res) => {
        const copy = res.clone();
        if (res.ok && !(res.headers.get("content-type") || "").includes("text/html")) caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }),
    ),
  );
});
