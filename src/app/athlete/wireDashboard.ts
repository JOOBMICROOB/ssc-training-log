import { DAY_LETTERS, known, lang, langChosen, LOCALE, setLang, T } from "../../lib/i18n";
import { isNoaPhoto, staffPhoto } from "../../lib/data/staffPhotos";
import { openBlockNotes, blocksFor, currentBlock, maybeLoomNotice, closeLoomNotice } from "./blockNotesSheet";
import { noteHasContent } from "../../lib/program/blockNotes";
import { openGyms } from "./gymSheet";
import { GYM_TYPE_SHORT } from "../../lib/program/gyms";
import {
  getDashboard,
  getGyms,
  getDashboardModel,
  getMonthFor,
  subscribeDashboard,
  athleteVisibleNotes,
  sendNoteToCoach,
  setAthleteInfo,
  setCompTotal,
  setPrBaseline,
  IPF_CLASSES,
  type DashboardData,
  type DashboardModel,
} from "../../lib/data/athleteData";
import { fmtKg } from "../../lib/calc/records";
import { localIso } from "../../lib/data/meets";
import { miniChart } from "./weight/miniChart";
import { mountWeighIn } from "./weight/WeightPage";
import { lookName, openAppearance } from "./appearance";
import { LANGS, openLanguage } from "./languageSheet";
import { icon } from "./icons";
import { showSessionPhoto } from "./sessionPhoto";
import { meetAhead, meetCountdown, meetDays, meetIsOver } from "../../lib/data/meets";
import { soft, softDate } from "./softText";
import { openSheet, closeSheet, fillSheet, pop, reducedMotion } from "./motion";
import { enablePush, pushPermission, pushSupported } from "../../lib/push/push";
import { showToast } from "./toast";
import { renderExternals, wireExternals } from "./externalsSheet";
import { cachedModules } from "../../lib/nutrition/access";

/**
 * Makes the injected 2a dashboard interactive:
 *  - renders computed adherence (ring, %, extras, detail),
 *  - "Weekly check-in" (externalsSheet.ts): the weekly word to the coach, feeds the adherence extra,
 *  - the bodyweight card: sparkline from the last three months, today's weigh-in (WeighCard,
 *    closed once it is done), and tap-to-open the weight page.
 * Everything reads/writes the athlete data service, so it persists on the device.
 */

function setText(host: HTMLElement, id: string, value: string) {
  const el = host.querySelector<HTMLElement>(`#${id}`);
  if (el) el.textContent = value;
}

function prRowHtml(p: { lift: string; key?: string; value: string; date: string; delta: string }): string {
  return `<button data-lift="${p.key ?? ""}" class="n-row n-num"><span class="t"><b>${soft(p.lift)}</b><span class="n-s">${softDate(p.date)}</span></span><span class="v"><span data-pr-value>${p.value}</span> kg</span><span class="d n-good">${p.delta === `+${p.value}` ? "" : p.delta}</span></button>`;
}

const NOTE_MON = [T("Jan"), T("Feb"), T("Mar"), T("Apr"), T("May"), T("Jun"), T("Jul"), T("Aug"), T("Sep"), T("Oct"), T("Nov"), T("Dec")];
const NOTE_DOW = [T("Sun"), T("Mon"), T("Tue"), T("Wed"), T("Thu"), T("Fri"), T("Sat")];
function fmtNoteDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  return `${NOTE_DOW[d.getDay()]} ${d.getDate()} ${NOTE_MON[d.getMonth()]}`;
}
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

/** Render the athlete's own sent notes (unread, or read within 4 weeks). */
function renderSentNotes(host: HTMLElement, model: DashboardModel) {
  const list = host.querySelector<HTMLElement>("#sentNotes");
  const wrap = host.querySelector<HTMLElement>("#sentNotesWrap");
  if (!list) return;
  const notes = athleteVisibleNotes(model);
  if (wrap) wrap.style.display = notes.length ? "" : "none";
  list.innerHTML = notes
    .map(
      (n) => `<div class="n-note"><div class="n-between n-s"><span>${fmtNoteDate(n.date)}</span><span class="${n.checkedAt ? "n-good" : ""}">${n.checkedAt ? T("Seen by coach") : T("Sent")}</span></div><p style="margin-top:3px">${escapeHtml(n.text)}</p></div>`,
    )
    .join("");
}

const chartOf = new WeakMap<Element, string>(); // what is drawn, so an update elsewhere leaves the graph alone
/** The graph draws itself once, the first time it comes into view. */
function drawOnSight(svg: Element | null): () => void {
  if (!svg || typeof IntersectionObserver !== "function" || reducedMotion()) return () => {};
  const io = new IntersectionObserver((seen) => {
    if (!seen.some((x) => x.isIntersecting)) return;
    io.disconnect();
    svg.classList.replace("wait", "in");
    setTimeout(() => svg.classList.remove("in"), 1200);
  }, { threshold: 0.4 });
  svg.classList.add("wait");
  io.observe(svg);
  return () => io.disconnect();
}

