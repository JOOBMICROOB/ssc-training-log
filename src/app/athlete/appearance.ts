import { T } from "../../lib/i18n";
import { icon } from "./icons";
import { closeSheet, openSheet, reducedMotion } from "./motion";

/**
 * How the athlete app looks: light, dark, or along with the phone, and an accent colour for
 * each of the two. Kept per device. It is two attributes on <html>, so sheets and messages
 * outside the app frame take part; the colours themselves are in look.css, color.css and
 * accents.css. The small script in index.html reads the same choice before the first paint.
 * The coach console (coach.html) does the same with a choice of its own: `keepLook(true)`.
 */
export type Mode = "light" | "dark";
export const ACCENTS = ["blue", "teal", "green", "gold", "orange", "red", "pink", "violet"] as const;
export type Accent = (typeof ACCENTS)[number];
/** The colour of Specific Strength: what everyone starts with, and marked as such in the sheet. */
export const DEFAULT_ACCENT: Accent = "blue";
export type Look = { mode: Mode | "auto"; light: Accent; dark: Accent };

let KEY = "ssc.look", byDay = "#1d2d3d"; // byDay: the strip around the page in light
const OLD_KEY = "ssc.theme";
/** The five themes there were before: who had chosen one keeps its mode and its colour. */
const OLD: Record<string, Look> = {
  strength: { mode: "light", light: "blue", dark: "blue" },
  flower: { mode: "light", light: "pink", dark: "pink" },
  flame: { mode: "light", light: "orange", dark: "orange" },
  nature: { mode: "light", light: "green", dark: "green" },
  neon: { mode: "dark", light: "violet", dark: "violet" },
};
const FRESH: Look = { mode: "auto", light: DEFAULT_ACCENT, dark: DEFAULT_ACCENT };

export function readLook(stored: string | null, oldTheme: string | null): Look {
  try {
    const l = JSON.parse(stored ?? "null") as Partial<Look> | null;
    if (l && typeof l === "object") {
      const accent = (a: unknown): Accent => (ACCENTS.includes(a as Accent) ? (a as Accent) : DEFAULT_ACCENT);
      return { mode: l.mode === "light" || l.mode === "dark" ? l.mode : "auto", light: accent(l.light), dark: accent(l.dark) };
    }
  } catch { /* unreadable: as if nothing was chosen */ }
  return { ...((oldTheme && Object.hasOwn(OLD, oldTheme) && OLD[oldTheme]) || FRESH) };
}

let now: Look | null = null; // also holds the choice when the phone refuses to store it
export function getLook(): Look {
  if (now) return now;
  try { now = readLook(localStorage.getItem(KEY), KEY === "ssc.look" ? localStorage.getItem(OLD_KEY) : null); } catch { now = { ...FRESH }; }
  return now;
}
const phoneIsDark = () => matchMedia("(prefers-color-scheme: dark)").matches;
export const shownMode = (l: Look = getLook()): Mode => (l.mode === "auto" ? (phoneIsDark() ? "dark" : "light") : l.mode);

function paint() {
  const l = getLook(), mode = shownMode(l), root = document.documentElement;
  root.dataset.mode = mode; root.dataset.accent = l[mode];
  root.style.backgroundColor = ""; // the first-paint colour from index.html: from here on the stylesheet has it
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", mode === "dark" ? "#0E141B" : byDay);
}

