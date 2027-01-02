import { lang, setLang, T, type Lang } from "../../lib/i18n";
import { icon } from "./icons";
import { closeSheet, openSheet } from "./motion";

/** Every language in its own words, so somebody who can't read the app still finds it. */
export const LANGS: Record<Lang, string> = { en: "English", nl: "Nederlands" };

/** Choose the language of the app, per device. The page opens again in the new one; everything that was logged is already saved. */
export function openLanguage(): void {
  const sheet = document.createElement("div");
  sheet.className = "n-shade";
  sheet.innerHTML = `<div class="n-sheet" role="dialog" aria-label="${T("Language")}">
      <div class="n-head"><h2>${T("Language")}</h2><button type="button" data-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <div class="n-opts">${(Object.keys(LANGS) as Lang[]).map((l) => `<button type="button" data-lang="${l}" lang="${l}" aria-pressed="${l === lang}">${LANGS[l]}${l === lang ? icon("check") : ""}</button>`).join("")}</div>
      <p class="n-s">${T("Exercises and food keep their own names.")}</p>
    </div>`;
  document.body.appendChild(sheet);
  openSheet(sheet);
  sheet.addEventListener("click", (e) => {
    const at = e.target as HTMLElement, to = at.closest<HTMLElement>("[data-lang]")?.dataset.lang as Lang | undefined;
    if (to && to !== lang) return setLang(to);
    if (to || at === sheet || at.closest("[data-close]")) closeSheet(sheet, true);
  });
}