function applyModel(host: HTMLElement, model: DashboardModel) {
  const a = model.adherence;
  setText(host, "adPercent", a.percent);
  setText(host, "adTag", soft(a.tag));
  setText(host, "adSets", a.sets.replace("/", T("of")));
  setText(host, "adRpe", a.rpe.replace("/", T("of")));
  setText(host, "adExtras", a.extras.replace("/", T("of")));
  for (const [id, dash] of [["#ringSets", a.setsDash], ["#ringRpe", a.rpeDash], ["#ringExtras", a.extrasDash]]) {
    const ring = host.querySelector(id);
    ring?.setAttribute("stroke-dasharray", dash);
    ring?.setAttribute("opacity", parseFloat(dash) > 0 ? "1" : "0"); // a round cap would leave a dot at 0
  }
  setText(host, "adDetail", `${a.detailLine1}. ${a.detailLine2}.`);

  // "Your coach" card — the athlete's real (owning) coach, stamped onto their data
  // by that coach's console, with the photo that coach chose (or their initials).
  const coachName = model.coach?.name?.trim() || T("Your coach");
  setText(host, "coachName", coachName);
  setText(host, "coachRole", known(model.coach?.role?.trim() || "Strength coach"));
  const coachPic = host.querySelector<HTMLElement>("#coachPic");
  if (coachPic) {
    const src = staffPhoto({ name: coachName });
    if (src) {
      if (coachPic.querySelector("img")?.getAttribute("src") !== src) {
        const img = Object.assign(document.createElement("img"), { src, alt: "" });
        if (isNoaPhoto(src)) img.style.objectPosition = "50% 22%";
        coachPic.replaceChildren(img);
      }
    } else {
      const initials = coachName.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "C";
      coachPic.textContent = initials;
    }
  }

  // "Nutritionist" card — stamped onto the athlete by their nutritionist's console
  // once a coach flags them. No nutritionist yet → the "Coming soon" default stays.
  const nutri = model.nutritionist;
  const nutriPic = host.querySelector<HTMLElement>("#nutriPic");
  if (nutri?.name?.trim()) {
    setText(host, "nutriName", nutri.name.trim());
    setText(host, "nutriRole", known(nutri.role?.trim() || "Nutritionist"));
    if (nutriPic) {
      if (nutri.photo) {
        nutriPic.innerHTML = `<img src="${nutri.photo}" alt="">`;
      } else {
        const ni = nutri.name.trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "N";
        nutriPic.textContent = ni;
      }
    }
  }

  // Bodyweight card
  const svg = host.querySelector("#bwSvg");
  if (svg) {
    const html = miniChart(model.bwEntries ?? [], localIso(), model.weekStartsOn ?? 1, model.publishedWeeks);
    if (chartOf.get(svg) !== html) { svg.innerHTML = html; chartOf.set(svg, html); }
  }
  const lastKg = model.bwEntries?.at(-1)?.kg;
  setText(host, "bwValue", lastKg == null ? "–" : `${fmtKg(lastKg)} kg`);
  setText(host, "bwClass2", model.bodyweight.classLabel);
  setText(host, "bwNote2", model.bodyweight.note);

  setText(host, "blockLabel", soft(model.blockLabel).replace(" · ", ", "));
  setText(host, "welcomeSub", model.compCountdown);
  // Coach-set time off / events — show the nearest upcoming one as a chip.
  {
    const el = host.querySelector<HTMLElement>("#nextEvent");
    if (el) {
      const nowIso = new Date().toISOString().slice(0, 10);
      const next = (model.events ?? [])
        .filter((e) => (e.endDate ?? e.date) >= nowIso)
        .sort((a, b) => a.date.localeCompare(b.date))[0];
      if (next) {
        const d = new Date(next.date + "T00:00:00");
        const when = `${d.getDate()}/${d.getMonth() + 1}`;
        el.style.display = "inline-flex";
        el.innerHTML = `${icon(next.type === "vacation" ? "sun" : "cal")}<span>${escapeHtml(next.title)}, ${when}</span>`;
      } else {
        el.style.display = "none";
      }
    }
  }
  renderSentNotes(host, model);
  setText(host, "nextLabel", soft(model.todayCard.label));
  setText(host, "nextTitle", soft(model.todayCard.title));
  setText(host, "nextSub", model.todayCard.sub);
  {
    const { done, rest } = model.todayCard;
    const hero = host.querySelector<HTMLElement>("#nextSessionBtn");
    hero?.classList.toggle("done", done);
    if (hero) void showSessionPhoto(hero);
    const ic = host.querySelector<HTMLElement>("#nextIcon");
    if (ic) ic.innerHTML = icon(done ? "check" : rest ? "moon" : "go");
  }
  {
    const mine = (model.competitions ?? []).filter((c) => (model.optedInComps ?? []).includes(c.id) && !meetIsOver(c));
    const nextMeet = mine.filter((c) => meetAhead(c)).sort((a, b) => a.date.localeCompare(b.date))[0];
    setText(host, "compTileSub", nextMeet ? T`Next ${nextMeet.monthOnly ? T("in") : T("on")} ${new Date(`${nextMeet.date}T00:00:00`).toLocaleDateString(LOCALE, { ...(nextMeet.monthOnly ? {} : { day: "numeric" }), month: "long" })}` : mine.length ? T`${mine.length} opted in` : T("Find a meet"));
  }

  setText(host, "tileAgeVal", model.athlete.age || "—");
  setText(host, "tileGoalVal", soft(model.athlete.goalClass).replace(/KG$/, "kg") || "—");
  setText(host, "tileBwVal", model.bodyweightAvg4w); // 4-week average, not editable
  setText(host, "tileTaVal", ageOfTraining(model.athlete.trainingAge) || "—");

  // Records derived from the training log.
  setText(host, "gymTotalVal", model.totals.gym);
  setText(host, "gymDeltaVal", model.totals.gymDelta.startsWith(`+${model.totals.gym} `) ? "" : model.totals.gymDelta); // no starting numbers: nothing to compare with
  setText(host, "compTotalVal", model.totals.comp);
  setText(host, "compNoteVal", known(model.totals.compNote));
  setText(host, "glCurVal", model.gl.current);
  setText(host, "glBestVal", model.gl.best);
  setText(host, "glNoteVal", model.gl.note);
  const prRows = host.querySelector("#prRows");
  if (prRows) prRows.innerHTML = model.prs.map(prRowHtml).join("");

  setText(host, "welcomeName", soft(model.athlete.firstName));
  // Streak flame: the rules are in lib/calc/streak.ts.
  const streakBadge = host.querySelector<HTMLElement>("#streakBadge");
  if (streakBadge) {
    if (model.streak > 0) {
      streakBadge.style.display = "flex";
      const flame = streakBadge.querySelector("#streakIcon");
      if (flame && !flame.firstChild) flame.innerHTML = icon("flame");
      streakBadge.title = T`${model.streak} training days in a row. Rest days are safe, and so is one missed session per two weeks.`;
      const num = streakBadge.querySelector("#streakNum");
      if (num) num.textContent = String(model.streak);
    } else {
      streakBadge.style.display = "none";
    }
  }
  // Forgot to log? For two days it can still be done.
  const streakOpen = host.querySelector<HTMLElement>("#streakOpen");
  if (streakOpen) {
    const show = model.streak > 0 && model.streakOpen;
    streakOpen.style.display = show ? "" : "none";
    if (show) streakOpen.textContent = T`You can still log ${new Date(`${model.streakOpen}T12:00:00`).toLocaleDateString(LOCALE, { weekday: "long" })}.`;
  }
  const pic = host.querySelector<HTMLElement>("#profilePic");
  if (pic)
    pic.innerHTML = model.athlete.avatar
      ? `<img alt="" src="${model.athlete.avatar}">`
      : (model.athlete.firstName[0] ?? "").toUpperCase();
}

