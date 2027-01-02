import { NL } from "./nl";

/**
 * The language of the athlete app: English (how everything is written in the code) or Dutch (`nl.ts`), chosen under Settings and
 * kept per device. `T("Save")` and T`${n} of ${m}` give the text in that language; the key is the English text, with {0}, {1} for what
 * is filled in. What has no translation stays English. Only what is SHOWN goes through T: what is stored (reasons, meal names, labels)
 * stays English and is translated where it is shown. Names of exercises and food are never translated. The coach console is English.
 * The choice is read once when the page opens; changing it opens the page again (`setLang`).
 */
export type Lang = "en" | "nl";
const KEY = "ssc.lang";
const read = (): Lang => { try { return typeof location !== "undefined" && !location.pathname.startsWith("/coach") && localStorage.getItem(KEY) === "nl" ? "nl" : "en"; } catch { return "en"; } };
export const lang: Lang = read();
export function setLang(l: Lang): void { try { localStorage.setItem(KEY, l); } catch { /* stays as it is */ } location.reload(); }
export const langChosen = (): boolean => { try { return localStorage.getItem(KEY) != null; } catch { return true; } };
/** For dates: toLocaleDateString(LOCALE, …). */
export const LOCALE = lang === "nl" ? "nl-BE" : "en-GB";
if (lang === "nl" && typeof document !== "undefined") document.documentElement.lang = "nl";

/** What was asked for and isn't there, to check the list with (only on the test server). */
export const missing = new Set<string>();
if (import.meta.env?.MODE === "sandbox" && typeof window !== "undefined") (window as unknown as { __missing: Set<string> }).__missing = missing;

export const fill = (text: string, v: unknown[]) => text.replace(/\{(\d)\}/g, (_, i) => String(v[+i]));
export function translate(key: string, v: unknown[] = [], list = NL): string {
  const to = Object.hasOwn(list, key) ? list[key] : undefined;
  if (to === undefined) { missing.add(key); return fill(key, v); }
  return typeof to === "string" ? fill(to, v) : to(...v.map(String));
}
export function T(text: string | TemplateStringsArray, ...v: unknown[]): string {
  if (typeof text === "string") return lang === "en" ? text : translate(text);
  if (lang === "en") return text.reduce((a, s, i) => a + String(v[i - 1]) + s);
  return translate(text.reduce((a, s, i) => `${a}{${i - 1}}${s}`), v);
}
/** A word that may be one of ours or what somebody typed (the name of a meal, a measure on a pack): translated when it is in the list, else as it is. */
export const known = (text: string): string => (lang !== "en" && Object.hasOwn(NL, text) && typeof NL[text] === "string" ? (NL[text] as string) : text);
/** Dutch writes days and months small; at the start of a line they get their capital. */
export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** The letters above a calendar, Monday first. */
export const DAY_LETTERS = lang === "nl" ? ["M", "D", "W", "D", "V", "Z", "Z"] : ["M", "T", "W", "T", "F", "S", "S"];
/** The fixed pages (frames/*.html): the same, for everything between tags and in the labels. */
export const page = (html: string): string => (lang === "en" ? html : html
  .replace(/>([^<>]*[A-Za-z]{2}[^<>]*)</g, (_, s: string) => `>${s.replace(/\S[\s\S]*\S|\S/, (x) => translate(x))}<`)
  .replace(/ (placeholder|aria-label|title)="([^"]+)"/g, (_, a: string, s: string) => ` ${a}="${translate(s)}"`));
