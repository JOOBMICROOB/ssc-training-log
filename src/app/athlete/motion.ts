import { appRect } from "./upright";

/**
 * Small, tactile motion for the athlete app.
 *
 * Everything here animates `transform` and `opacity` only, so it runs on the
 * compositor (no layout or paint per frame) and stays smooth on older phones. Screens
 * are plain HTML that gets replaced on every update, so instead of CSS transitions
 * between states we compare the DOM before and after a repaint and play the
 * difference (`repaint`): items slide to their new place, the progress bar moves on
 * from where it was, a set that just got logged pops its tick.
 *
 * Data is never held back for an animation: the new state is in the DOM first.
 */

export const EASE_OUT = "cubic-bezier(.22,1,.36,1)";
const EASE_SPRING = "cubic-bezier(.34,1.56,.64,1)"; // small overshoot
const SHEET_OUT_MS = 240; // the same as n-down in look.css

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function play(el: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) {
  if (reducedMotion() || typeof el.animate !== "function") return;
  el.animate(frames, opts);
}

// iOS Safari only applies :active (the press effect) when a touch listener exists.
let pressReady = false;
export function enablePressFeedback() {
  if (pressReady) return;
  pressReady = true;
  document.addEventListener("touchstart", () => {}, { passive: true });
  document.addEventListener("click", glide, true);
}

/**
 * What is chosen in a row (Squat / Bench / Deadlift, a day of the week) glides to its new
 * place. Works for every such row: it looks where the dark patch is before the tap is handled
 * and where it is right after, also when the page was written again in between.
 */
function glide(e: Event) {
  const b = (e.target as Element | null)?.closest?.(".n-seg button, .n-days button:not(.wk)"), row = b?.parentElement;
  const from = row?.querySelector(":scope > .on");
  if (!b || !row || !from || from === b || reducedMotion()) return;
  const kind = row.classList.contains("n-seg") ? ".n-seg" : ".n-days", many = row.children.length, was = appRect(from), at = appRect(row);
  requestAnimationFrame(() => {
    const now = row.isConnected ? row : [...document.querySelectorAll(kind)].find((r) => {
      const p = appRect(r);
      return r.children.length === many && Math.abs(p.left - at.left) < 4 && Math.abs(p.top - at.top) < 40;
    });
    const to = now?.querySelector(":scope > .on");
    if (!to || to === from || typeof to.animate !== "function") return;
    const is = appRect(to);
    to.animate([{ transform: `translateX(${was.left - is.left}px) scaleX(${was.width / is.width})` }, { transform: "none" }], { duration: 480, easing: "cubic-bezier(.3,.9,.25,1)", pseudoElement: "::before" });
  });
}

/**
 * The bottom menu gets smaller while the page (`pages`) really runs, and is back as soon as it slows down: a phone keeps
 * rolling for seconds after a flick, and all that time small felt slow. Between the two speeds nothing changes, so it never flickers.
 */
export function shrinkOnScroll(nav: HTMLElement, pages?: string): () => void {
  const FAST = 0.5, SLOW = 0.42; // pixels per millisecond
  let last: { y: number; at: number } | null = null, speed = 0, timer = 0;
  const rest = () => { last = null; speed = 0; nav.classList.remove("small"); };
  const on = (e: Event) => {
    const el = e.target;
    if (pages ? !(el instanceof Element && el.matches(pages) && nav.parentElement?.contains(el) && !el.closest(".n-ghost")) : el !== document) return;
    const y = el instanceof Element ? el.scrollTop : window.scrollY, at = performance.now();
    if (last) speed = (speed + Math.abs(y - last.y) / Math.max(8, at - last.at)) / 2;
    last = { y, at };
    if (speed > FAST && !reducedMotion()) nav.classList.add("small"); else if (speed < SLOW) nav.classList.remove("small");
    clearTimeout(timer);
    timer = window.setTimeout(rest, 80);
  };
  document.addEventListener("scroll", on, { capture: true, passive: true });
  return () => { document.removeEventListener("scroll", on, true); clearTimeout(timer); };
}

// --- sheets ---------------------------------------------------------------------

/** Show a `.n-shade` popup; its sheet slides up (CSS animation). */
export function openSheet(root: HTMLElement) {
  const fresh = root.style.display !== "flex" || root.classList.contains("closing");
  root.classList.remove("closing", "still");
  root.style.display = "flex";
  if (fresh) riseIn(root);
}

/** What is in a popup settles with it: all by the same small bit, so nothing slides over its neighbour or out of the sheet. */
export const riseIn = (root: Element | null) => cascade(root?.querySelector(".n-sheet"), 9, 90, 0);