/**
 * Friendly one-time nudge to add a profile picture — shown when the athlete has
 * no photo and hasn't dismissed it. Asked once more since 30 Dec 2026 (the flag got a new name). They can add one right here or say "not now";
 * either way it won't nag again (a photo, or the dismiss flag, silences it).
 */
function maybeAvatarPrompt(athleteId: string, hasAvatar: boolean): (() => void) | undefined {
  const flag = `ssc.athlete.avatarPrompt.2026-12-30.${athleteId}`;
  let dismissed = false;
  try { dismissed = localStorage.getItem(flag) === "1"; } catch { /* ignore */ }
  if (hasAvatar || dismissed) return undefined;

  const root = document.createElement("div");
  root.dataset.sscPopup = "notice";
  root.className = "n-shade";
  openSheet(root);
  const close = (remember: boolean) => {
    if (remember) { try { localStorage.setItem(flag, "1"); } catch { /* ignore */ } }
    closeSheet(root, true);
  };
  root.innerHTML = `<div class="n-sheet n-msg">
      <div class="em">📸</div>
      <h2>Zet je profielfoto erbij</h2>
      <p class="n-lead">Zo herkent je coach je meteen. Je kan ze later altijd wijzigen: dubbeltik op je foto.</p>
      <button data-add class="n-btn">Kies een foto</button>
      <button data-skip class="n-quiet">Nu niet</button>
    </div>`;
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest("[data-skip]")) return close(true);
    if (t.closest("[data-add]")) { pickAvatar(athleteId, () => close(true)); return; }
  });
  document.body.appendChild(root);
  return () => root.remove();
}

/**
 * One-time notices, shown once per athlete per device (newest last), one at a time:
 * closing one opens the next unseen one. Each stops showing after its `until` date.
 */
