import { T } from "../../lib/i18n";
import { externalWeeks, getDashboard, sendExternals } from "../../lib/data/athleteData";
import { checkinDue, externalsText, NOTE_MAX, reportedDuring, TOPICS, type Externals, type Topic } from "../../lib/program/externals";
import { localIso } from "../../lib/data/meets";
import { cachedModules } from "../../lib/nutrition/access";
import { icon } from "./icons";
import { closeSheet, openSheet, pop } from "./motion";
import { showToast } from "./toast";

/** What the athlete already answers in the daily check-in is not asked twice (set by the Nutrition module). */
const coversKey = (athleteId: string) => `ssc.nutri.covers.${athleteId}`;
export function setCovered(athleteId: string, topics: Topic[]) {
  try { if (topics.length) localStorage.setItem(coversKey(athleteId), topics.join()); else localStorage.removeItem(coversKey(athleteId)); } catch { /* storage unavailable */ }
}
const covered = (athleteId: string): string[] => { try { if (!cachedModules(athleteId)?.nutrition) return []; return (localStorage.getItem(coversKey(athleteId)) ?? "").split(",").filter(Boolean); } catch { return []; } };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

/** The weekly check-in, in the look of Nutrition's daily one. Under today's session, and above it with "Due …"
 *  in the last three days of the athlete's training week, as long as it is open:
 *  one tap when all is normal, a short sheet when something is up; once told it is one quiet row. */
export function renderExternals(card: HTMLElement, athleteId: string) {
  const d = getDashboard(athleteId), { now, next } = externalWeeks(athleteId), r = d.externals?.[now], ahead = d.externals?.[next], done = !!r && reportedDuring(d.externals, now), due = checkinDue(now, localIso());
  const seen = (week: string, x: Externals) => (x.topics.length ? ((d.externalsSeen?.[week] ?? 0) >= x.at ? T("Seen by your coach") : T("Sent to your coach")) : T("Your coach knows"));
  const head = (sub: string) => `<span class="c-ic ${done ? "c-green" : "c-coral"}">${icon(done ? "check" : "care")}</span><span class="t"><b>${T("Weekly check-in")}</b><span class="n-s">${sub}</span></span><span class="n-state">${done ? T("Done") : due.text}</span>`;
  const two = (a: string, aText: string, bText: string) => `<div class="n-two"><button type="button" class="n-btn q" data-ext="${a}">${aText}</button><button type="button" class="n-btn q" data-ext="change">${bText}</button></div>`;
  const html = (done
    ? `<button type="button" class="n-row" data-ext="change" aria-label="${T`Weekly check-in, done: ${esc(externalsText(r!))}. Change it`}">${head(`${esc(externalsText(r!))}<br>${seen(now, r!)}`)}</button>`
    : `<div class="n-row">${head(r ? T`You said: ${esc(externalsText(r))}. Still right?` : T("Anything affecting you?"))}</div>${r ? two("right", T("Still right"), T("Change it")) : two("ok", T("All normal"), T("Something's up"))}`)
    + (ahead ? `<button type="button" class="n-row nx-next" data-ext="next"><span class="t"><span class="n-s">${T`Next week: ${esc(externalsText(ahead))}`}</span></span><span class="n-link">${T("Change")}</span></button>` : "");
  card.classList.toggle("done", done);
  card.classList.toggle("due", !done && due.soon);
  // Its place is chosen once a day per visit, so it never jumps away under a finger that just answered.
  const place = `${now} ${due.text}`, session = card.parentElement?.querySelector("#nextSessionBtn");
  if (session && card.dataset.place !== place) { card.dataset.place = place; if (!done && due.soon) session.before(card); else session.after(card); }
  if (card.dataset.html !== html) { card.innerHTML = html; card.dataset.html = html; }
}
export function wireExternals(card: HTMLElement, athleteId: string) {
  renderExternals(card, athleteId);
  card.addEventListener("click", (e) => {
    const what = (e.target as HTMLElement).closest<HTMLElement>("[data-ext]")?.dataset.ext, { now, next } = externalWeeks(athleteId), r = getDashboard(athleteId).externals?.[now];
    if (what === "ok") sendExternals(athleteId, now, { topics: [] });
    else if (what === "right" && r) sendExternals(athleteId, now, r);
    else if (what) return openExternals(athleteId, what === "next" ? next : now);
    else return;
    showToast(T("Thanks, your coach knows."));
    const tile = card.querySelector<HTMLElement>(".c-ic"); if (tile) pop(tile, 0.8);
  });
}

