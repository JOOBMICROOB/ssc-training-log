import { useEffect } from "react";
import { cascade, EASE_OUT, reducedMotion } from "../athlete/motion";

/**
 * The movement of the athlete app in the coach console. One observer looks at what React just changed and plays
 * the difference, before it is painted: pages and weeks come from the side they lie on, what is chosen in a row
 * glides to its place, windows settle and leave softly. No page or window has to know about it, nothing waits for it.
 */
const SHUT = ".cc-modal-scrim, .cc-wkd-shade, .cc-menu, .cc-menu-shade, .cc-athlete-menu, .cc-picker-backdrop";
const ROWS = ".cc-seg, .cc-subnav, .cc-chips, .cc-panes, .cc-copy-seg, .cc-db-filters, .cc-wkbar-list";
const OUT_MS = 200;

const isOn = (el: Element) => (el.getAttribute("aria-current") ?? el.getAttribute("aria-selected") ?? "false") !== "false";
const run = (el: Element, frames: Keyframe[], o: KeyframeAnimationOptions) => (typeof el.animate === "function" ? el.animate(frames, o) : null);

/** Where the open page lies: its place in the menu, then its place in the row under it. */
export function placeOf(top: number, under: number): number { return Math.max(0, top) * 10 + Math.max(0, under); }
function placeNow(): number {
  const at = (row: string) => [...(document.querySelector(row)?.children ?? [])].filter((b) => b.tagName === "BUTTON").findIndex(isOn);
  const bar = document.querySelector<HTMLElement>(".cc-tabbar");
  return placeOf(at(bar?.offsetParent !== null && bar ? ".cc-tabbar" : ".cc-bar .cc-seg"), at(".cc-subnav"));
}

/** The page itself only fades (what is fixed or sticky in it stays put); its parts move. */
function pageIn(page: Element, way: number) {
  run(page, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" });
  [...page.children].slice(0, 8).filter((el) => getComputedStyle(el).position !== "fixed").forEach((el, i) =>
    run(el, [{ transform: way ? `translateX(${28 * way}px)` : `translateY(${10 + i * 3}px)` }, { transform: "none" }], { duration: 400, delay: i * 22, easing: EASE_OUT, fill: "backwards" }));
}

function glide(from: HTMLElement, to: HTMLElement) {
  const x = from.offsetLeft - to.offsetLeft, y = from.offsetTop - to.offsetTop;
  if (!to.offsetWidth || (!x && !y)) return;
  const dot = getComputedStyle(to, "::before").content === "none"; // the row on top of the page has a dot under the word
  const first = dot ? `translateX(${x + (from.offsetWidth - to.offsetWidth) / 2}px)` : `translate(${x}px, ${y}px) scale(${from.offsetWidth / to.offsetWidth}, ${from.offsetHeight / to.offsetHeight})`;
  to.animate?.([{ transform: first }, { transform: "none" }], { duration: 440, easing: "cubic-bezier(.3,.9,.25,1)", pseudoElement: dot ? "::after" : "::before" });
}

/** A window that was just closed is put back for a moment, only as a picture, to leave the way it came. */
function leave(el: HTMLElement, parent: Element) {
  el.dataset.leaving = "";
  el.inert = true;
  el.setAttribute("aria-hidden", "true");
  el.style.pointerEvents = "none";
  parent.appendChild(el);
  const phone = getComputedStyle(el).position === "fixed" && !!document.querySelector<HTMLElement>(".cc-tabbar")?.offsetHeight;
  const box = el.matches(".cc-menu, .cc-athlete-menu") ? el : el.querySelector(".cc-modal, .cc-wkd"), o: KeyframeAnimationOptions = { duration: OUT_MS, easing: "cubic-bezier(.4,0,.9,.6)", fill: "forwards" };
  if (box) run(box, [{}, phone ? { transform: "translateY(100%)" } : { transform: "translateY(8px) scale(.98)", opacity: 0 }], o);
  if (box === el) { /* nothing around it */ }
  else if (!box || !phone) run(el, [{}, { opacity: 0 }], o);
  else { // the window slides away whole: only the dark and the blur around it fade
    run(el, [{}, { backgroundColor: "transparent" }], o);
    run(el, [{}, { opacity: 0 }], { ...o, pseudoElement: "::before" });
  }
  setTimeout(() => el.remove(), OUT_MS); // whatever happens, it never stays
}

export function useCoachMotion() {
  useEffect(() => {
    if (typeof MutationObserver !== "function") return;
    let place = placeNow();
    const look = new MutationObserver((all) => {
      if (reducedMotion()) return;
      const added: Element[] = [], gone: [HTMLElement, Element][] = [], rows = new Map<Element, { from?: HTMLElement; to?: HTMLElement; n: number }>();
      for (const m of all) {
        if (m.type === "attributes") {
          const el = m.target as HTMLElement, row = el.parentElement;
          if (!row?.matches(ROWS) || (m.oldValue ?? "false") !== "false" === isOn(el)) continue;
          const r = rows.get(row) ?? { n: 0 };
          r[isOn(el) ? "to" : "from"] = el; r.n++;
          rows.set(row, r);
          continue;
        }
        m.addedNodes.forEach((x) => { if (x instanceof Element && !(x as HTMLElement).dataset.leaving) added.push(x); });
        m.removedNodes.forEach((x) => { if (x instanceof HTMLElement && x.dataset.leaving === undefined && x.matches(SHUT) && m.target instanceof Element && m.target.isConnected) gone.push([x, m.target]); });
      }
      rows.forEach(({ from, to, n }, row) => {
        if (n !== 2 || !from || !to) return; // a choice that moved, not a filter that went on
        glide(from, to);
        if (!row.matches(".cc-wkbar-list")) return;
        const week = document.querySelector(".cc-wk-stack"), kids = [...row.children];
        if (week) run(week, [{ opacity: 0, transform: `translateX(${24 * Math.sign(kids.indexOf(to) - kids.indexOf(from))}px)` }, { opacity: 1, transform: "none" }], { duration: 340, easing: EASE_OUT });
      });
      const windows = added.filter((el) => el.isConnected && el.matches(".cc-modal-scrim, .cc-wkd-shade") && (el as HTMLElement).dataset.leaving === undefined);
      windows.forEach((el) => {
        if (gone.some(([x]) => x.matches(".cc-modal-scrim, .cc-wkd-shade"))) { el.classList.add("cc-next"); return; } // a next step: the page behind it stays as it is
        cascade(el.querySelector(".cc-modal, .cc-wkd"), 9, 60, 0);
      });
      if (!windows.length) gone.forEach(([el, parent]) => leave(el, parent));
      const page = added.map((el) => (el.matches(".cc-page") ? el : el.matches(".cc") ? el.querySelector(":scope > .cc-page") : null)).find((el) => el?.isConnected);
      if (!page) return;
      const now = placeNow(); // measures the page, so only when there is another one
      pageIn(page, Math.sign(now - place));
      place = now;
    });
    look.observe(document.body, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["aria-current", "aria-selected"] });
    return () => look.disconnect();
  }, []);
}