// `action`: an optional main button that does something (e.g. open My gym); the ok
// button then becomes a quiet secondary one. Either button marks the notice seen.
// `when`: only for the athletes it concerns. `times`: shown at that many openings of the app instead of one. `photo`: in the place of the icon.
type Notice = { id: string; until: string; times?: number; photo?: { src: string; alt: string }; when?: (athleteId: string) => boolean; icon: string; title: string; html: string; ok: string; action?: { label: string; run: (athleteId: string) => void } };
const para = (t: string) => `<p>${t}</p>`;
const bold = (t: string) => `<b>${t}</b>`;
const NOTICES: Notice[] = [
  {
    // New year 2027: first of all, at two openings of the app. The one photo that is not blurred: the four in it agreed (2 Jan 2027).
    id: "newyear-2027",
    until: "2027-01-15",
    times: 2,
    photo: { src: "/assets/greeting/2027.webp", alt: "Het team van Specific Strength" },
    icon: "🎉",
    title: "Gelukkig nieuwjaar!",
    html:
      para("Namens het hele Specific Strength-team wensen we je een gelukkig en gezond 2027.") +
      para("Bedankt voor je inzet en je vertrouwen het voorbije jaar. We kijken ernaar uit om er samen weer een mooi jaar van te maken."),
    ok: "Bedankt!",
  },
  {
    // Oct 2026: a bug reset some athletes' profile fields to the defaults.
    id: "profileReset",
    until: "2026-11-30",
    icon: "🛠️",
    title: "Even je gegevens nakijken",
    html:
      para("Door een klein probleem in de app zijn bij sommigen de persoonlijke gegevens veranderd, zoals gewichtsklasse, training age of comp total. Je programma's en PR's zijn niet aangetast.") +
      para(`Kijk je even na of alles op je dashboard nog klopt? ${bold("Dubbeltik op een gegeven om het aan te passen.")}`) +
      para("Klopt je naam of geslacht niet? Laat het dan even weten aan je coach, dat kan je zelf niet wijzigen.") +
      para("Sorry voor het ongemak!"),
    ok: "Oké, ik kijk het na",
  },
  {
    // 30 Oct 2026 release notes (v115–v119).
    id: "updates-2026-10-30",
    until: "2026-12-15",
    icon: "💪",
    title: "Nieuw in de app",
    html:
      para(`${bold("👆 Lang indrukken op een oefening")}<br>Hou je vinger even op de naam van een oefening. Je ziet dan je rep-maxes van 1RM tot 12RM, met de datum waarop je ze haalde.`) +
      para(`${bold("🔢 Reps aanpassen")}<br>Tik op het REPS-vak van een set om in te geven hoeveel reps je echt deed. Dat telt ook mee voor je rep-maxes en PR's.`) +
      para(`${bold("🧾 Nieuwe set-weergave")}<br>Reps, RPE en gewicht staan op één lijn. Een vak met een blauwe rand en ✎ vul je zelf in, een grijs vak is het voorschrift van je coach.`) +
      para(`${bold("📅 Last week")}<br>Per set zie je nu de reps, het gewicht en de RPE van vorige week.`),
    ok: "Top, begrepen!",
  },
  {
    // 10 Nov 2026 release notes (v124): gyms.
    id: "updates-2026-11-10",
    until: "2026-12-31",
    icon: "📍",
    title: "Nieuw: je gyms",
    html:
      para(`${bold("📍 Voeg je gym toe")}<br>Tik op de tegel ${bold("MY GYM")} op je dashboard en voeg je hoofdgym toe: naam, stad en type gym.`) +
      para(`${bold("🏋️ Train je ook ergens anders?")}<br>Voeg een tweede gym toe. Bovenaan je sessie kies je dan in welke gym je traint.`) +
      para(`${bold("📊 Per gym bijgehouden")}<br>Machines, kabels en dumbbells hebben per gym hun eigen cijfers: je ziet je laatste keer en je rep-maxes van díe gym. Barbell-oefeningen blijven overal hetzelfde.`),
    ok: "Later",
    action: { label: "Voeg mijn gym toe", run: (athleteId) => openGyms(athleteId) },
  },
  {
    // 28 Dec 2026: V2, the new look (v135).
    id: "v2-2026-12-28",
    until: "2027-02-28",
    icon: "✨",
    title: "De app is vernieuwd",
    html:
      para("Alles staat nog op dezelfde plaats, maar rustiger en duidelijker. Je programma, logs en PR's zijn gewoon behouden.") +
      para("Zie je iets vreemds? Stuur je coach een berichtje."),
    ok: "Oké, laat zien",
  },
  {
    // 29 Dec 2026: the first group that tests Nutrition. Only who has both halves of the app.
    id: "nutrition-test-2026-12-29",
    until: "2027-03-31",
    when: (athleteId) => { const m = cachedModules(athleteId); return !!m?.nutrition && m.training; },
    icon: "🧪",
    title: "Jij test Nutrition als eerste",
    html:
      para("In deze app kan je nu ook je voeding en water bijhouden, naast je gewicht. We testen dit eerst met een klein groepje, en jij zit daarbij.") +
      para(`${bold("Waar vind je het?")}<br>Tik linksboven op je dashboard op ons logo:`) +
      `<p class="flip-demo" aria-hidden="true"><span class="n-flip"><i class="em"></i><span>Nutrition</span>${icon("swap")}</span></p>` +
      para("Met dezelfde knop ga je terug naar Training. Daar verandert niets: je programma, logs en PR's blijven zoals ze zijn.") +
      para("Hou een paar dagen bij wat je echt eet. Werkt er iets niet, of is iets onduidelijk? Stuur Noa een berichtje met een screenshot."),
    ok: "Later",
    action: { label: "Open Nutrition", run: () => document.querySelector<HTMLElement>("button.n-flip")?.click() },
  },
  {
    // 29 Dec 2026: the streak warning and the other reminders. Only where they can be turned on
    // (an iPhone needs the app on its home screen) and aren't on yet; who refused is left alone.
    id: "push-2026-12-29",
    until: "2027-03-31",
    when: (athleteId) => pushSupported() && (pushPermission() === "default" || (pushPermission() === "granted" && !getDashboard(athleteId).pushSub)),
    icon: "🔔",
    title: "Mogen we je af en toe roepen?",
    html:
      para("Zet meldingen aan en je krijgt een seintje als:") +
      para("🔥 je streak in gevaar is<br>🏋️ je een sessie vergat te loggen<br>📋 je coach een nieuw programma klaarzet<br>🏆 je wedstrijd dichterbij komt") +
      para("Log je een tijdje niet, dan stoppen de trainingsherinneringen vanzelf."),
    ok: "Liever niet",
    action: {
      label: "Zet meldingen aan",
      run: async (athleteId) => {
        const r = await enablePush(athleteId); // asks right away: an iPhone only allows that straight from the tap
        showToast(r.ok ? "Notifications are on" : r.error ?? "Could not turn on notifications.", r.ok ? undefined : 5000);
        if (r.ok) document.querySelector("#pushRow")?.remove();
      },
    },
  },
  {
    // 2 Jan 2027 (v163): the app in Dutch. Only who hasn't chosen a language yet.
    id: "language-2027-01-02",
    until: "2027-03-31",
    when: () => !langChosen(),
    icon: "🌍",
    title: "Nu ook in het Nederlands",
    html: para("Je kan de app vanaf nu in het Nederlands gebruiken. Oefeningen en voeding houden hun eigen naam."),
    ok: "Hou Engels",
    action: { label: "Zet op Nederlands", run: () => setLang("nl") },
  },
];
const noticeFlag = (athleteId: string, id: string) => `ssc.athlete.notice.${id}.${athleteId}`;
const timesSeen = (flag: string): number => { try { return Number(localStorage.getItem(flag)) || 0; } catch { return 0; } };
/** Closed since the app was opened: what may be shown twice waits for the next opening. Kept for the session, because a new language or a new version opens the page again. */
const CLOSED = "ssc.notices.closed";
const closedNow = new Set<string>((() => { try { return JSON.parse(sessionStorage.getItem(CLOSED) ?? "[]") as string[]; } catch { return []; } })());
function unseenNotices(athleteId: string): Notice[] {
  const today = new Date().toISOString().slice(0, 10);
  return NOTICES.filter((n) => {
    if (today > n.until || (n.when && !n.when(athleteId))) return false;
    const flag = noticeFlag(athleteId, n.id);
    return !closedNow.has(flag) && timesSeen(flag) < (n.times ?? 1);
  });
}
function maybeNotices(athleteId: string): (() => void) | undefined {
  const queue = unseenNotices(athleteId);
  if (!queue.length) return undefined;
  const root = document.createElement("div");
  root.dataset.sscPopup = "notice";
  root.className = "n-shade";
  openSheet(root);
  const show = (n: Notice) => {
    fillSheet(root, `<div class="n-sheet n-msg">
      ${n.photo ? `<img class="pic" src="${n.photo.src}" alt="${n.photo.alt}">` : `<div class="em">${n.icon}</div>`}
      <h2>${n.title}</h2>
      <div class="body">${n.html}</div>
      ${n.action
        ? `<button data-act class="n-btn">${n.action.label}</button><button data-ok class="n-quiet">${n.ok}</button>`
        : `<button data-ok class="n-btn">${n.ok}</button>`}
    </div>`);
    root.querySelector("img.pic")?.addEventListener("error", (e) => (e.target as HTMLElement).remove()); // no connection: the words without the photo
  };
  show(queue[0]);
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest("[data-act]");
    if (!act && !t.closest("[data-ok]")) return;
    const done = queue.shift();
    if (done) { const flag = noticeFlag(athleteId, done.id); closedNow.add(flag); try { sessionStorage.setItem(CLOSED, JSON.stringify([...closedNow])); } catch { /* only for this page then */ } try { localStorage.setItem(flag, String(timesSeen(flag) + 1)); } catch { /* ignore */ } }
    if (act && done?.action) {
      closeSheet(root, true); // any remaining notices show on the next open
      done.action.run(athleteId);
      return;
    }
    if (queue.length) show(queue[0]);
    else closeSheet(root, true);
  });
  document.body.appendChild(root);
  return () => root.remove();
}