type When = "week" | "day" | "next";
function openExternals(athleteId: string, week: string) {
  const { now, next } = externalWeeks(athleteId), today = localIso(), all = getDashboard(athleteId).externals ?? {}, skip = covered(athleteId);
  const topics = new Set<Topic>(), root = document.createElement("div");
  let lot = false, when: When = week === next ? "next" : "week", had: Externals | undefined, day = today;
  const load = (w: string) => { had = all[w]; if (!had) return; topics.clear(); had.topics.forEach((t) => topics.add(t)); lot = !!had.lot; if (w === now) { when = had.day ? "day" : "week"; day = had.day ?? today; } };
  load(week);
  // A topic from the check-in stays visible when it was picked before.
  const asked = TOPICS.filter((t) => !skip.includes(t.key) || topics.has(t.key)), skipped = TOPICS.filter((t) => !asked.includes(t)).map((t) => T(t.name).toLowerCase());
  const seg = (name: string, label: string, list: [string, string][]) => `<span class="n-label" id="nx-${name}">${label}</span><div class="n-seg" role="group" aria-labelledby="nx-${name}">${list.map(([k, t]) => `<button type="button" data-${name}="${k}">${t}</button>`).join("")}</div>`;
  root.className = "n-shade";
  root.innerHTML = `<div class="n-sheet" role="dialog" aria-label="${T("What's going on?")}">
      <div class="n-head"><h2>${T("What's going on?")}</h2><button type="button" data-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <div class="nx-topics" role="group" aria-label="${T("What's going on?")}">${asked.map((t) => `<button type="button" data-topic="${t.key}">${T(t.name)}</button>`).join("")}</div>
      ${skipped.length ? `<p class="n-s">${skipped.length > 1 ? T`Your ${skipped.join(` ${T("and")} `)} come from your daily check-in.` : T`Your ${skipped[0]} comes from your daily check-in.`}</p>` : ""}
      ${seg("much", T("How much does it affect you?"), [["bit", T("A bit")], ["lot", T("A lot")]])}
      ${seg("when", T("When?"), [["week", T("This week")], ["day", day === today ? T("Only today") : T("One day")], ["next", T("Next week")]])}
      <input class="n-field" data-note maxlength="${NOTE_MAX}" autocomplete="off" aria-label="${T("Note, optional")}" placeholder="${T("Note, optional")}" value="${esc(had?.note ?? "")}">
      <p class="n-s nx-msg" aria-live="polite"></p>
      <button type="button" data-send class="n-btn">${T("Send to my coach")}</button>
      <button type="button" data-ok class="n-quiet">${T("All normal again")}</button>
    </div>`;
  const note = root.querySelector<HTMLInputElement>("[data-note]")!, msg = root.querySelector<HTMLElement>(".nx-msg")!;
  const mark = () => {
    const on = (sel: string, is: (v: string) => boolean) => root.querySelectorAll<HTMLElement>(`[data-${sel}]`).forEach((b) => { const x = is(b.dataset[sel]!); b.classList.toggle("on", x); b.setAttribute("aria-pressed", String(x)); });
    on("topic", (v) => topics.has(v as Topic)); on("much", (v) => (v === "lot") === lot); on("when", (v) => v === when);
    root.querySelector<HTMLElement>("[data-ok]")!.hidden = !had?.topics.length;
  };
  mark();
  document.body.appendChild(root);
  openSheet(root);
  root.addEventListener("click", (e) => {
    const at = e.target as HTMLElement, d = at.closest<HTMLElement>("[data-topic],[data-much],[data-when]")?.dataset ?? {}, target = when === "next" ? next : now;
    if (at === root || at.closest("[data-close]")) return closeSheet(root, true);
    if (at.closest("[data-send], [data-ok]")) {
      const none = !!at.closest("[data-ok]");
      if (!none && !topics.size) { msg.textContent = T("Tap at least one thing above."); return; }
      sendExternals(athleteId, target, none ? { topics: [] } : { topics: [...topics], lot, day: when === "day" ? day : undefined, note: note.value });
      closeSheet(root, true);
      showToast(none ? T("Good to hear. Your coach knows.") : T("Sent to your coach."));
      return;
    }
    if (d.topic) { const t = d.topic as Topic; if (!topics.delete(t)) topics.add(t); msg.textContent = ""; }
    if (d.much) lot = d.much === "lot";
    if (d.when) {
      const before = target;
      when = d.when as When;
      const w = when === "next" ? next : now;
      if (w !== before) { const pick = when; had = all[w]; if (had) { load(w); note.value = had.note ?? ""; } if (w === now) when = pick; }
    }
    mark();
  });
}
