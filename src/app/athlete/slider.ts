import { T } from "../../lib/i18n";
import { icon } from "./icons";
import { closeSheet, EASE_OUT, openSheet, reducedMotion } from "./motion";
import { appPoint, appRect } from "./upright";

/**
 * A sheet with a ruler and a needle to choose a number (RPE, reps, pain). The needle follows the
 * finger and is drawn to the nearest value, the lines rise around it, from one straight foot. How far the finger has to
 * go for one step follows from how many values there are: few values = big steps. The − and +
 * do the same by tapping, and can go past the end of the ruler where that makes sense.
 */
export type Slide = {
  title: string;
  lead: string;
  values: number[];
  value: number;
  goal?: [number, number] | null; // what the coach asked, marked on the ruler
  fmt: (v: number) => string;
  word: (v: number) => string;
  save: (v: number) => string; // the text of the main button
  most?: number; // + goes on up to here
  buttons?: { id: string; label: string; on?: boolean; bad?: boolean }[];
  undo?: { label: string; go: () => void }; // a quiet way back to how it was
  onSave: (v: number) => void;
  onButton?: (id: string, v: number, moved: boolean) => void;
};

/** The values on the ruler for a set of `target` reps, wide enough for what usually happens. */
export function repsSpan(target: string, current: number | null = null): { values: number[]; goal: [number, number] | null; start: number } {
  const t = String(target ?? ""), n = (t.match(/\d+/g) ?? []).map(Number).filter((x) => x > 0 && x <= 100);
  if (!n.length) { const top = Math.max(20, (current ?? 0) + 5); return { values: run(1, top), goal: null, start: current || 5 }; }
  const lo = n[0], hi = /\d\s*(?:-|–|to|\/)\s*\d/.test(t) && n[1] > lo ? n[1] : lo;
  const more = /\+|amrap|max/i.test(t) ? 10 : Math.max(3, Math.round(hi * 0.4));
  const from = Math.max(1, Math.min(lo - Math.max(3, Math.round(lo * 0.5)), current || lo)), to = Math.min(100, Math.max(hi + more, current ?? 0));
  return { values: run(from, to), goal: [lo, hi], start: current || lo };
}
const run = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** Which values get their number under the ruler: all of them, or as many as fit. */
export function numbered(values: number[]): number[] {
  const whole = values.filter((v) => Number.isInteger(v));
  const every = [1, 2, 5, 10, 20].find((s) => whole.length / s <= 12) ?? 20;
  return every === 1 ? whole : whole.filter((v) => v % every === 0);
}

/** The index of the value nearest to `v`. */
export const nearest = (values: number[], v: number) => values.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(values[best] - v) ? i : best), 0);

export const NEEDLE = `<svg viewBox="0 0 72 136" aria-hidden="true"><path d="M22 0h28a22 22 0 0 1 0 44h-4q-7 0-7 7v82a3 3 0 0 1-6 0v-82q0-7-7-7h-4a22 22 0 0 1 0-44z"/></svg>`;