function pickAvatar(athleteId: string, onDone?: () => void) {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "image/*";
  inp.onchange = () => {
    const file = inp.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 220; // square, compressed — small enough for localStorage
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        setAthleteInfo(athleteId, { avatar: canvas.toDataURL("image/jpeg", 0.82) });
        onDone?.();
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };
  inp.click();
}

/** Double-tap a PR to set its starting number; logged lifts still win. */
function editPrBaseline(athleteId: string, valueSpan: HTMLElement, lift: "squat" | "bench" | "deadlift") {
  const current = (valueSpan.textContent ?? "").replace(/[^0-9.,]/g, "").trim();
  const inp = document.createElement("input");
  inp.value = current;
  inp.inputMode = "decimal";
  inp.className = "n-edit";
  valueSpan.style.display = "none";
  valueSpan.parentElement?.insertBefore(inp, valueSpan.nextSibling);
  inp.focus();
  inp.select();
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    const v = inp.value.trim();
    inp.remove();
    valueSpan.style.display = "";
    if (commit && v && v !== current) {
      const name = lift === "bench" ? "bench" : lift;
      if (window.confirm(T`Set your ${name} PR to ${v} kg?\n\nYour logged lifts always count — this only sets your starting number.`)) {
        setPrBaseline(athleteId, lift, v);
      }
    }
  };
  inp.addEventListener("blur", () => finish(true));
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") inp.blur();
    if (e.key === "Escape") finish(false);
  });
}

type EditField = "age" | "goalClass" | "trainingAge";

/** "4 YR" as it is stored, shown in Dutch as "4 jaar". */
const ageOfTraining = (s: string) => (lang === "nl" ? s.replace(/\s*(YRS?|YEARS?)\.?$/i, " jaar") : s);

