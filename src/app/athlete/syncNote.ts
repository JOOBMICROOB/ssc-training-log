import { T } from "../../lib/i18n";
import { subscribeSync, syncState } from "../../lib/data/athleteData";

/** One line under the top bar, only when something stays on the phone longer than usual: nothing is lost, and what happens next. */
export function syncNote(host: HTMLElement, athleteId: string, onLogin: () => void): () => void {
  const el = document.createElement("div");
  el.className = "n-sync"; el.hidden = true; el.setAttribute("role", "status");
  host.querySelector(".n-bar")?.after(el);
  let was = "";
  const show = () => {
    const s = syncState(athleteId), off = navigator.onLine === false, now = s === "ok" ? "" : s === "signin" ? "signin" : off ? "off" : "slow";
    if (now === was) return;
    was = now; el.hidden = !now; el.textContent = "";
    if (!now) return;
    const t = document.createElement("span");
    t.textContent = now === "signin" ? T("Saved on your phone. Log in again so your coach sees it.") : now === "off" ? T("No internet. Saved on your phone, your coach gets it later.") : T("Slow connection. Saved on your phone, still sending.");
    el.append(t);
    if (now === "signin") { const b = document.createElement("button"); b.type = "button"; b.textContent = T("Log In"); b.addEventListener("click", onLogin); el.append(b); }
  };
  show();
  return subscribeSync(show);
}