/** Slide a popup out, then hide it (or remove it from the page). */
export function closeSheet(root: HTMLElement, remove = false) {
  if (root.classList.contains("closing")) return;
  // A closing popup no longer counts as "a popup is open".
  if (remove) delete root.dataset.sscPopup;
  const done = () => {
    if (remove) { root.remove(); return; }
    if (!root.classList.contains("closing")) return; // opened again meanwhile
    root.classList.remove("closing");
    root.style.display = "none";
  };
  root.classList.add("closing");
  if (reducedMotion()) done();
  else setTimeout(done, SHEET_OUT_MS);
}

/** Replace a popup's contents; one that is already open keeps its place and doesn't slide in again. */
export function fillSheet(root: HTMLElement, html: string) {
  if (root.isConnected && root.style.display !== "none") root.classList.add("still");
  const at = root.querySelector(".n-sheet")?.scrollTop ?? 0;
  root.innerHTML = html;
  const sheet = root.querySelector(".n-sheet");
  if (sheet && at) sheet.scrollTop = at;
}

// --- screens --------------------------------------------------------------------

let heading = 0; // where the last page went: 1 = on to the right, -1 = back to the left

/**
 * Call right before another page is shown in `stage`: a copy of the old one slides away and
 * fades while `screenIn` brings the new one from the other side. Only a picture: it can't be
 * tapped, holds no ids, and the new page never waits for it.
 */