function openTileEditor(athleteId: string, span: HTMLElement, field: EditField, kind: "text" | "select") {
  const current = (span.textContent ?? "").trim();
  const parent = span.parentElement;
  if (!parent) return;
  let editor: HTMLInputElement | HTMLSelectElement;
  if (kind === "select") {
    const sel = document.createElement("select");
    const sex = getDashboard(athleteId).athlete.sex;
    (IPF_CLASSES[sex] ?? IPF_CLASSES.female).forEach((c) => {
      const o = document.createElement("option");
      o.value = c;
      o.textContent = c;
      if (c.toUpperCase() === current.toUpperCase()) o.selected = true;
      sel.appendChild(o);
    });
    editor = sel;
  } else {
    const inp = document.createElement("input");
    inp.type = "text";
    inp.value = current;
    inp.size = 6;
    editor = inp;
  }
  editor.className = "n-edit";
  span.style.display = "none";
  parent.appendChild(editor);
  editor.focus();

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    const revert = () => {
      editor.remove();
      span.style.display = "";
    };
    const raw = editor.value.trim();
    if (raw === current) return revert();
    let saveVal = raw;
    if (field === "age") {
      const n = parseInt(raw, 10);
      if (!isFinite(n) || n < 10 || n > 99) {
        alert(T("Enter an age between 10 and 99."));
        return revert();
      }
      saveVal = String(n);
    } else if (field === "trainingAge") {
      const n = parseFloat(raw.replace(",", ".").replace(/[^0-9.]/g, ""));
      if (!isFinite(n) || n < 0 || n > 60) {
        alert(T("Enter a training age between 0 and 60 years."));
        return revert();
      }
      saveVal = `${n} YR`;
    }
    if (saveVal && saveVal !== current && confirm(T`Save "${saveVal}" to your profile?`)) {
      setAthleteInfo(athleteId, { [field]: saveVal } as Partial<DashboardData["athlete"]>);
    }
    revert();
  };
  editor.addEventListener("blur", finish);
  if (kind === "select") editor.addEventListener("change", finish);
  else
    editor.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") editor.blur();
    });
}

/**
 * Double-tap the "Best comp total" value to self-report it (the coach can still
 * override, and OpenIPF sync comes later). Athlete-entered totals are flagged in
 * the note so it's clear where the number came from.
 */
function editCompTotal(athleteId: string, span: HTMLElement) {
  const current = (span.textContent ?? "").trim();
  const parent = span.parentElement;
  if (!parent) return;

  const inp = document.createElement("input");
  inp.type = "text";
  inp.value = current === "—" ? "" : current;
  inp.size = 6;
  inp.placeholder = "kg";
  inp.className = "n-edit";
  span.style.display = "none";
  parent.appendChild(inp);
  inp.focus();

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    const revert = () => {
      inp.remove();
      span.style.display = "";
    };
    const raw = inp.value.trim();
    // Empty clears the total back to "no meet yet".
    if (raw === "") {
      if (current !== "—" && confirm(T("Clear your best competition total?")))
        setCompTotal(athleteId, "—", "First competition still to come");
      return revert();
    }
    const n = parseFloat(raw.replace(",", ".").replace(/[^0-9.]/g, ""));
    if (!isFinite(n) || n <= 0 || n > 1500) {
      alert(T("Enter a total between 1 and 1500 kg."));
      return revert();
    }
    // Belgian locale: comma decimal, drop a trailing ,0.
    const display = Number.isInteger(n) ? String(n) : String(n).replace(".", ",");
    if (display !== current && confirm(T`Save ${display} kg as your best competition total?`))
      setCompTotal(athleteId, display, "Self-entered · confirm at your next meet");
    revert();
  };
  inp.addEventListener("blur", finish);
  inp.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Enter") inp.blur();
  });
}

function setupTileEditing(host: HTMLElement, athleteId: string) {
  const fields: { id: string; field: EditField; kind: "text" | "select" }[] = [
    { id: "tileAgeVal", field: "age", kind: "text" },
    { id: "tileGoalVal", field: "goalClass", kind: "select" },
    { id: "tileTaVal", field: "trainingAge", kind: "text" },
  ];
  fields.forEach(({ id, field, kind }) => {
    const span = host.querySelector<HTMLElement>(`#${id}`);
    const tile = span?.parentElement?.parentElement;
    if (!span || !tile) return;
    tile.style.cursor = "pointer";
    tile.title = T("Double-tap to edit");
    tile.addEventListener("dblclick", () => openTileEditor(athleteId, span, field, kind));
  });
}

