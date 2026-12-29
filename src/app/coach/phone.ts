import { useEffect, useSyncExternalStore } from "react";

/** The console's phone layout. The same line is used in coach-phone.css: change both. */
export const PHONE = "(max-width: 860px), (max-width: 1000px) and (max-height: 500px)";
const has = typeof window !== "undefined" && typeof window.matchMedia === "function";
const mq = has ? window.matchMedia(PHONE) : null;
export const isPhone = () => !!mq?.matches;
/** True on a phone (or a window as narrow as one). A desktop never gets the extra markup. */
export const usePhone = () => useSyncExternalStore((cb) => { mq?.addEventListener("change", cb); return () => mq?.removeEventListener("change", cb); }, isPhone, () => false);

export const useOnline = () => useSyncExternalStore((cb) => { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; }, () => navigator.onLine, () => true);

/**
 * The on-screen keyboard lies over the page without making it smaller. Its height goes into
 * `--kb`, so a window from the bottom rises above it and the bottom bar steps aside.
 */
export function useKeyboardRoom() {
  useEffect(() => {
    const vv = window.visualViewport, root = document.documentElement;
    if (!vv) return;
    const fit = () => {
      const hidden = isPhone() && vv.scale < 1.05 ? window.innerHeight - vv.height - vv.offsetTop : 0;
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "");
      const kb = hidden > 120 && typing ? Math.round(hidden) : 0;
      root.style.setProperty("--kb", `${kb}px`);
      root.classList.toggle("cc-kb", kb > 0);
    };
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); document.addEventListener("focusout", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); document.removeEventListener("focusout", fit); root.style.removeProperty("--kb"); root.classList.remove("cc-kb"); };
  }, []);
}

/**
 * Many fields save when they are left. A computer leaves a field on every click; an iPhone keeps it
 * when a button is tapped, and the page can be gone before the field knew. So: leave it ourselves,
 * on a tap and when the coach goes to another app.
 */
export function useLeaveFields() {
  useEffect(() => {
    const field = () => { const el = document.activeElement; return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null; };
    const tap = (e: MouseEvent) => {
      const el = field(), on = e.target instanceof Element ? e.target : null;
      if (el && isPhone() && !e.defaultPrevented && on?.closest("button, a, summary, select") && !on.contains(el)) el.blur();
    };
    const away = () => { const el = field(); if (el?.value.trim() && isPhone() && document.visibilityState === "hidden") el.blur(); };
    window.addEventListener("mousedown", tap); document.addEventListener("visibilitychange", away);
    return () => { window.removeEventListener("mousedown", tap); document.removeEventListener("visibilitychange", away); };
  }, []);
}

// ---- on the home screen ----
type InstallEvent = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: string }> };
type Win = Window & { sscInstall?: InstallEvent };
/** Opened from the home screen, so there is nothing left to install. */
export const isInstalled = () => has && (window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/** Android's own installation, when the browser offers it (caught early, in coach.html). */
export const useInstallOffer = () => useSyncExternalStore((cb) => { window.addEventListener("ssc-install", cb); return () => window.removeEventListener("ssc-install", cb); }, () => (window as Win).sscInstall, () => undefined);
export async function install(offer: InstallEvent) {
  await offer.prompt();
  await offer.userChoice.catch(() => null);
  (window as Win).sscInstall = undefined; // an offer works once
  window.dispatchEvent(new Event("ssc-install"));
}