export function buildSlider(): { root: HTMLElement; open: (s: Slide) => void } {
  const root = document.createElement("div");
  root.className = "n-shade";
  let s: Slide, at = 0, shown = 0, want = 0, frame = 0, last = 0, moved = false, ticks: HTMLElement[] = [], width = 0;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!;

  /** The ruler itself; again when it grows past its end. */
  const ruler = () => {
    const steps = s.values.length - 1, sub = Math.max(1, Math.round(24 / steps)), n = steps * sub, on = (v: number) => !!s.goal && v >= s.goal[0] && v <= s.goal[1], nums = new Set(numbered(s.values));
    $(".n-ruler .ticks").innerHTML = Array.from({ length: n + 1 }, (_, i) => `<i class="${i % sub ? "" : on(s.values[i / sub]) ? "v goal" : "v"}" style="left:${(i / n) * 100}%"></i>`).join("");
    $(".n-ruler .nums").innerHTML = s.values.map((v, i) => (nums.has(v) || (on(v) && s.goal![0] === s.goal![1]) ? `<span class="${on(v) ? "goal" : ""}" style="left:${(i / steps) * 100}%">${s.fmt(v)}</span>` : "")).join("");
    ticks = [...root.querySelectorAll<HTMLElement>(".n-ruler .ticks i")];
  };
  const draw = () => {
    const steps = s.values.length - 1, p = shown / steps;
    $(".n-ruler .needle").style.transform = `translateX(${p * width}px)`;
    ticks.forEach((el, i) => {
      const up = Math.max(0, 1 - Math.abs(i / (ticks.length - 1) - p) / 0.56); // a straight slope on both sides, like a roof
      el.style.transform = `scaleY(${0.24 + 0.76 * up})`;
      el.style.opacity = String(Math.min(1, 0.3 + 2 * up));
    });
  };
  const tick = (t: number) => {
    const dt = Math.min(50, t - last); last = t;
    shown += (want - shown) * (1 - Math.exp(-dt / 48));
    if (Math.abs(want - shown) < 0.002) { shown = want; frame = 0; } else frame = requestAnimationFrame(tick);
    draw();
  };
  const go = (to: number) => {
    want = to;
    if (reducedMotion()) { shown = want; draw(); } else if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); }
  };
  /** Another value: the number rolls over, the words and the button follow. */
  const say = (i: number, first = false) => {
    const v = s.values[i], way = Math.sign(i - at), n = $(".n-ruler .needle b"), r = $(".n-ruler");
    if (!first && i === at) return;
    at = i;
    n.textContent = s.fmt(v);
    if (!first && !reducedMotion() && typeof n.animate === "function") n.animate([{ transform: `translateX(${way * 6}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 170, easing: EASE_OUT });
    if (!first) try { navigator.vibrate?.(5); } catch { /* not supported */ }
    $(".n-step span").textContent = s.word(v);
    $("[data-sl-save]").textContent = s.save(v);
    r.setAttribute("aria-valuemin", String(s.values[0])); r.setAttribute("aria-valuemax", String(s.values[s.values.length - 1]));
    r.setAttribute("aria-valuenow", String(v)); r.setAttribute("aria-valuetext", [s.fmt(v), s.word(v)].filter(Boolean).join(", "));
    $<HTMLButtonElement>('[data-sl-step="-1"]').disabled = i === 0;
    $<HTMLButtonElement>('[data-sl-step="1"]').disabled = i === s.values.length - 1 && v >= (s.most ?? v);
  };
  const step = (by: number) => {
    let i = at + by;
    if (i === s.values.length && s.values[at] < (s.most ?? 0)) { s.values = [...s.values, s.values[at] + 1]; ruler(); }
    i = Math.max(0, Math.min(s.values.length - 1, i));
    moved = true; say(i); go(i);
  };

  const drag = (e: PointerEvent) => {
    const r = appRect($(".n-ruler .ticks")), f = Math.max(0, Math.min(1, (appPoint(e).x - r.left) / r.width)) * (s.values.length - 1), i = Math.round(f), d = f - i;
    moved = true; say(i); go(i + 4 * d * d * d); // stays near a value, then lets go to the next one
  };
  let held = -1;
  root.addEventListener("pointerdown", (e) => {
    const r = (e.target as Element).closest<HTMLElement>(".n-ruler");
    if (!r || held !== -1 || e.button > 0) return;
    held = e.pointerId;
    try { r.setPointerCapture(held); } catch { /* the finger is gone already */ }
    r.classList.add("held"); drag(e);
  });
  root.addEventListener("pointermove", (e) => { if (e.pointerId === held) drag(e); });
  const drop = (e: PointerEvent) => { if (e.pointerId !== held) return; held = -1; root.querySelector(".n-ruler")?.classList.remove("held"); go(at); };
  root.addEventListener("pointerup", drop); root.addEventListener("pointercancel", drop);
  root.addEventListener("keydown", (e) => {
    if (!(e.target as Element).closest(".n-ruler")) return;
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -at, End: s.values.length - 1 - at }[e.key];
    if (by == null) return;
    e.preventDefault(); if (by) step(by);
  });
  let pressed: EventTarget | null = null; // a drag that ends beside the sheet is no tap on the background
  root.addEventListener("pointerdown", (e) => { pressed = e.target; }, true);
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (root.classList.contains("closing")) return;
    if ((t === root && pressed === root) || t.closest("[data-sl-close]")) return closeSheet(root);
    const by = t.closest<HTMLElement>("[data-sl-step]");
    if (by) return step(Number(by.dataset.slStep));
    if (t.closest("[data-sl-save]")) { closeSheet(root); return s.onSave(s.values[at]); }
    if (t.closest("[data-sl-undo]")) { closeSheet(root); return s.undo?.go(); }
    const b = t.closest<HTMLElement>("[data-sl-b]");
    if (b) { closeSheet(root); s.onButton?.(b.dataset.slB!, s.values[at], moved); }
  });

  const open = (next: Slide) => {
    s = { ...next, values: [...next.values] };
    moved = false; held = -1; cancelAnimationFrame(frame); frame = 0;
    const b = s.buttons ?? [];
    root.innerHTML = `<div class="n-sheet" role="dialog" aria-modal="true" aria-label="${s.title}">
      <div class="n-head"><h2>${s.title}</h2><button data-sl-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <p class="n-lead">${s.lead}</p>
      <div class="n-ruler n-num" role="slider" tabindex="0" aria-label="${s.title}"><div class="ticks"></div><div class="needle">${NEEDLE}<b></b></div><div class="nums"></div></div>
      <div class="n-step"><button data-sl-step="-1" class="n-round" aria-label="${T("Lower")}">−</button><span></span><button data-sl-step="1" class="n-round" aria-label="${T("Higher")}">+</button></div>
      <button data-sl-save class="n-btn"></button>
      ${b.length ? `<div class="n-duo">${b.map((x) => `<button data-sl-b="${x.id}" class="n-btn q${x.bad ? " bad" : ""}${x.on ? " on" : ""}" aria-pressed="${!!x.on}">${x.label}</button>`).join("")}</div>` : ""}
      ${s.undo ? `<button data-sl-undo class="n-quiet">${s.undo.label}</button>` : ""}
    </div>`;
    ruler();
    say(nearest(s.values, s.value), true);
    openSheet(root);
    width = $(".n-ruler .ticks").offsetWidth;
    shown = want = at; draw();
    if (!reducedMotion()) { shown = (s.values.length - 1) / 2; draw(); setTimeout(() => { if (held === -1) go(at); }, 160); } // it glides to its place while the sheet comes up
  };
  const wide = () => { const el = root.querySelector<HTMLElement>(".n-ruler .ticks"); if (el?.offsetWidth) { width = el.offsetWidth; draw(); } };
  if (typeof ResizeObserver === "function") new ResizeObserver(wide).observe(root);
  return { root, open };
}