export function wireDashboard(
  host: HTMLElement,
  athleteId: string,
  onOpenBw: () => void,
  onOpenTraining: () => void,
  onOpenProgress: (lift: string) => void,
): () => void {
  applyModel(host, getDashboardModel(athleteId));

  const ext = host.querySelector<HTMLElement>("#externals");
  if (ext) wireExternals(ext, athleteId);

  // Next-session card opens the training screen.
  host.querySelector<HTMLElement>("#nextSessionBtn")?.addEventListener("click", onOpenTraining);

  // Each PR row: single tap opens its progress page; double tap edits the
  // starting number (a logged lift always still wins — auto-update is kept).
  let prTimer: number | null = null;
  host.querySelector<HTMLElement>("#prRows")?.addEventListener("click", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-lift]");
    const lift = row?.dataset.lift;
    if (!lift) return;
    if (prTimer != null) {
      window.clearTimeout(prTimer);
      prTimer = null;
      const span = row!.querySelector<HTMLElement>("[data-pr-value]");
      if (span) editPrBaseline(athleteId, span, lift as "squat" | "bench" | "deadlift");
    } else {
      prTimer = window.setTimeout(() => { prTimer = null; onOpenProgress(lift); }, 250);
    }
  });

  // Note to coach: type in the box and SEND — it saves, syncs, and confirms.
  host.querySelector<HTMLElement>("#sendNoteBtn")?.addEventListener("click", () => {
    const ta = host.querySelector<HTMLTextAreaElement>("#noteToCoach");
    const text = ta?.value.trim() ?? "";
    if (!text) return;
    sendNoteToCoach(athleteId, text);
    if (ta) ta.value = "";
    const msg = host.querySelector<HTMLElement>("#noteSentMsg");
    if (msg) {
      msg.style.display = "block";
      pop(msg, 0.9);
      window.setTimeout(() => { msg.style.display = "none"; }, 2600);
    }
  });

  // Bodyweight: tap the chart to open the weight page; the weigh-in of today is the card it shares with that page and Nutrition.
  host.querySelector<HTMLElement>("#bwOpen")?.addEventListener("click", onOpenBw);
  const unWeighIn = mountWeighIn(host.querySelector<HTMLElement>("#bwToday"), athleteId);

  // Double-tap the profile tiles (age, goal class, training age) to edit.
  setupTileEditing(host, athleteId);
  // Double-tap the best comp total to self-report it.
  const compSpan = host.querySelector<HTMLElement>("#compTotalVal");
  const compTile = compSpan?.parentElement?.parentElement;
  if (compSpan && compTile) {
    compTile.style.cursor = "pointer";
    compTile.title = T("Double-tap to edit");
    compTile.addEventListener("dblclick", () => editCompTotal(athleteId, compSpan));
  }
  // Double-tap the avatar to pick a new profile picture.
  host.querySelector<HTMLElement>("#profilePic")?.addEventListener("dblclick", () => pickAvatar(athleteId));

  const unBlockTile = mountBlockNotesTile(host, athleteId);
  const unThemeWidget = mountLookRow(host);
  const unCalWidget = mountCalendarWidget(host, athleteId);
  // One-time notices (profile reset, release notes); the avatar nudge waits its turn
  // so two popups never stack.
  const unDataNotice = maybeNotices(athleteId);
  // A new Loom from the coach comes next (also re-checked when synced data arrives).
  const loomShown = !unDataNotice && maybeLoomNotice(athleteId);
  // Friendly one-time nudge to add a profile picture (only if they have none).
  const unAvatarPrompt = unDataNotice || loomShown ? undefined : maybeAvatarPrompt(athleteId, !!getDashboardModel(athleteId).athlete.avatar);

  const offChart = drawOnSight(host.querySelector("#bwSvg"));
  const unsub = subscribeDashboard(() => { applyModel(host, getDashboardModel(athleteId)); if (ext) renderExternals(ext, athleteId); unBlockTile.refresh(); maybeLoomNotice(athleteId); });
  return () => {
    unsub();
    unWeighIn();
    offChart();
    unThemeWidget();
    unCalWidget();
    unAvatarPrompt?.();
    unDataNotice?.();
    unBlockTile.remove();
    closeLoomNotice();
  };
}

/**
 * "Block notes" tile under Competitions / Team shop, plus the header block label:
 * both open the athlete's blocks with the coach's notes. The subtitle flags when the
 * current block has notes.
 */
function mountBlockNotesTile(host: HTMLElement, athleteId: string): { refresh: () => void; remove: () => void } {
  const row = host.querySelector<HTMLElement>("#competitionsBtn")?.parentElement;
  const mk = (id: string) => { const b = document.createElement("button"); b.id = id; b.className = "n-tile"; return b; };
  const tile = mk("blockNotesBtn");
  const gymTile = mk("myGymBtn");
  const fill = (ic: "book" | "pin", t: string, sub: string, strong = false) => `${icon(ic)}<span style="min-width:0"><b>${t}</b><span class="n-s${strong ? " n-acc" : ""}">${escapeHtml(sub)}</span></span>`;
  const refresh = () => {
    const cur = currentBlock(blocksFor(athleteId));
    const fresh = cur && noteHasContent(cur.note);
    tile.innerHTML = fill("book", T("Block notes"), fresh ? T("Notes from your coach") : cur ? soft(cur.name) : T("Your blocks"), !!fresh);
    const { gyms, mainId } = getGyms(athleteId);
    const main = gyms.find((g) => g.id === mainId);
    gymTile.innerHTML = main
      ? fill("pin", gyms.length > 1 ? T("My gyms") : T("My gym"), `${main.name}${gyms.length > 1 ? T`, +${gyms.length - 1} more` : main.city ? `, ${main.city}` : ` (${GYM_TYPE_SHORT[main.type]})`}`)
      : fill("pin", T("My gym"), T("Add your main gym"), true);
  };
  refresh();
  tile.addEventListener("click", () => openBlockNotes(athleteId));
  gymTile.addEventListener("click", () => openGyms(athleteId, refresh));
  row?.append(tile, gymTile);
  const label = host.querySelector<HTMLElement>("#blockLabel");
  const onLabel = () => openBlockNotes(athleteId);
  if (label) { label.style.cursor = "pointer"; label.addEventListener("click", onLabel); }
  return { refresh, remove: () => { tile.remove(); gymTile.remove(); label?.removeEventListener("click", onLabel); } };
}