export function setLook(change: Partial<Look>): void {
  now = { ...getLook(), ...change };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* for this visit then */ }
  // The whole page melts into the new colours, where the browser can do that.
  const doc = document as Document & { startViewTransition?: (f: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  if (!doc.startViewTransition || reducedMotion()) { paint(); return; }
  const t = doc.startViewTransition(paint);
  t.ready.catch(() => {}); t.finished.catch(() => {}); // a quick second tap cuts the first one short
}

/** Keep the page in the chosen look, also when the phone itself turns dark or light. */
export function keepLook(coach = false): () => void {
  const key = coach ? "ssc.look.coach" : "ssc.look";
  if (key !== KEY) { KEY = key; now = null; }
  byDay = coach ? "#ffffff" : "#1d2d3d";
  paint();
  const m = matchMedia("(prefers-color-scheme: dark)"), again = () => paint();
  m.addEventListener("change", again); document.addEventListener("visibilitychange", again);
  return () => {
    m.removeEventListener("change", again); document.removeEventListener("visibilitychange", again);
    delete document.documentElement.dataset.mode; delete document.documentElement.dataset.accent;
  };
}

// --- the sheet ------------------------------------------------------------------

const NAME = { light: T("Light"), dark: T("Dark"), auto: T("Automatic") };
export const lookName = () => NAME[getLook().mode];

/** A tiny app in a mode, in the accent that belongs to it. */
const tiny = (m: Mode) => `<span class="n-mini" data-mode="${m}" data-tiny="${m}"><i class="t"></i><i class="h"></i><i class="r"></i><i class="r"></i><i class="b"></i></span>`;
const swatches = (m: Mode) => `<div class="n-accents" data-for="${m}"><div class="n-between"><h3>${T("Accent colour")}</h3><button type="button" class="n-link" data-default>${T("Back to default")}</button></div><div class="n-swatches">${ACCENTS.map((a) =>
  `<button type="button" data-pick="${a}" aria-label="${T(a[0].toUpperCase() + a.slice(1))}${a === DEFAULT_ACCENT ? T(", default") : ""}"><i data-mode="${m}" data-accent="${a}">${icon("check")}</i>${a === DEFAULT_ACCENT ? `<small>${T("Default")}</small>` : ""}</button>`).join("")}</div></div>`;

export function openAppearance(onChange: () => void = () => {}): void {
  const sheet = document.createElement("div");
  sheet.className = "n-shade";
  sheet.innerHTML = `<div class="n-sheet" role="dialog" aria-label="${T("Appearance")}">
      <div class="n-head"><h2>${T("Appearance")}</h2><button type="button" data-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <div class="n-modes">${(["light", "dark", "auto"] as const).map((m) =>
        `<button type="button" data-look="${m}"><span class="n-pv2">${m === "auto" ? tiny("light") + tiny("dark") : tiny(m)}</span><b>${NAME[m]}</b></button>`).join("")}</div>
      <p class="n-s" data-auto>${T`Follows the light or dark setting of your ${KEY === "ssc.look" ? T("phone") : T("device")}.`}</p>
      ${swatches("light")}${swatches("dark")}
    </div>`;
  const mark = () => {
    const l = getLook();
    sheet.querySelectorAll<HTMLElement>("[data-look]").forEach((b) => { const on = b.dataset.look === l.mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    sheet.querySelectorAll<HTMLElement>("[data-tiny]").forEach((t) => { t.dataset.accent = l[t.dataset.tiny as Mode]; });
    sheet.querySelector<HTMLElement>("[data-auto]")!.hidden = l.mode !== "auto";
    sheet.querySelectorAll<HTMLElement>("[data-for]").forEach((row) => {
      const m = row.dataset.for as Mode;
      row.hidden = l.mode !== "auto" && l.mode !== m;
      row.querySelector("h3")!.textContent = l.mode === "auto" ? m === "light" ? T("Accent colour in light") : T("Accent colour in dark") : T("Accent colour");
      row.querySelector<HTMLElement>("[data-default]")!.style.visibility = l[m] === DEFAULT_ACCENT ? "hidden" : "";
      row.querySelectorAll<HTMLElement>("[data-pick]").forEach((b) => { const on = b.dataset.pick === l[m]; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    });
  };
  mark();
  document.body.appendChild(sheet);
  openSheet(sheet);
  sheet.addEventListener("click", (e) => {
    const at = e.target as HTMLElement;
    if (at === sheet || at.closest("[data-close]")) return closeSheet(sheet, true);
    const look = at.closest<HTMLElement>("[data-look]")?.dataset.look as Look["mode"] | undefined;
    const pick = at.closest("[data-default]") ? DEFAULT_ACCENT : (at.closest<HTMLElement>("[data-pick]")?.dataset.pick as Accent | undefined);
    if (look) setLook({ mode: look });
    else if (pick) setLook({ [at.closest<HTMLElement>("[data-for]")!.dataset.for as Mode]: pick });
    else return;
    mark(); onChange();
  });
}