export function pageOut(stage: Element | null | undefined, way: number) {
  heading = Math.sign(way);
  const old = stage?.querySelector<HTMLElement>(".n-host > .n");
  if (!stage || !old || !heading || reducedMotion() || typeof old.animate !== "function") return;
  stage.querySelectorAll(".n-ghost").forEach((g) => g.remove());
  const ghost = old.cloneNode(true) as HTMLElement;
  ghost.classList.add("n-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  const fields = old.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  ghost.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea").forEach((f, i) => { f.value = fields[i].value; });
  ghost.removeAttribute("id");
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  stage.appendChild(ghost);
  const at = old.querySelector(".n-view")?.scrollTop ?? 0, view = ghost.querySelector(".n-view");
  if (view) view.scrollTop = at;
  const gone = ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-28 * heading}px)` }], { duration: 110, easing: "ease-out", fill: "forwards" });
  gone.onfinish = gone.oncancel = () => ghost.remove();
  setTimeout(() => ghost.remove(), 400); // whatever happens, it never stays
}

/** What stands in `box` rises into place one after the other, as if it is laid down piece by piece. */
export function cascade(box: Element | null | undefined, far = 18, wait = 0, more = 5) {
  if (!box || reducedMotion()) return;
  while (box.children.length === 1) box = box.children[0];
  [...box.children].slice(1, 9).forEach((el, i) =>
    play(el, [{ transform: `translateY(${far + i * more}px)` }, { transform: "none" }], { duration: 440, delay: wait + i * 26, easing: EASE_OUT, fill: "backwards" }));
}

/** The menu's lamp arrives: the icon under it hops up, the light goes on again. */
export function hop(ic: Element | null, light: Element | null) {
  if (ic) play(ic, [{ transform: "none" }, { transform: "translateY(-2px) scale(1.05)", offset: 0.4 }, { transform: "none" }], { duration: 420, delay: 90, easing: "ease-in-out" });
  if (light) play(light, [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, {}], { duration: 700, easing: "ease-out" });
}

/** A new screen eases in, from the side it lies on (see `pageOut`). */
/** `calm`: only the page itself, for a long list that opens at its end. */
export function screenIn(el: Element, calm = false) {
  const from = heading ? `translateX(${40 * heading}px)` : "translateY(10px)", late = heading ? 60 : 0; // first the old one goes: never two texts through each other
  setTimeout(() => { heading = 0; }, 0); // not right away: on the test server React starts a page twice, and both must go the same way
  play(el, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: 360, delay: late, easing: EASE_OUT, fill: "backwards" });
  if (!calm) cascade(el, 14, late);
  const dock = el.parentElement?.querySelector(":scope > .n-dock");
  if (dock) play(dock, [{ transform: "translateY(40px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 360, delay: late, easing: EASE_OUT, fill: "backwards" });
}

/** Pop an element that just changed for the better. */
export function pop(el: Element, from = 0.5) {
  play(el, [{ transform: `scale(${from})` }, { transform: "scale(1)" }], { duration: 300, easing: EASE_SPRING });
}

/** Coloured pieces thrown from the middle of `el`; each says where it goes and how it falls. */
function pieces(el: Element | null, count: number, ms: number, way: (i: number) => { x: number; y: number; fall: number; turn: number; late?: number }) {
  if (!el || reducedMotion() || typeof el.animate !== "function") return;
  const r = appRect(el), box = document.createElement("div"), colours = ["green", "blue", "gold", "violet", "cyan", "coral"];
  box.style.cssText = `position:fixed;left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;z-index:9998;pointer-events:none`;
  box.setAttribute("aria-hidden", "true");
  document.body.appendChild(box);
  for (let i = 0; i < count; i++) {
    const s = document.createElement("i"), w = 6 + (i % 3) * 2, { x, y, fall, turn, late = 0 } = way(i);
    s.style.cssText = `position:absolute;width:${w}px;height:${i % 2 ? w : w * 1.8}px;border-radius:${i % 2 ? "50%" : "2px"};background:var(--c-${colours[Math.floor((i / count) * 6)]})`;
    box.appendChild(s);
    s.animate([
      { transform: "translate(-50%,-50%) scale(.3)", opacity: 1 },
      { transform: `translate(${x}px,${y}px) rotate(${turn}deg)`, opacity: 1, offset: 0.55, easing: "ease-in" },
      { transform: `translate(${x * 1.1}px,${y + fall}px) rotate(${turn * 1.8}deg) scale(.6)`, opacity: 0 },
    ], { duration: ms, delay: late, easing: "cubic-bezier(.16,1,.3,1)", fill: "both" });
  }
  setTimeout(() => box.remove(), ms + 200);
  try { navigator.vibrate?.(14); } catch { /* not supported */ }
}

/** A few sparks all around `el`: a goal that was just reached. */
export const sparks = (el: Element | null) => pieces(el, 18, 760, (i) => {
  const a = (i / 18) * 2 * Math.PI, far = 54 + ((i * 37) % 48);
  return { x: Math.cos(a) * far, y: Math.sin(a) * far, fall: 46, turn: i * 50 };
});

/** The same pieces, but a whole shower thrown up from `el`: a session that is finished. */
export const confetti = (el: Element | null) => pieces(el, 48, 1500, (i) => {
  const a = (((i * 29) % 48) / 47) * 1.9 + 0.62, far = 130 + ((i * 83) % 260); // a fan, mostly upwards
  return { x: -Math.cos(a) * far * 0.8, y: -Math.sin(a) * far, fall: 150 + ((i * 31) % 90), turn: (i % 2 ? 1 : -1) * (120 + ((i * 47) % 200)), late: (i * 13) % 120 };
});

// --- numbers ----------------------------------------------------------------------

const NUM = /\d+(?:,\d+)?/;
/**
 * Draw `root` again and let what changed run on from where it was: a figure (data-n="key") counts
 * to its new value, a column (data-col="key") grows or shrinks to its new height.
 */
export function runOn(root: HTMLElement, draw: () => void) {
  const all = (q: string) => [...root.querySelectorAll<HTMLElement>(q)], soft = !reducedMotion() && !document.hidden;
  const was = new Map(all("[data-n]").map((el) => [el.dataset.n, el.textContent ?? ""])), high = new Map(all("[data-col]").map((el) => [el.dataset.col, el.offsetHeight]));
  draw();
  if (!soft || (!was.size && !high.size)) return;
  all("[data-col]").forEach((el) => {
    const h = high.get(el.dataset.col);
    el.style.animation = "none";
    if (h && h !== el.offsetHeight) play(el, [{ transform: `scaleY(${h / el.offsetHeight})` }, { transform: "none" }], { duration: 460, easing: EASE_OUT });
  });
  const runs = all("[data-n]").flatMap((el) => {
    const now = el.textContent ?? "", a = was.get(el.dataset.n)?.match(NUM)?.[0], b = now.match(NUM)?.[0];
    if (!a || !b || a === b) return [];
    const from = parseFloat(a.replace(",", ".")), to = parseFloat(b.replace(",", ".")), dec = b.split(",")[1]?.length ?? 0;
    return [(k: number) => { el.textContent = k === 1 ? now : now.replace(NUM, (from + (to - from) * k).toFixed(dec).replace(".", ",")); }];
  });
  if (!runs.length) return;
  const t0 = performance.now(), step = (t: number) => {
    const p = Math.min(1, Math.max(0, t - t0) / 420), k = p === 1 ? 1 : 1 - (1 - p) ** 3;
    runs.forEach((r) => r(k));
    if (p < 1) requestAnimationFrame(step);
  };
  runs.forEach((r) => r(0));
  requestAnimationFrame(step);
  setTimeout(() => runs.forEach((r) => r(1)), 600); // the real figure, also when the phone was put away halfway
}

// --- repaint with memory ----------------------------------------------------------

type Snap = { rects: Map<string, number>; bars: Map<string, number>; done: Set<string>; open: Set<string>; seen: Set<string> };

function snapshot(root: HTMLElement): Snap {
  const s: Snap = { rects: new Map(), bars: new Map(), done: new Set(), open: new Set(), seen: new Set() };
  root.querySelectorAll<HTMLElement>("[data-flip]").forEach((el) => s.rects.set(el.dataset.flip!, appRect(el).top));
  root.querySelectorAll<HTMLElement>("[data-bar]").forEach((el) => s.bars.set(el.dataset.bar!, Number(el.dataset.pct)));
  root.querySelectorAll<HTMLElement>("[data-tick]").forEach((el) => { s.seen.add(el.dataset.tick!); if (el.dataset.on === "1") s.done.add(el.dataset.tick!); });
  root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => s.open.add(el.dataset.reveal!));
  return s;
}

/**
 * Update `root` to `html` and animate what changed. Markup opts in with:
 *  - data-flip="key"    slides from its old to its new position (lists that reorder / grow)
 *  - data-reveal="key"  eases in when it wasn't there before (an opened exercise)
 *  - data-tick="key" data-on="0|1"  pops when it goes from off to on (a logged set)
 *  - data-bar="key" data-pct="0-100" moves on from its previous percentage
 *  - data-enter         eases in when a different day is shown
 *
 * Elements are patched in place, not thrown away: the field being typed in keeps its
 * text, cursor and keyboard when a sync lands, and a tap that also closes the previous
 * field still reaches its button. `scope` names what is shown (the day); another scope
 * is simply new content. `committed` is a field whose own change caused this repaint,
 * so it takes the stored value (e.g. a load that was capped).
 */
export function repaint(root: HTMLElement, html: string, scope = "", committed: Element | null = null) {
  const last = painted.get(root);
  painted.set(root, scope);
  if (last !== scope) {
    root.innerHTML = html;
    if (last === undefined) return; // first paint: the screen itself eases in
    root.querySelectorAll<HTMLElement>("[data-enter]").forEach((el, i) =>
      play(el, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 220, delay: Math.min(i, 6) * 25, easing: EASE_OUT, fill: "backwards" }));
    return;
  }

  const before = reducedMotion() ? null : snapshot(root);
  const next = document.createElement("div");
  next.innerHTML = html;
  morph(root, next, committed);
  if (!before) return;

  root.querySelectorAll<HTMLElement>("[data-flip]").forEach((el) => {
    const was = before.rects.get(el.dataset.flip!);
    if (was == null) return;
    const dy = was - appRect(el).top;
    if (Math.abs(dy) > 1) play(el, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 280, easing: EASE_OUT });
  });
  root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
    if (!before.open.has(el.dataset.reveal!)) play(el, [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE_OUT });
  });
  root.querySelectorAll<HTMLElement>("[data-bar]").forEach((el) => {
    const was = before.bars.get(el.dataset.bar!);
    const now = Number(el.dataset.pct);
    if (was != null && was !== now) play(el, [{ transform: `translateX(${was - 100}%)` }, { transform: `translateX(${now - 100}%)` }], { duration: 300, easing: EASE_OUT });
  });
  root.querySelectorAll<HTMLElement>("[data-tick]").forEach((el) => {
    const k = el.dataset.tick!;
    if (el.dataset.on !== "1" || !before.seen.has(k) || before.done.has(k)) return;
    pop(el);
    const ring = document.createElement("span");
    ring.className = "n-burst";
    el.appendChild(ring);
    play(ring, [{ opacity: 0.55, transform: "scale(.8)" }, { opacity: 0, transform: "scale(2.1)" }], { duration: 420, easing: "ease-out" });
    setTimeout(() => ring.remove(), 420);
    try { navigator.vibrate?.(12); } catch { /* not supported */ }
  });
}
const painted = new WeakMap<HTMLElement, string>();

/** Make `from`'s children equal to `to`'s, reusing the elements that are already there. */
function morph(from: Element, to: Element, committed: Element | null) {
  const want = Array.from(to.childNodes);
  want.forEach((w, i) => {
    const have = from.childNodes[i];
    if (!have) { from.appendChild(w); return; }
    if (have.nodeType !== w.nodeType || have.nodeName !== w.nodeName || (have as HTMLElement).dataset?.flip !== (w as HTMLElement).dataset?.flip) {
      from.replaceChild(w, have);
      return;
    }
    if (!(have instanceof Element) || !(w instanceof Element)) {
      if (have.nodeValue !== w.nodeValue) have.nodeValue = w.nodeValue;
      return;
    }
    for (const a of Array.from(have.attributes)) if (!w.hasAttribute(a.name)) have.removeAttribute(a.name);
    for (const a of Array.from(w.attributes)) if (have.getAttribute(a.name) !== a.value) have.setAttribute(a.name, a.value);
    if (have instanceof HTMLInputElement) {
      const typing = document.activeElement === have && have !== committed;
      const v = w.getAttribute("value") ?? "";
      if (!typing && have.value !== v) have.value = v;
      return;
    }
    morph(have, w, committed);
    if (have instanceof HTMLSelectElement && document.activeElement !== have) have.value = (w as HTMLSelectElement).value;
  });
  while (from.childNodes.length > want.length) from.lastChild!.remove();
}
