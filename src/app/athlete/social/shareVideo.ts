import { T } from "../../../lib/i18n";
import { exerciseBests, getDashboard, getSessionFor, sessionGymFor } from "../../../lib/data/athleteData";
import { exName, standardName } from "../../../lib/program/exerciseNames";
import { prOf, prText, shareable, type Pr, type SharedSet } from "../../../lib/social/shared";
import { share } from "../../../lib/social/social";
import { MAX_SECONDS, openVideo, shrink, VideoError } from "../../../lib/social/video";
import { icon } from "../icons";
import { closeSheet, openSheet } from "../motion";
import { showToast } from "../toast";
import { rpeText, setText, videoWhy } from "./setText";
import "./social.css";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Share a logged set of this exercise with a video: choose the set, choose the video, share. Nothing in the log changes. */
export function openShareVideo(athleteId: string, date: string, ei: number): void {
  const ex = getSessionFor(athleteId, date).exercises[ei], sets = ex ? shareable(ex) : [];
  if (!sets.length) return;
  const prs = new Map<string, Pr>(), start = getDashboard(athleteId).prs ?? [];
  const prFor = (s: SharedSet): Pr => {
    if (!prs.has(s.key)) prs.set(s.key, prOf(ex, s, exerciseBests(athleteId, sessionGymFor(athleteId, date), { date, key: s.key }), (l) => parseFloat(start.find((p) => (p.key ?? p.lift.toLowerCase()).startsWith(l === "deadlift" ? "dead" : l))?.value.replace(",", ".") ?? "") || 0));
    return prs.get(s.key)!;
  };
  let set = sets[sets.length - 1], ready = false, stop: AbortController | null = null; // the last one is the one that was just filmed
  const sheet = document.createElement("div");
  sheet.className = "n-shade";
  sheet.innerHTML = `<div class="n-sheet so-share" role="dialog" aria-modal="true" aria-label="${T("Share a set")}">
      <div class="n-head"><h2>${T("Share a set")}</h2><button type="button" data-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      ${sets.length > 1 ? `<div class="n-seg" role="group" aria-label="${T("Which set")}">${sets.map((s) => `<button type="button" data-set="${s.key}">${sets.length > 4 ? s.n : T`Set ${s.n}`}</button>`).join("")}</div>` : ""}
      <div class="so-set"><b>${esc(exName(ex.name))}</b><span class="n-num" data-line></span></div>
      <button type="button" class="so-pick" data-pick><span class="c-ic c-coral">${icon("film")}</span><b>${T("Choose a video")}</b><span class="n-s">${T`Up to ${MAX_SECONDS} seconds`}</span></button>
      <div class="so-view" hidden><video playsinline muted loop preload="auto"></video><canvas hidden></canvas><button type="button" class="n-link" data-pick>${T("Another video")}</button></div>
      <input class="n-field" data-note maxlength="200" autocomplete="off" enterkeyhint="done" aria-label="${T("A message with it, optional")}" placeholder="${T("A message with it, optional")}">
      <p class="n-s so-err" role="alert" hidden></p>
      <p class="n-s" data-about></p>
      <button type="button" class="n-btn" data-send disabled><span class="so-bar"></span><span data-t>${T("Share with the team")}</span></button>
      <input type="file" accept="video/*" hidden>
    </div>`;
  const $ = <E extends HTMLElement>(s: string) => sheet.querySelector<E>(s)!;
  const file = $<HTMLInputElement>("input[type=file]"), video = $<HTMLVideoElement>("video"), canvas = $<HTMLCanvasElement>("canvas"), send = $<HTMLButtonElement>("[data-send]"), err = $(".so-err"), view = $(".so-view"), about = $("[data-about]"), bar = $(".so-bar");
  const say = (t: string) => { send.querySelector("[data-t]")!.textContent = t; };
  const fail = (t: string) => { err.hidden = !t; err.textContent = t; };
  const choose = () => {
    sheet.querySelectorAll<HTMLElement>("[data-set]").forEach((b) => { b.classList.toggle("on", b.dataset.set === set.key); b.setAttribute("aria-pressed", String(b.dataset.set === set.key)); });
    const pr = prText(prFor(set), set.reps);
    $("[data-line]").innerHTML = `${esc(setText(set))} ${esc(rpeText(set.rpe))}${pr ? `<i class="so-pr">${icon("cup")}${pr}</i>` : ""}`;
  };
  const idle = () => {
    send.disabled = !ready; say(T("Share with the team")); bar.style.transform = "scaleX(0)"; canvas.hidden = true; video.hidden = false;
    view.querySelector<HTMLElement>("[data-pick]")!.hidden = false; sheet.querySelectorAll<HTMLButtonElement>("[data-set]").forEach((b) => { b.disabled = false; });
    about.textContent = T("Everyone who trains with a Specific Strength coach can see this, for 20 days. The sound is left out. Hold your video in Socials to take it down.");
  };
  const clear = () => { if (video.src) { URL.revokeObjectURL(video.src); video.removeAttribute("src"); video.load(); } };
  const leave = () => {
    if (stop && !confirm(T("Stop sharing this video?"))) return;
    stop?.abort(); stop = null; clear(); closeSheet(sheet, true);
  };

  file.addEventListener("change", async () => {
    const f = file.files?.[0]; file.value = "";
    if (!f) return;
    fail(""); ready = false; clear(); send.disabled = true; say(T("Opening the video…"));
    view.hidden = false; $(".so-pick").hidden = true;
    try { await openVideo(video, f); ready = true; void video.play().catch(() => {}); }
    catch (e) { clear(); view.hidden = true; $(".so-pick").hidden = false; fail(videoWhy(e instanceof VideoError ? e : new VideoError("unreadable"))); }
    if (sheet.isConnected) idle();
  });

  const go = async () => {
    if (!ready || stop) return;
    if (!navigator.onLine) { fail(T("You are offline. Sharing a video needs internet.")); return; }
    const mine = (stop = new AbortController()), s = set, part = (from: number, size: number) => (p: number) => { bar.style.transform = `scaleX(${from + p * size})`; };
    let awake: { release: () => Promise<void> } | null = null;
    fail(""); send.disabled = true; canvas.hidden = false; video.hidden = true; view.querySelector<HTMLElement>("[data-pick]")!.hidden = true;
    sheet.querySelectorAll<HTMLButtonElement>("[data-set]").forEach((b) => { b.disabled = true; });
    say(T("Preparing the video…")); about.textContent = T("This takes about as long as the video. Keep the app open.");
    try {
      const made = shrink(video, canvas, part(0, 0.6), mine.signal); // first: a phone only plays while the tap is fresh
      void (navigator as { wakeLock?: { request: (k: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen").then((l) => { awake = l; if (stop !== mine) void l.release(); }).catch(() => {});
      const r = await made;
      say(T("Sending…"));
      await share({ day: date, exercise: standardName(ex.name).slice(0, 80), kg: s.kg, reps: s.reps, secs: s.secs, rpe: s.rpe, pr: prFor(s), sets: null, note: $<HTMLInputElement>("[data-note]").value.trim() || null }, r, part(0.6, 0.4), mine.signal);
      stop = null; clear(); closeSheet(sheet, true); showToast(T("Shared with the team. You find it under Socials."));
    } catch (e) {
      if (stop !== mine) return; // closed
      stop = null; idle();
      fail(videoWhy(e));
      void video.play().catch(() => {});
    } finally { void (awake as { release: () => Promise<void> } | null)?.release().catch(() => {}); }
  };

  sheet.addEventListener("click", (e) => {
    const at = e.target as HTMLElement, to = at.closest<HTMLElement>("[data-set]")?.dataset.set;
    if (to) { set = sets.find((s) => s.key === to)!; choose(); }
    else if (at.closest("[data-pick]")) file.click();
    else if (at.closest("[data-send]")) void go();
    else if (at.closest("[data-close]") || (at === sheet && !stop)) leave();
  });
  choose(); idle();
  document.body.appendChild(sheet);
  openSheet(sheet);
}