const CAL_MONTHS = [T("January"), T("February"), T("March"), T("April"), T("May"), T("June"), T("July"), T("August"), T("September"), T("October"), T("November"), T("December")];
const calIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Dashboard calendar widget: a live month view of the program the coach has laid
 * out for this athlete — training days (filled), logged days (blue), rest days
 * (plain), today (ringed) — plus a ★ on any competition they've opted into, and a
 * short "next up" line for upcoming meets. Read-only; months page with ‹ ›.
 */
function mountCalendarWidget(host: HTMLElement, athleteId: string): () => void {
  const anchor = host.querySelector("#calAnchor") ?? host.querySelector("#sentNotesWrap");
  if (!anchor) return () => {};
  const today = calIso(new Date());
  const now = new Date();
  let view = { y: now.getFullYear(), m: now.getMonth() };

  const widget = document.createElement("div");
  widget.className = "n-sec";

  const render = () => {
    const cells = getMonthFor(athleteId, view.y, view.m, today);
    const d = getDashboard(athleteId);
    const comps = (d.competitions ?? []).filter((c) => (d.optedInComps ?? []).includes(c.id) && !meetIsOver(c, today));
    const compByDate: Record<string, { name: string; date: string }> = {};
    comps.forEach((c) => meetDays(c).forEach((day) => { compByDate[day] = c; }));
    const hasTraining = cells.some((c) => c.date && c.status !== "rest");

    const grid = cells
      .map((c) => {
        if (!c.date) return `<div></div>`;
        const comp = compByDate[c.date];
        const cls = [c.status === "logged" ? "on" : c.status === "part" ? "part" : c.status === "training" ? "plan" : "", comp ? "meet" : "", c.isToday ? "today" : ""].join(" ");
        return `<span class="${cls}" title="${comp ? escapeHtml(comp.name) : ""}">${Number(c.date.slice(-2))}${comp ? `<sup class="n-acc">★</sup>` : ""}</span>`;
      })
      .join("");

    const upcoming = comps.filter((c) => meetAhead(c, today)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 2);
    const compLine = upcoming
      .map((c) => {
        const when = meetCountdown(c, today) || T`${CAL_MONTHS[Number(c.date.slice(5, 7)) - 1]}, date TBD`;
return `<div class="n-between" style="margin-top:8px"><span style="font-weight:600">★ ${escapeHtml(c.name)}</span><span class="n-2">${when}</span></div>`;
      })
      .join("");

    widget.innerHTML = `
      <div class="n-head"><h2>${CAL_MONTHS[view.m]}${view.y === now.getFullYear() ? "" : ` ${view.y}`}</h2><span style="display:flex;gap:6px"><button data-cw="prev" class="n-round" aria-label="${T("Previous month")}">${icon("back")}</button><button data-cw="next" class="n-round" aria-label="${T("Next month")}">${icon("go")}</button></span></div>
      <div class="n-cal n-num">${DAY_LETTERS.map((w) => `<span class="h">${w}</span>`).join("")}${grid}</div>
      ${hasTraining ? "" : `<p class="n-s" style="margin-top:10px">${T("No sessions planned this month yet.")}</p>`}
      <div class="n-key n-s"><span><i style="background:var(--n-tint)"></i>${T("Logged")}</span><span><i class="part"></i>${T("Partly")}</span><span><i style="border:1.5px solid var(--n-faint)"></i>${T("Planned")}</span><span><span class="n-acc">★</span>${T("Competition")}</span></div>
      ${compLine ? `<div style="margin-top:14px">${compLine}</div>` : ""}`;
  };
  render();
  anchor.insertAdjacentElement("afterend", widget);

  const onClick = (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cw]");
    if (!b) return;
    if (b.dataset.cw === "prev") { view.m--; if (view.m < 0) { view.m = 11; view.y--; } }
    else { view.m++; if (view.m > 11) { view.m = 0; view.y++; } }
    render();
  };
  widget.addEventListener("click", onClick);
  const unsub = subscribeDashboard(render);
  return () => { widget.remove(); unsub(); };
}

/** Light or dark and the accent colour, at the bottom of the dashboard. */
function mountLookRow(host: HTMLElement): () => void {
  const rows = host.querySelector("#settingsRows");
  if (!rows) return () => {};
  const row = document.createElement("button");
  row.className = "n-row";
  const fill = () => { row.innerHTML = `${icon("brush")}<span class="t">${T("Appearance")}</span><span class="n-s">${lookName()}</span>${icon("go", "go")}`; };
  fill();
  row.addEventListener("click", () => openAppearance(fill));
  const talk = document.createElement("button");
  talk.className = "n-row"; talk.id = "langRow";
  talk.innerHTML = `${icon("globe")}<span class="t">${T("Language")}</span><span class="n-s">${LANGS[lang]}</span>${icon("go", "go")}`;
  talk.addEventListener("click", openLanguage);
  rows.prepend(row, talk);
  return () => { row.remove(); talk.remove(); };
}
