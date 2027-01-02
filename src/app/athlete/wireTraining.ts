import { DAY_LETTERS, known, LOCALE, T } from "../../lib/i18n";
import { appRect } from "./upright";
import { exName, nameKey } from "../../lib/program/exerciseNames";
import {
  getSessionFor,
  getWeekFor,
  getMonthFor,
  getDashboardModel,
  logSet,
  logCardio,
  rateAsPlanned,
  setSessionMeta,
  subscribeDashboard,
  isDateWeekLocked,
  weekCompletionPct,
  getDashboard,
  getAthleteEvents,
  eventsByDate,
  setSessionChoice,
  exerciseBests,
  bestLabel,
  repMaxRows,
  athleteHasProgramOn,
  getGyms,
  painUsedOn,
  setExerciseSkipped,
  sessionGymFor,
  setSessionGym,
  type ExBest,
} from "../../lib/data/athleteData";
import { addDays, CARDIO_DISCIPLINES, openRpes, openWork, parseLoadRange, plannedRpe, prescribedKg, setLogged, setNotDone, type Session, type SessionExercise, type LoggedSet, type SetLog } from "../../lib/program/program";
import { fmtKg } from "../../lib/calc/records";
import { columns, notDoneRow, notesShown, restButton, sessionBar, toggleNotes } from "./trainPage";
import { showShareSheet } from "./shareSession";
import { showToast } from "./toast";
import { buildSlider, repsSpan } from "./slider";
import { openBlockNotes, maybeLoomNotice, closeLoomNotice } from "./blockNotesSheet";
import { pickSessionGym } from "./gymSheet";
import { icon } from "./icons";
import { soft } from "./softText";
import { socialKnown } from "../../lib/social/social";
import { shareable } from "../../lib/social/shared";
import { openShareVideo } from "./social/shareVideo";
import { closeSheet, confetti, fillSheet, openSheet, reducedMotion, repaint } from "./motion";

/**
 * Wires the session-log screen: the week strip, the session title with a calendar
 * trigger, the exercise accordion with per-set reps / RPE / kg / notes logging, and
 * the pain / session-RPE / finish dock. Look: look.css (n-*); motion: motion.ts.
 */

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const MAX_SET_KG = 600; // anything heavier is a mistype
const DAY1 = [DAY_LETTERS[6], ...DAY_LETTERS.slice(0, 6)];
const DAY_FULL = [T("Sunday"), T("Monday"), T("Tuesday"), T("Wednesday"), T("Thursday"), T("Friday"), T("Saturday")];
const MONTHS = [T("January"), T("February"), T("March"), T("April"), T("May"), T("June"), T("July"), T("August"), T("September"), T("October"), T("November"), T("December")];
const RPE_VALUES = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]; // 4–10 in 0.5 steps
const fmtRpeShort = (v: number) => String(v).replace(".", ","); // 8 → "8", 8.5 → "8,5"
const iso = (d: Date) => d.toISOString().slice(0, 10);
const parseKg = (s: string) => parseFloat(s.replace(",", ".").replace(/[^0-9.]/g, ""));

// The coach's prescribed target for a set: a fixed load, a %1RM, an RPE, or
// "to failure" (no number — push until you can't).
function targetShort(st: { targetRpe: string; targetLoad?: string; targetPercent?: string; toFailure?: boolean; timed?: boolean; holdSeconds?: string }): string {
  if (st.timed) return st.holdSeconds ? `${st.holdSeconds} s` : T("for time");
  if (st.toFailure) return T("to failure");
  if (st.targetLoad) return `${st.targetLoad} kg`;
  if (st.targetPercent) return `${st.targetPercent}%`;
  if (st.targetRpe) return `RPE ${st.targetRpe}`;
  return "";
}

function prescription(ex: SessionExercise): string {
  const s = ex.sets;
  if (!s.length) return "";
  // AMRAP: no rep target — show the load + goal, not a "× reps".
  if (s[0].amrap) {
    const goal = [s[0].targetLoad ? `${s[0].targetLoad} kg` : "", s[0].targetRpe ? `RPE ${s[0].targetRpe}` : ""].filter(Boolean).join(` ${T("at")} `);
    return `${s.length} × AMRAP${goal ? `, ${goal}` : ""}`;
  }
  const t = targetShort(s[0]);
  const same = s.every((x) => x.targetReps === s[0].targetReps && targetShort(x) === t);
  return same ? `${s.length} × ${s[0].targetReps}${t ? (/^\d|^RPE/.test(t) ? `${s[0].targetReps ? ` ${T("at")}` : ""} ${t}` : ` ${t}`) : ""}` : T`${s.length} sets`;
}

// --- markup builders ---------------------------------------------------------

/** The week strip: ‹, seven days (letter, date, dot), ›. Dot = training, green = done. */
function dayStrip(week: ReturnType<typeof getWeekFor>, selected: string, arrows = true): string {
  const wk = (dir: number) => arrows ? `<button data-week="${dir}" class="wk" aria-label="${T`${dir < 0 ? T("Previous") : T("Next")} week`}">${icon(dir < 0 ? "back" : "go", "sm")}</button>` : "";
  const days = week.map((d) => {
    const cls = [d.date === selected ? "on" : "", d.rest ? "" : "tr", d.status === "done" ? "dn" : d.status === "started" ? "pt" : ""].filter(Boolean).join(" ");
    const what = d.rest ? T("rest") : `${soft(d.name)}${d.status === "done" ? T(", done") : d.status === "started" ? T(", partly logged") : ""}`;
    return `<button data-day="${d.date}" class="${cls}" aria-label="${DAY_FULL[d.weekday]} ${Number(d.date.slice(8))}, ${escapeHtml(what)}">${DAY1[d.weekday]}<b class="n-num">${Number(d.date.slice(8))}</b><i></i></button>`;
  }).join("");
  return `<div class="n-days">${wk(-1)}${days}${wk(1)}</div>`;
}

/** Sets that still need an RPE (a failed or timed set never does). */
const unrated = (ex: SessionExercise) => ex.sets.filter((st) => st.requiresRpe && !st.timed && st.rpe == null && !st.failed && !setNotDone(st)).length;
/** Sets still to log: not the ones logged, not the ones marked as not done. */
const toDo = (ex: SessionExercise) => ex.sets.filter((st) => !setLogged(st) && !setNotDone(st)).length;


function setRow(ex: SessionExercise, st: LoggedSet, si: number, locked: boolean, showLast: boolean): string {
  // The set's own log key — "0_1" for the planned session, "B0_1" / "P0_1" for Option B
  // or the pain alternative — so each session's sets are stored and read in one place.
  const key = st.key;
  const lwNum = st.lastWeekKg ?? NaN;
  const loadNum = st.targetLoad ? parseFloat(st.targetLoad.replace(",", ".")) : NaN;
  // Advisory suggested load (RPE / % rows) — a starting hint, never a cap.
  const sugNum = st.targetSuggest ? parseFloat(st.targetSuggest.replace(",", ".")) : NaN;
  // A fixed load: the athlete may only go lighter (capped). The coach may write a
  // single value ("105") or a range ("80-90") — cap at the top, floor at the low end.
  const range = st.fixedLoad ? parseLoadRange(st.targetLoad) : null;
  const capKg = range ? range.hi : NaN; // hard cap (they can match it or go lighter)
  const minKg = range ? range.lo : NaN; // low end of the range (or the single value)
  // Any fixed-load set gets a one-tap DONE (single value, range, or a backoff's
  // computed load). "Done" logs the prescribed load (the low end for a range) so
  // the athlete never has to retype a number that's already on screen.
  const hasFixed = !!range && isFinite(capKg);
  const doneKg = range ? range.lo : NaN; // the prescribed / low-end weight the RPE tap logs
  // Seed steppers/↺ from the logged weight, else the coach's fixed load or suggestion, else last week.
  const seed = st.weightKg ?? ex.sets[si - 1]?.weightKg ?? (isFinite(loadNum) ? loadNum : isFinite(sugNum) ? sugNum : isFinite(lwNum) ? lwNum : "");
  const logged = st.weightKg != null && !st.prefill;
  // A fixed load is always on screen — also on Option B, the pain session and back-offs,
  // which carry no prefill. It only counts once the athlete confirms or changes it.
  const val = logged ? fmtKg(st.weightKg!) : hasFixed ? fmtKg(doneKg) : st.weightKg != null ? fmtKg(st.weightKg) : "";
  const dis = locked ? "disabled" : "";
  const ro = locked ? "readonly" : "";
  const n = si + 1;
  const num = (on: boolean, half = false) => `<span class="n-n${half ? " half" : ""}" data-tick="${key}" data-on="${on ? 1 : 0}">${on ? icon("check") : n}</span>`;
  const notes = (ph: string) => `<input data-note="${key}" ${ro} class="n-notes" placeholder="${ph}" aria-label="${T`Set ${n} notes`}" value="${escapeHtml(st.note)}">`;

  // Timed / hold set — no weight to log; the athlete just marks it done (they can
  // add a kg if it was weighted).
  if (st.timed) {
    const hold = st.holdSeconds || st.targetReps || "";
    const on = st.done || st.heldSeconds != null;
    const secVal = st.heldSeconds != null ? String(st.heldSeconds) : "";
    return `<div class="n-st"><div class="n-g n-num">${num(on)}
        <label class="n-c ${st.heldSeconds != null ? "set" : ""}" style="grid-column:span 2"><input data-secs="${key}" ${ro} inputmode="numeric" placeholder="${escapeHtml(hold) || T("sec")}" aria-label="${T`Set ${n} seconds held`}" value="${secVal}"><small>${T`seconds held${hold && secVal ? T`, goal ${escapeHtml(hold)}` : ""}`}</small></label>
        <input data-wi="${key}" ${ro} class="n-c ${val ? "set" : ""}" inputmode="decimal" placeholder="+ kg" aria-label="${T`Set ${n} added weight`}" value="${val}">
        <button data-done="${key}" ${dis} class="n-same ck ${on ? "on" : ""}" aria-label="${T`Mark set ${n} done without a time`}">${icon("check")}</button>
      </div>${st.note ? notes(T("Notes")) : ""}</div>`;
  }

  // Not done: one quiet line, with a way back.
  if (setNotDone(st)) return notDoneRow(st, n, dis, notes(T("Notes")));
  if (setNotDone(st)) return `<div class="n-st"><div class="n-g n-num"><span class="n-n" data-tick="${key}" data-on="0">${n}</span><span class="n-c off">${T("Not done")}</span><button data-undone="${key}" ${dis} class="n-link">${T("Undo")}</button></div>${st.note ? `<div class="n-under wide">${notes(T("Notes"))}</div>` : ""}</div>`;

  // One line per set: number (a tick once logged) · reps · RPE · kg · ↺ or ✓. A soft
  // grey field is something to fill in; plain text is the coach's prescription.
  const hasWeight = (st.weightKg != null && !st.prefill) || st.failed || st.done;
  const rpeOk = !st.requiresRpe || st.rpe != null || st.failed; // a failed attempt needs no RPE
  const entered = st.amrap ? st.repsDone != null : hasWeight;
  const isLogged = entered && rpeOk;
  const partial = entered && !rpeOk;
  // Fixed load / %1RM: the load is known, so rating RPE (or ✓) also logs it.
  const rpePrimary = hasFixed || !!st.percentOfMax || !!st.targetPercent;
  const rpeFixKg = hasFixed ? doneKg : isFinite(sugNum) ? sugNum : NaN;
  const fixAttr = isFinite(rpeFixKg) ? `data-fixkg="${rpeFixKg}"` : "";
  const at = (v: string) => `<span><i class="at">@</i>${v}</span>`; // an RPE always reads "@8", so it can't pass for reps
  const cell = (cls: string, main: string, small = "") => `class="n-c ${cls}">${main}${small ? `<small>${small}</small>` : ""}`;

  // REPS — one tap to log what was actually done; until then the prescription.
  const tgtLow = repsLowOf(st.targetReps);
  const less = st.repsDone != null && isFinite(tgtLow) && st.repsDone < tgtLow;
  const differs = st.repsDone != null && !st.amrap && String(st.repsDone) !== String(st.targetReps).trim();
  const reps = `<button data-repsedit="${key}" aria-label="${T`Set ${n} reps done`}" ${st.repsDone == null
      ? st.amrap ? cell("need", "?", T("max reps")) : cell(isLogged ? "set" : "", escapeHtml(st.targetReps))
      : cell(less ? "less" : "set", String(st.repsDone), differs ? T`of ${escapeHtml(st.targetReps)}` : "")}</button>`;

  // RPE — a field only when the coach asks for it; otherwise the target as information.
  let rpe: string;
  const rpeBtn = `<button data-rpeopen="${key}" ${fixAttr} data-goal="${escapeHtml(st.targetRpe || "")}" aria-label="${T`Set ${n} RPE`}" `;
  if (st.failed) rpe = `${rpeBtn}${cell("fail", T("Fail"))}</button>`;
  else if (st.requiresRpe && st.rpe != null) rpe = `${rpeBtn}${cell("rpe", at(fmtRpeShort(st.rpe)), st.targetRpe && st.targetRpe !== String(st.rpe) ? T`goal ${escapeHtml(st.targetRpe.replace(/\./g, ","))}` : "")}</button>`;
  else if (st.requiresRpe) rpe = `${rpeBtn}${cell(partial ? "now" : "need", st.targetRpe ? at(escapeHtml(st.targetRpe.replace(/\./g, ","))) : T("Rate"))}</button>`;
  else rpe = `<span ${cell("info", st.toFailure ? T("Fail") : st.targetRpe ? at(escapeHtml(st.targetRpe.replace(/\./g, ","))) : "–", st.toFailure ? T("to failure") : "")}</span>`;

  // KG — the athlete's own load, or the prescribed one (still editable to go lighter).
  // Words instead of a number ("light", "bodyweight") show as the coach typed them.
  const loadPh = st.targetLoad ? (isFinite(loadNum) ? fmtKg(loadNum) : escapeHtml(st.targetLoad)) : st.targetSuggest ? st.targetSuggest : isFinite(rpeFixKg) ? fmtKg(rpeFixKg) : "kg";
  let load: string;
  if (st.amrap) {
    load = `<span ${cell("info", st.targetLoad ? escapeHtml(st.targetLoad) : "–")}</span>`;
  } else {
    const kind = logged || st.failed ? "" : hasFixed ? (range!.lo !== range!.hi ? `${fmtKg(range!.lo)}–${fmtKg(range!.hi)} kg` : T("fixed")) : st.targetPercent ? `${escapeHtml(st.targetPercent)}%` : st.targetSuggest ? T("suggested") : "";
    load = `<label class="n-c ${st.failed ? "fail" : logged ? "set" : ""}"><input data-wi="${key}" ${isFinite(capKg) ? `data-fixed="${capKg}"` : ""} ${isFinite(minKg) ? `data-fixmin="${minKg}"` : ""} ${ro} inputmode="decimal" enterkeyhint="next" placeholder="${loadPh}" aria-label="${T`Set ${n} weight in kg`}" value="${val}" data-seed="${seed}">${kind ? `<small>${kind}</small>` : ""}</label>`;
  }

  // ↺ same load as the set before, or ✓ to confirm the load the coach already set.
  const side = st.amrap
    ? `<span></span>`
    : hasFixed || (rpePrimary && !st.requiresRpe)
      ? `<button data-donefix="${key}" ${fixAttr} ${dis} class="n-same ck ${hasWeight ? "on" : ""}" aria-label="${T`Set ${n} done at the prescribed load`}">${icon("check")}</button>`
      : `<button data-same="${key}" ${dis} class="n-same" aria-label="${T("Same load as the set before")}">${icon("redo")}</button>`;

  // The coach's load notes: top set, back-off, linked load.
  const tags = [
    st.backoffPct != null && si === 0 ? T("Top set") : "",
    st.backoffPct != null && si >= 1 && !st.targetLoad ? T`−${st.backoffPct}% of set 1` : "",
    st.linkPct != null && !st.targetLoad ? T`−${st.linkPct}% linked` : "",
  ].filter(Boolean).join(", ");
  const quiet = !st.note && !partial && !notesShown(); // the empty line for notes only when asked for
  return `<div class="n-st">${tags ? `<div class="n-tag">${tags}</div>` : ""}<div class="n-g n-num">${num(isLogged, partial)}${reps}${rpe}${load}${side}</div><div class="n-under${st.note || partial ? " wide" : ""}">${quiet ? "" : notes(partial ? T("Rate the RPE to finish this set") : T("Notes / velocity"))}${showLast && st.lastWeek ? `<span class="n-last n-num">${ex.lastAt ? T("Last time") : T("Last week")} ${st.lastWeek.replace("@ RPE", "@")}</span>` : ""}</div></div>`;
}

/** Lowest whole number in a reps prescription ("5" → 5, "8-10" → 8), else NaN. */
const repsLowOf = (s: string): number => { const m = String(s ?? "").match(/\d+/); return m ? parseInt(m[0], 10) : NaN; };

/** Centered popup: an exercise's rep-maxes 1–12 with the date each was done. */
function buildRmPopup(): { root: HTMLElement; open: (name: string, b: ExBest | undefined) => void } {
  const root = document.createElement("div");
  root.className = "n-shade";
  const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
  const open = (name: string, b: ExBest | undefined) => {
    const rows = repMaxRows(b, 12);
    const any = rows.some((r) => r.kg != null);
    const list = rows
      .map((r, i) => {
        // An RM only proven by a higher-rep set (same load + date as the row below —
        // e.g. a 3-rep set also makes the 2RM) reads softer than the real one.
        const next = rows[i + 1];
        const implied = !!next && r.kg != null && r.kg === next.kg && r.date === next.date;
        return `<div class="n-li n-num"><span class="n-acc" style="width:48px;font-weight:600">${T`${r.reps}RM`}</span><b class="${r.kg == null || implied ? "n-2" : ""}" style="flex:1${r.kg == null || implied ? ";font-weight:500" : ""}">${r.kg == null ? "–" : `${fmtKg(r.kg)} kg`}</b><span class="n-s">${r.date && r.kg != null ? fmtDate(r.date) : ""}</span></div>`;
      })
      .join("");
    root.innerHTML = `<div class="n-sheet">
      <div class="n-head"><h2>${escapeHtml(name)}</h2><button data-rm-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <p class="n-lead">${T("The heaviest load you did for at least that many reps.")}</p>
      ${b && b.e1rm > 0 ? `<div class="n-tot n-num" style="margin-top:16px"><span class="n-s">${T("Estimated 1RM")}</span><b>${fmtKg(Math.round(b.e1rm * 2) / 2)} <small>kg</small></b></div>` : ""}
      <div class="n-list">${any ? list : `<p class="n-empty">${T("No logged sets for this exercise yet.")}</p>`}</div>
    </div>`;
    openSheet(root);
  };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest("[data-rm-close]")) closeSheet(root);
  });
  return { root, open };
}

// Why an exercise wasn't done (optional) — short labels for the athlete + coach.
const SKIP_REASONS: { id: string; label: string; short: string }[] = [
  { id: "pain", label: T("Pain"), short: T("pain") },
  { id: "time", label: T("No time"), short: T("no time") },
  { id: "equipment", label: T("Equipment busy or not there"), short: T("equipment") },
  { id: "other", label: T("Other"), short: T("other reason") },
];
const skipLabel = (id?: string) => SKIP_REASONS.find((r) => r.id === id)?.short ?? "";
/** An exercise's log prefix + index ("0", "B1", "P0"), taken from its own set keys. */
const exKeyOf = (ex: SessionExercise, ei: number) => (ex.sets[0]?.key ?? `${ei}_0`).replace(/_\d+$/, "");

let socials = false; // does this athlete have Socials (0036)
function exerciseBlock(ex: SessionExercise, ei: number, expanded: boolean, locked: boolean, bests: Map<string, ExBest> | null): string {
  const exKey = exKeyOf(ex, ei);
  const name = exName(ex.name);
  // Marked "not done": one quiet, struck-through line with an undo — nothing to log.
  if (ex.skipped) {
    const why = skipLabel(ex.skipped.reason);
    return `<div class="n-ex skip${ei ? "" : " first"}" data-flip="${exKey}" data-enter><div class="n-exh"><div class="t"><b>${escapeHtml(name)}</b><span class="n-s">${T`Not done${why ? `, ${why}` : ""}`}</span></div><button data-unskip="${exKey}" class="n-link">${T("Undo")}</button></div></div>`;
  }
  const allIn = toDo(ex) === 0 && ex.setCount > 0, left = ex.sets.filter(setNotDone).length;
  const rpeOpen = allIn ? unrated(ex) : 0;
  const done = allIn && !rpeOpen;
  // Reference line: last week's loads (per gym where that applies), or all-time bests.
  let ref = "";
  // Sets that differed read as their loads on one line: "147,5 / 127,5 / 127,5 kg".
  const loads = ex.sets.map((x) => x.lastWeekKg);
  const lastLine = /  ·  /.test(ex.lastWeekLabel) && loads.every((x) => x != null)
    ? `${loads.map((x) => fmtKg(x as number)).join(" / ")} kg`
    : ex.lastWeekLabel.replace(/\s+·\s+/g, ", ");
  if (bests) {
    const b = bestLabel(ex.name, ex.mainLift, bests);
    ref = b ? T`Best ${b}` : "";
  } else if (ex.lastAt) {
    // Per-gym exercise (machine / cable / dumbbell, 2+ gyms): the last time AT THIS GYM.
    const when = ex.lastAt.date ? new Date(`${ex.lastAt.date}T00:00:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "short" }) : "";
    ref = lastLine ? `${escapeHtml(ex.lastAt.gym)}, ${when}: ${lastLine}` : T`First time at ${escapeHtml(ex.lastAt.gym)}`;
  } else if (lastLine) ref = T`Last week ${lastLine}`;
  // Last week per set (inside the opened exercise) only when the sets differ —
  // otherwise the line above says it all. Shown per set, the line above can go.
  const perSet = !bests && new Set(ex.sets.map((x) => x.lastWeek).filter(Boolean)).size > 1;
  if (expanded && perSet) ref = ex.lastAt ? T`Last time at ${escapeHtml(ex.lastAt.gym)}` : "";
  const clip = !expanded && (ex.video || ex.clip) ? ` <span class="n-acc">${icon("play", "sm").replace("<svg ", '<svg style="display:inline-block;vertical-align:-3px;color:inherit;transform:none" ')}</span>` : "";
  const header = `<button data-ex="${ei}" class="n-exh" aria-expanded="${expanded}">
    <div class="t"><b>${escapeHtml(name)}${clip}</b>${expanded && /^\d+ sets?$/.test(prescription(ex)) ? "" : `<span class="n-num n-2">${escapeHtml(prescription(ex))}</span>`}${ref ? `<span class="n-s n-num">${ref}</span>` : ""}</div>
    <span class="c n-num ${done && ex.loggedCount && !left ? "ok" : ""}"><i class="ok-t" data-tick="ex_${exKey}" data-on="${done && !left ? 1 : 0}">${icon("check")}</i>${done && left ? (ex.loggedCount ? T`${ex.loggedCount} of ${ex.setCount} done` : T("Not done")) : done ? T("Done") : rpeOpen ? T`${rpeOpen} RPE left` : T`${ex.loggedCount} of ${ex.setCount}`}</span>${icon("down")}
  </button>`;
  if (!expanded) return `<div class="n-ex${ei ? "" : " first"}" data-flip="${exKey}" data-enter>${header}</div>`;
  const cue = ex.cue?.trim() ? `<div class="n-cue">${escapeHtml(ex.cue.trim())}</div>` : "";
  const video = ex.video ? `<button data-video="${encodeURI(ex.video)}" class="n-watch">${icon("play", "sm")}${T("Watch the clip")}</button>` : "";
  // Nothing logged yet → a quiet way to say "I didn't do this one" (keeps the log tidy).
  const skipBtn = ex.loggedCount === 0 ? `<button data-skip="${exKey}" data-skip-ei="${ei}" class="n-txt">${T("I didn't do this exercise")}</button>` : restButton(ex, ei, toDo(ex), locked);
  const film = socials && shareable(ex).length ? `<button data-film="${ei}" class="so-add">${icon("film")}${T("Add a video")}</button>` : "";
  const cols = ex.sets.every((x) => x.timed) ? "" : columns();
  return `<div class="n-ex open${ei ? "" : " first"}" data-flip="${exKey}" data-enter>${header}<div class="n-exb" data-reveal="${exKey}">${cue}${video}${cols}${ex.sets.map((st, si) => setRow(ex, st, si, locked, perSet)).join("")}${film}${skipBtn}</div></div>`;
}

function bodyMarkup(week: ReturnType<typeof getWeekFor>, session: Session, selected: string, isOpen: (ei: number) => boolean, bests: Map<string, ExBest> | null, noProgram = false, gymChip = "", painUsed: string | null = null): string {
  const strip = dayStrip(week, selected);
  // The calendar trigger is always there — also on rest days and weeks with no program —
  // so the athlete can jump to any past (or future) week.
  const top = (title: string) => `${strip}<div class="n-between"><h1>${escapeHtml(title)}</h1><button id="calOpen" class="n-round" aria-label="${T("Open calendar, jump to any week")}">${icon("cal")}</button></div>`;
  const dayBtn = `<button id="dayPickBtn">${DAY_FULL[session.weekday]}${selected === iso(new Date()) ? T(", today") : ""}</button>`;
  if (noProgram) {
    return `${top(T("No program"))}<div class="n-meta"><span>${dayBtn}</span></div><div class="n-empty" data-enter><div class="n-round">${icon("cal")}</div>${T("Your coach hasn't assigned training for these dates yet. Use the arrows or the calendar to look back at past weeks.")}</div>`;
  }
  if (session.rest) {
    return `${top(T("Rest day"))}<div class="n-meta"><span>${dayBtn}</span></div><div class="n-empty" data-enter><div class="n-round">${icon("moon")}</div>${T("Nothing programmed. Recover well.")}</div>`;
  }
  const refToggle = `<button id="refToggle" class="n-link" title="${T("Switch between last week's loads and your all-time bests")}">${bests ? T("Bests") : T("Last week")} ⇄</button>`;
  const head = soft(session.name) || (session.cardio.length ? T("Cardio") : T("Session"));
  // Day and gym under a smaller title, the switch for last week next to the bar.
  const title = `${strip}<div class="n-between"><div class="tt"><h1>${escapeHtml(head)}</h1><div class="n-meta">${dayBtn}${gymChip}</div></div><button id="calOpen" class="n-round" aria-label="${T("Open calendar, jump to any week")}">${icon("cal")}</button></div>
    <div class="tt-bar">${session.setCount ? sessionBar(session) : ""}${session.exercises.length ? refToggle : ""}</div>`;
  // The week's pain alternative replaces the whole day, so the A/B choice hides while it's on.
  const altBlock = session.option === "P" ? "" : session.hasAlt ? altSelector(session) : "";
  const painBlock = painControl(session, painUsed);
  const exercises = session.exercises.map((ex, ei) => exerciseBlock(ex, ei, isOpen(ei), session.confirmed, bests)).join("");
  // Coach-prescribed cardio — the athlete logs type / time / distance / RPE.
  const CARDIO_LABEL: Record<string, string> = { time: T("Time"), distance: T("Distance"), interval: T("Interval") };
  const cro = session.confirmed ? "disabled" : "";
  const cardioBlock = session.cardio && session.cardio.length
    ? `<div class="${session.exercises.length ? "n-sec" : ""}" data-flip="cardio" data-enter>${session.exercises.length ? `<div class="n-head"><h2>${T("Cardio")}</h2></div>` : ""}
        ${session.cardio.map((c) => {
          const g = c.log ?? {};
          const field = (f: "time" | "distance" | "rpe", ph: string, mode: string) => `<label class="n-c ${g[f] != null && g[f] !== "" ? "set" : ""}"><input data-cid="${c.id}" data-cf="${f}" ${cro} inputmode="${mode}" placeholder="–" value="${escapeHtml(String(g[f] ?? ""))}"><small>${ph}</small></label>`;
          return `<div style="margin-bottom:18px"><div class="n-row" style="gap:12px">${icon("run")}<span class="t"><b>${escapeHtml(c.value || CARDIO_LABEL[c.kind] || T("Cardio"))}</b><span class="n-s">${escapeHtml([c.discipline ? soft(c.discipline) : "", c.note ?? ""].filter(Boolean).join(", "))}</span></span></div>
            <select data-cid="${c.id}" data-cf="type" ${cro} class="n-field" aria-label="${T("Discipline")}">${["", ...CARDIO_DISCIPLINES].map((o) => `<option value="${o}"${(g.type ?? c.discipline ?? "") === o ? " selected" : ""}>${o ? known(soft(o)) : T("What did you do?")}</option>`).join("")}</select>
            <div class="n-num" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:8px">${field("time", T("time"), "text")}${field("distance", T("distance"), "text")}${field("rpe", "RPE", "numeric")}</div></div>`;
        }).join("")}
      </div>`
    : "";
  return title + painBlock + altBlock + `<div style="margin-top:6px">${exercises}</div>` + cardioBlock;
}

/** Option A / Option B toggle + the coach's note, shown when the day has an alternate session. */
function altSelector(session: Session): string {
  const btn = (opt: "A" | "B") => `<button data-opt="${opt}" class="${session.option === opt ? "on" : ""}">${T`Option ${opt}`}</button>`;
  const note = session.note ? `<div class="n-cue" style="margin:10px 0 0">${escapeHtml(session.note)}</div>` : "";
  return `<div style="margin:12px 0 4px"><div class="n-seg">${btn("A")}${btn("B")}</div>${note}</div>`;
}

/**
 * The week's pain alternative: one extra session (not tied to a day) the athlete may
 * do instead of ONE training day this week when pain is too high. Off → a quiet
 * offer; on → a banner + the coach's note + a way back; used on another day → info.
 */
function painControl(session: Session, usedOn: string | null): string {
  if (!session.hasPain) return "";
  if (session.option === "P") {
    return `<div class="n-cue warn" style="margin:12px 0 4px"><b style="font-weight:600">${T("Pain alternative")}</b><br>${T("This replaces today's session. You can use it once this week.")}${session.note ? `<div style="margin-top:8px">${escapeHtml(session.note)}</div>` : ""}<button data-pain="off" style="display:block;padding:10px 0 2px;font-weight:600">${T("Back to the planned session")}</button></div>`;
  }
  if (usedOn) {
    const when = new Date(`${usedOn}T00:00:00`).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "short" });
    return `<p class="n-s" style="margin-top:8px">${T`Pain alternative used this week, on ${when}.`}</p>`;
  }
  return `<button data-pain="on" class="n-swap">${T("Pain too high? Do the alternative session")}</button>`;
}

/** Blurred lock screen for a future week the athlete hasn't earned yet. */
function lockMarkup(week: ReturnType<typeof getWeekFor>, selected: string, currentPct: number, backTo: string): string {
  return `${dayStrip(week, selected)}<div class="n-empty" data-enter><div class="n-round">${icon("lock")}</div>
      <h2>${T("Next week is locked")}</h2>
      <p>${T("You logged")} <b>${currentPct}%</b> ${T("of this week. At 50% the next week opens by itself.")}</p>
      <button data-goto="${backTo}" class="n-btn">${T("Back to this week")}</button>
      <p class="n-s">${T("Need it earlier? Your coach can open it for you.")}</p></div>`;
}

// --- calendar popup ----------------------------------------------------------

function statusLabel(s: { setCount: number; loggedCount: number; status: string }): string {
  if (s.status === "done") return T("Done");
  if (s.status === "upcoming") return T("Upcoming");
  return T`${s.loggedCount} of ${s.setCount}`;
}

function buildCalendar(
  athleteId: string,
  getSelected: () => string,
  onPick: (date: string) => void,
): { root: HTMLDivElement; open: () => void } {
  const root = document.createElement("div");
  root.className = "n-shade";
  let year = 0;
  let month = 0;
  const today = iso(new Date());
  const close = () => closeSheet(root);

  function draw() {
    const selected = getSelected();
    const cells = getMonthFor(athleteId, year, month, today);
    const eventMap = eventsByDate(getAthleteEvents(athleteId));
    const grid = cells
      .map((c) => {
        if (!c.date) return `<div></div>`;
        const sel = c.date === selected;
        const ev = eventMap[c.date];
        const cls = [sel ? "now" : ev ? (ev.type === "vacation" ? "off" : "meet") : c.status === "logged" ? "on" : c.status === "part" ? "part" : c.status === "training" ? "plan" : "", c.isToday ? "today" : ""].join(" ");
        return `<button data-cal="${c.date}" class="${cls}" title="${ev ? escapeHtml(ev.title) : ""}">${c.day}${ev ? `<sup>${ev.type === "vacation" ? "🌴" : "★"}</sup>` : ""}</button>`;
      })
      .join("");
    const week = getWeekFor(athleteId, selected, today).filter((d) => !d.rest);
    const sessions = week
      .map((d) => {
        const sel = d.date === selected;
        const status = statusLabel(d);
        return `<button data-cal="${d.date}" class="n-row"><span class="t"><b class="${sel ? "n-acc" : ""}">${escapeHtml(soft(d.name))}</b><span class="n-s">${T`${DAY_FULL[d.weekday]}, ${d.exerciseCount} exercises`}</span></span><span class="${d.status === "done" ? "n-good" : "n-2"}" style="font-weight:500">${status}</span></button>`;
      })
      .join("");
    fillSheet(root, `<div class="n-sheet">
      <div class="n-head"><h2 style="flex:1">${MONTHS[month]} ${year}</h2><button data-cal-prev class="n-round" aria-label="${T("Previous month")}">${icon("back")}</button><button data-cal-next class="n-round" aria-label="${T("Next month")}">${icon("go")}</button><button data-cal-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <div class="n-cal n-num" style="margin-top:12px">${DAY_LETTERS.map((d) => `<span class="h">${d}</span>`).join("")}${grid}</div>
      <div class="n-key n-s"><span><i style="background:var(--n-tint)"></i>${T("Logged")}</span><span><i class="part"></i>${T("Partly")}</span><span><i style="border:1.5px solid var(--n-faint)"></i>${T("Planned")}</span></div>
      <button data-cal="${today}" class="n-btn q" style="margin-top:16px">${T("Go to today")}</button>
      ${sessions ? `<h3 class="n-sub" style="margin:22px 0 2px">${T("Sessions this week")}</h3>${sessions}` : ""}
    </div>`);
  }

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root) return close();
    if (t.closest("[data-cal-prev]")) {
      month--; if (month < 0) { month = 11; year--; } return draw();
    }
    if (t.closest("[data-cal-next]")) {
      month++; if (month > 11) { month = 0; year++; } return draw();
    }
    if (t.closest("[data-cal-close]")) return close();
    const cell = t.closest<HTMLElement>("[data-cal]");
    if (cell?.dataset.cal) {
      onPick(cell.dataset.cal);
      close();
    }
  });

  return {
    root,
    open: () => {
      const d = new Date(`${getSelected()}T00:00:00`);
      year = d.getFullYear();
      month = d.getMonth();
      draw();
      openSheet(root);
    },
  };
}

// --- main wiring -------------------------------------------------------------

function firstOpenDate(athleteId: string, today: string): string {
  for (let i = 0; i < 14; i++) {
    const date = addDays(today, i);
    const s = getSessionFor(athleteId, date);
    // Only skip a day the athlete has actually CONFIRMED (or that auto-locked).
    // A day that's merely ≥70% logged is still being trained — don't jump past it
    // to the next day while they're mid-session.
    if (!s.rest && !s.confirmed) return date;
  }
  return today;
}

// Plain-language cue for each RPE, so the picker reads as effort, not a bare number.
const RPE_WORD: Record<string, string> = {
  "10": T("All out, nothing left"), "9.5": T("Maybe 1 rep left"), "9": T("1 rep left"), "8.5": T("1 to 2 reps left"), "8": T("2 reps left"), "7.5": T("2 to 3 reps left"), "7": T("3 reps left"),
  "6.5": T("3 to 4 reps left"), "6": T("4 reps left"), "5.5": T("Easy"), "5": T("Very easy"), "4.5": T("Like a warm-up"), "4": T("Like a warm-up"),
};
// Session RPE reads as overall energy / how much the whole session took out of you,
// not reps-in-reserve.
const SESS_RPE_WORD: Record<string, string> = {
  "10": T("All out"), "9": T("Very hard"), "8": T("Tough"), "7": T("Moderate"), "6": T("Easy"), "5": T("Light"), "4": T("Very light"),
};

// Pain scale (0 = none) — optional, defaults to zero until the athlete sets it.
const PAIN_VALUES = Array.from({ length: 11 }, (_, i) => i); // 0..10
const painWord = (v: number) => (v === 0 ? T("No pain") : v <= 3 ? T("Mild") : v <= 6 ? T("Moderate") : v < 10 ? T("High") : T("Severe"));

/** What the coach asked as [low, high], for the mark on the ruler ("7-8" → 7 and 8). */
const goalOf = (goal = ""): [number, number] | null => { const n = (goal.replace(/,/g, ".").match(/\d+(\.\d+)?/g) ?? []).map(Number).filter((v) => v <= 10); return n.length ? [n[0], Math.max(n[0], n[1] ?? n[0])] : null; };
/** The two ways out below the ruler of a set. */
const setButtons = (failed: boolean) => [{ id: "fail", label: T("Failed"), on: failed, bad: true }, { id: "not", label: T("Not done") }];

/** Small popup: why wasn't this exercise done? (optional) */
function buildSkipPicker(onPick: (exKey: string, ei: number, reason: string | undefined) => void): { root: HTMLElement; open: (exKey: string, ei: number, name: string) => void } {
  const root = document.createElement("div");
  root.className = "n-shade";
  let ctx: { exKey: string; ei: number } | null = null;
  const open = (exKey: string, ei: number, name: string) => {
    ctx = { exKey, ei };
    root.innerHTML = `<div class="n-sheet">
      <div class="n-head"><h2>${T`Didn't do ${escapeHtml(exName(name))}?`}</h2><button data-sk-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <p class="n-lead">${T("Your coach sees it as not done. Pick a reason if you like.")}</p>
      <div class="n-opts">${SKIP_REASONS.map((r) => `<button data-sk="${r.id}">${r.label}</button>`).join("")}</div>
      <button data-sk="" class="n-quiet">${T("Not done, no reason")}</button>
    </div>`;
    openSheet(root);
  };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest("[data-sk-close]")) return closeSheet(root);
    const b = t.closest<HTMLElement>("[data-sk]");
    if (!b || !ctx) return;
    closeSheet(root);
    onPick(ctx.exKey, ctx.ei, b.dataset.sk || undefined);
  });
  return { root, open };
}

/** At the end of a session: were all RPEs that are still open the ones the coach asked for? */
function buildPlannedSheet(onYes: () => void, onNo: () => void): { root: HTMLElement; open: (list: ReturnType<typeof openRpes>) => void } {
  const root = document.createElement("div");
  root.className = "n-shade";
  const open = (list: ReturnType<typeof openRpes>) => {
    const known = list.filter((o) => o.rpe != null), rest = list.length - known.length;
    const rows = new Map<string, { name: string; goal: string; rpe: number; n: number }>(); // one line per exercise and RPE
    for (const o of known) { const k = `${o.key.split("_")[0]}|${o.goal}`, r = rows.get(k); if (r) r.n++; else rows.set(k, { name: o.name, goal: o.goal, rpe: o.rpe!, n: 1 }); }
    root.innerHTML = `<div class="n-sheet" role="dialog" aria-label="${T("Open RPEs")}">
      <div class="n-head"><h2>${T("RPE as prescribed?")}</h2><button data-pl-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <p class="n-lead">${T`${known.length === 1 ? T("One set has no RPE yet. Was it") : T`${known.length} sets have no RPE yet. Were they all`} as hard as your coach asked?`}</p>
      <div class="n-num" style="max-height:38vh;overflow-y:auto">${[...rows.values()].map((r) => `<div class="n-row"><span class="t"><b>${escapeHtml(exName(r.name))}</b><span class="n-s">${r.n} ${r.n === 1 ? T("set") : T("sets")}${/\d\s*[-–]\s*\d/.test(r.goal) ? T`, asked for ${escapeHtml(r.goal.replace(/\./g, ","))}` : ""}</span></span><span class="v">RPE ${fmtRpeShort(r.rpe)}</span></div>`).join("")}</div>
      ${rest ? `<p class="n-s" style="margin-top:12px">${T`${rest} more ${rest === 1 ? T("set has") : T("sets have")} no RPE from your coach: rate ${rest === 1 ? T("that one") : T("those")} yourself.`}</p>` : ""}
      <button data-pl-yes class="n-btn" style="margin-top:18px">${rest ? T("Yes, fill these in") : T("Yes, finish session")}</button>
      <button data-pl-no class="n-quiet">${T("No, I'll rate them myself")}</button>
    </div>`;
    openSheet(root);
  };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest("[data-pl-close]")) return closeSheet(root);
    const yes = t.closest("[data-pl-yes]");
    if (!yes && !t.closest("[data-pl-no]")) return;
    if (root.classList.contains("closing")) return; // a second tap while it slides away
    closeSheet(root);
    if (yes) onYes(); else onNo();
  });
  return { root, open };
}

export function wireTraining(host: HTMLElement, athleteId: string): () => void {
  const today = iso(new Date());
  let selected = firstOpenDate(athleteId, today);
  // Exercises start collapsed — the athlete taps one to open it. A per-exercise
  // manual override wins; otherwise an exercise auto-opens while it's mid-log
  // (some but not all sets done) so logging never collapses under you.
  const manualOpen = new Map<number, boolean>();
  let showBests = false; // reference line: false = last week's loads, true = all-time bests
  const inProgress = (ex: SessionExercise) => (ex.loggedCount > 0 || ex.sets.some(setNotDone)) && (toDo(ex) > 0 || unrated(ex) > 0);
  const isExOpen = (session: Session, ei: number) => {
    if (manualOpen.has(ei)) return manualOpen.get(ei)!;
    const auto = !!session.exercises[ei] && inProgress(session.exercises[ei]);
    // Once shown open it stays open until the athlete closes it — entering the last
    // weight must not fold the exercise away before its RPE is rated.
    if (auto) manualOpen.set(ei, true);
    return auto;
  };

  const body = host.querySelector<HTMLElement>("#trainBody");
  const painBtn = host.querySelector<HTMLElement>("#painBtn");
  const sessRpeBtn = host.querySelector<HTMLElement>("#sessRpeBtn");
  const finishBtn = host.querySelector<HTMLElement>("#finishBtn");

  // Share-to-story button (shown once the session is confirmed).
  const shareBtn = document.createElement("button");
  shareBtn.className = "n-btn q";
  shareBtn.innerHTML = `${icon("share")}${T("Share to story")}`;
  shareBtn.style.display = "none";
  finishBtn?.closest(".n-dock")?.appendChild(shareBtn);
  shareBtn.addEventListener("click", () => showShareSheet(athleteId, selected));

  // Header block label (coach-set block name + computed week number).
  const blockEl = host.querySelector<HTMLElement>("#blockLabel");
  if (blockEl) {
    const m = getDashboardModel(athleteId);
    blockEl.textContent = soft(m.blockLabel).replace(" · ", ", ") || m.athlete.firstName;
    // Tap the block label → the athlete's blocks with the coach's notes.
    blockEl.style.cursor = "pointer";
    blockEl.title = T("Block notes");
    blockEl.addEventListener("click", () => openBlockNotes(athleteId));
  }

  const calendar = buildCalendar(athleteId, () => selected, (date) => {
    selected = date;
    manualOpen.clear();
    render();
  });
  document.body.appendChild(calendar.root);

  const findSet = (key: string) => getSessionFor(athleteId, selected).exercises.flatMap((ex) => ex.sets).find((st) => st.key === key);
  // One ruler for everything that is a number: RPE, reps, the session's RPE and pain.
  const slider = buildSlider();
  document.body.appendChild(slider.root);
  // A set that wasn't done (0 reps, no load). What stood there comes back with Undo.
  const before = new Map<string, SetLog>();
  const markNotDone = (key: string) => {
    if (isLocked()) return;
    const st = findSet(key);
    if (st && !setNotDone(st)) before.set(`${selected} ${key}`, { weightKg: st.weightKg, rpe: st.rpe, repsDone: st.repsDone, failed: st.failed, prefill: st.prefill });
    logSet(athleteId, selected, key, { repsDone: 0, weightKg: null, rpe: null, failed: false });
  };
  // Per-set RPE. Saving logs it (and, for a fixed / %1RM set, the prescribed load too, so one
  // go completes the set).
  const rateSet = (key: string, fixKg: number | null, goal = "") => {
    const st = findSet(key), asked = goalOf(goal);
    slider.open({
      title: T("How hard was that set?"), lead: asked ? T`Your target is ${escapeHtml(goal.replace(/\./g, ","))}.` : T("10 is all out, 4 is a warm-up."),
      values: RPE_VALUES, value: st?.rpe ?? plannedRpe(goal) ?? 7.5, goal: asked, fmt: fmtRpeShort, word: (v) => RPE_WORD[String(v)] ?? "", save: (v) => T`Save RPE ${fmtRpeShort(v)}`,
      buttons: setButtons(!!st?.failed),
      onSave: (rpe) => {
        if (isLocked()) return;
        const now = findSet(key), patch: SetLog = { rpe, failed: false };
        if (fixKg != null && !(now?.weightKg != null && !now.prefill)) patch.weightKg = fixKg; // log the coach's prescribed load along
        logSet(athleteId, selected, key, patch);
      },
      onButton: (id) => { if (id === "not") markNotDone(key); else if (!isLocked()) logSet(athleteId, selected, key, { failed: true, rpe: null }); },
    });
  };
  // Reps actually done on a set, opened by tapping the set's REPS box.
  const saveReps = (key: string, reps: number | null) => {
    if (isLocked()) return;
    const st = findSet(key);
    const patch: SetLog = { repsDone: reps };
    // The load is the coach's, so the reps complete the set: store both. Taking an
    // AMRAP's reps back empties it again.
    if (st && reps != null && (st.weightKg == null || st.prefill)) { const kg = prescribedKg(st); if (kg != null) patch.weightKg = kg; }
    if (st?.amrap && reps == null) patch.weightKg = null;
    logSet(athleteId, selected, key, patch);
  };
  const countReps = (key: string) => {
    const st = findSet(key);
    if (!st) return;
    const { values, goal, start } = repsSpan(st.targetReps, st.repsDone);
    const off = (v: number) => { if (!goal) return v === 1 ? "rep" : "reps"; const d = v < goal[0] ? v - goal[0] : v > goal[1] ? v - goal[1] : 0; return d ? T`${Math.abs(d)} ${d < 0 ? T("less") : T("more")} than planned` : T("As planned"); };
    slider.open({
      title: T("Reps done"), lead: T`${goal ? T`Your coach asked for ${escapeHtml(st.targetReps)}.` : T("As many as possible.")} How many did you do?`,
      values, value: start, goal, most: 100, fmt: String, word: off, save: (v) => T`Save ${v} ${v === 1 ? T("rep") : T("reps")}`,
      buttons: setButtons(st.failed),
      undo: st.repsDone != null ? { label: st.amrap ? T("Clear") : T("Back to as prescribed"), go: () => saveReps(key, null) } : undefined,
      onSave: (v) => saveReps(key, v),
      onButton: (id, v, moved) => { if (id === "not") markNotDone(key); else if (!isLocked()) logSet(athleteId, selected, key, { failed: true, rpe: null, ...(moved ? { repsDone: v } : {}) }); },
    });
  };
  // Session-level effort: the same scale for the whole session.
  const rateSession = (now: number | null) => slider.open({
    title: T("How hard was the session?"), lead: T("How much did the whole session take out of you?"),
    values: [4, 5, 6, 7, 8, 9, 10], value: now ?? 7, fmt: String, word: (v) => SESS_RPE_WORD[String(v)] ?? "", save: (v) => T`Save RPE ${v}`,
    onSave: (v) => { if (!isLocked()) setSessionMeta(athleteId, selected, { sessionRpe: v }); },
  });
  // Pain: optional, defaults to zero (none) until the athlete sets it.
  const ratePain = (now: number | null) => slider.open({
    title: T("Any pain today?"), lead: T("0 is none, 10 is severe. From 7 up, message your coach too."),
    values: PAIN_VALUES, value: now ?? 0, fmt: String, word: painWord, save: (v) => (v ? T`Save pain ${v}` : T("No pain")),
    onSave: (v) => { if (!isLocked()) setSessionMeta(athleteId, selected, { pain: v }); },
  });
  // "Didn't do this exercise" → optional reason → marked not done (and folded away).
  const skipPicker = buildSkipPicker((exKey, ei, reason) => {
    if (isLocked()) return;
    setExerciseSkipped(athleteId, selected, exKey, true, reason);
    manualOpen.set(ei, false);
  });
  document.body.appendChild(skipPicker.root);
  // Long-press an exercise → its rep maxes (1–12) with dates.
  const rmPopup = buildRmPopup();
  document.body.appendChild(rmPopup.root);
  /** Finished: confetti from the button, and then the cards to share. */
  const celebrate = () => {
    const date = selected;
    confetti(finishBtn);
    setTimeout(() => { if (finishBtn?.isConnected) void showShareSheet(athleteId, date); }, reducedMotion() ? 0 : 550);
  };
  /** Open the first exercise that still needs something, and bring it into view. */
  const goTo = (needs: (ex: SessionExercise) => boolean) => {
    const s = getSessionFor(athleteId, selected), i = s.exercises.findIndex((ex) => !ex.skipped && needs(ex));
    if (i < 0) return;
    s.exercises.forEach((_, j) => manualOpen.set(j, j === i));
    render();
    body?.querySelector<HTMLElement>(`[data-ex="${i}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const plannedSheet = buildPlannedSheet(
    () => { if (isLocked()) return; if (rateAsPlanned(athleteId, selected)) celebrate(); else goTo((ex) => unrated(ex) > 0); },
    () => goTo((ex) => unrated(ex) > 0),
  );
  document.body.appendChild(plannedSheet.root);

  // The dock's main button: what it says, whether it does something, and a line below.
  const setFinish = (txt: string, note = "", cls: "" | "wait" | "ok" = "wait") => {
    const t = host.querySelector<HTMLElement>("#finishTxt");
    const n = host.querySelector<HTMLElement>("#finishNote");
    if (t) t.textContent = txt;
    if (n) { n.textContent = note; n.style.display = note ? "" : "none"; }
    if (finishBtn) finishBtn.className = `n-btn ${cls}`;
    const dock = finishBtn?.closest<HTMLElement>(".n-dock");
    if (dock) dock.style.display = txt === T("Locked") ? "none" : "";
  };
  const paint = (html: string) => { if (body) repaint(body, html, selected, committed); };
  let committed: Element | null = null; // the field whose own change is being saved

  function render() {
    socials = socialKnown(athleteId);
    const session = getSessionFor(athleteId, selected);
    const week = getWeekFor(athleteId, selected, today);

    // Week-lock: a future week stays blurred until this week hits ≥50% logging.
    if (isDateWeekLocked(athleteId, selected, today)) {
      const data = getDashboard(athleteId);
      const curWeek = getWeekFor(athleteId, today, today);
      const curWeekStart = curWeek[0]?.date ?? today;
      const pct = weekCompletionPct(data, curWeekStart, today);
      // Where "back" takes them: a day in the CURRENT week — the one the lock is
      // gating on ("you've logged X% of this week"). It's never locked (dw === cw),
      // unlike scanning forward, which could land on another blocked future week.
      // Prefer the first session that still needs logging, else the first training day.
      const backTo =
        curWeek.find((d) => { const s = getSessionFor(athleteId, d.date); return !s.rest && !s.confirmed; })?.date ??
        curWeek.find((d) => !d.rest)?.date ??
        curWeekStart;
      paint(lockMarkup(week, selected, pct, backTo));
      setFinish(T("Locked"));
      shareBtn.style.display = "none";
      return;
    }

    // No published week covers this date → show a clear "no program" state instead
    // of a session (a week no longer bleeds onto dates it wasn't assigned to).
    if (!athleteHasProgramOn(athleteId, selected)) {
      paint(bodyMarkup(week, session, selected, () => false, null, true));
      setFinish(T("No program"));
      shareBtn.style.display = "none";
      return;
    }

    paint(bodyMarkup(week, session, selected, (ei) => isExOpen(session, ei), showBests ? exerciseBests(athleteId, sessionGymFor(athleteId, selected)) : null, false, gymChip(), painUsedOn(athleteId, selected)));

    // Pain (defaults to None / 0) + session RPE buttons — open the picker on tap.
    const painVal = host.querySelector<HTMLElement>("#painVal");
    if (painVal && painBtn) {
      // Pain sits at 0 by default; it only reads as "marked" (red) once the athlete
      // logs an actual pain level (>0). A logged 0 looks the same as the default.
      const has = session.pain != null && session.pain > 0;
      painVal.textContent = has ? String(session.pain) : "0";
      painBtn.classList.toggle("pain", has);
    }
    const sessRpeVal = host.querySelector<HTMLElement>("#sessRpeVal");
    if (sessRpeVal && sessRpeBtn) {
      const has = session.sessionRpe != null;
      sessRpeVal.textContent = has ? `RPE ${fmtRpeShort(session.sessionRpe!)}` : "RPE";
      sessRpeBtn.classList.toggle("set", has);
    }

    // Don't let a session lock until BOTH every set has a weight AND every
    // required RPE is rated — otherwise tapping finish on the last set confirms
    // it with RPEs still blank ("locks too soon").
    const { setsLeft, rpeLeft } = openWork(session); // skipped exercises don't count as open
    const canConfirm = !session.rest && setsLeft === 0 && rpeLeft === 0 && session.setCount > 0;
    const locked = session.confirmed; // hand-confirmed or auto-locked (2h untouched)
    if (session.rest) setFinish(T("Rest day"));
    else if (locked && setsLeft > 0) setFinish(T("Closed"), T`${setsLeft} ${setsLeft === 1 ? T("set") : T("sets")} not logged. Tap to open it again.`);
    else if (locked) setFinish(T("Finished"), T("Your coach can see this session. Tap to unlock it."), "ok");
    else if (!session.setCount) setFinish(session.cardio.length ? T("Cardio only") : T("Nothing to log"));
    else if (setsLeft > 0) setFinish(T`${setsLeft} ${setsLeft === 1 ? T("set") : T("sets")} to go`);
    else if (rpeLeft > 0 && openRpes(session).some((o) => o.rpe != null)) setFinish(T("Finish session"), T`${rpeLeft} RPE not rated yet`, "");
    else if (rpeLeft > 0) setFinish(T`${rpeLeft} RPE to rate`);
    else setFinish(T("Finish session"), "", canConfirm ? "" : "wait");
    shareBtn.style.display = locked ? "" : "none";
  }

  // Locked = read-only. Only a hand-confirm or the 2h auto-lock locks a session —
  // reaching 70% marks it "done" for display but keeps it fully editable.
  const isLocked = () => getSessionFor(athleteId, selected).confirmed;
  // Any edit on a confirmed session offers to unlock first.
  const unlockGate = (): boolean => {
    if (!isLocked()) return true;
    if (confirm(T("This session is confirmed and locked. Unlock to make changes?"))) setSessionMeta(athleteId, selected, { finished: false });
    return false;
  };
  // The heaviest weight we have any evidence this athlete handles on this exercise
  // — all-time best, last week, the prescribed/suggested load. A log far above it
  // is almost always a typo (10 → 100), so we confirm before writing it.
  const refWeight = (key: string): number => {
    const m = key.match(/^[BP]?(\d+)_(\d+)$/);
    if (!m) return 0;
    const session = getSessionFor(athleteId, selected);
    const ex = session.exercises[Number(m[1])];
    const st = ex?.sets[Number(m[2])];
    if (!ex) return 0;
    const best = exerciseBests(athleteId, sessionGymFor(athleteId, selected)).get(nameKey(ex.name))?.maxLoad ?? 0;
    const nums = [
      best,
      st?.lastWeekKg ?? NaN,
      st?.targetLoad ? parseFloat(st.targetLoad.replace(",", ".")) : NaN,
      st?.targetSuggest ? parseFloat(st.targetSuggest.replace(",", ".")) : NaN,
    ].filter((n) => isFinite(n) && n > 0);
    return nums.length ? Math.max(...nums) : 0;
  };

  // Which gym this session is at (default the main gym). With 2+ gyms it's a chip to
  // switch (machine / cable / dumbbell exercises then show that gym's numbers).
  const gymChip = (): string => {
    const { gyms } = getGyms(athleteId);
    if (!gyms.length) return "";
    const g = gyms.find((x) => x.id === sessionGymFor(athleteId, selected)) ?? gyms[0];
    // One gym: just a quiet grey hint that gyms exist (tap → add another).
    return gyms.length === 1
      ? `<button id="gymPick" class="gym n-s" title="${T("Your gym. Tap to add another")}">${escapeHtml(g.name)}</button>`
      : `<button id="gymPick" class="gym n-acc" style="font-weight:600" title="${T("Which gym is this session at?")}">${escapeHtml(g.name)} ▾</button>`;
  };

  // Long-press (≈0.5 s, finger held still) on an exercise header opens its rep maxes;
  // the click that follows the release is swallowed so the exercise doesn't toggle.
  let pressTimer: number | null = null;
  let pressFired = false;
  let pressAt: [number, number] = [0, 0];
  const cancelPress = () => { if (pressTimer != null) { clearTimeout(pressTimer); pressTimer = null; } };
  const openRmFor = (exBtn: HTMLElement) => {
    cancelPress();
    if (pressFired) return; // already open from this press
    pressFired = true;
    const ex = getSessionFor(athleteId, selected).exercises[Number(exBtn.dataset.ex)];
    if (ex) rmPopup.open(ex.lastAt ? `${exName(ex.name)}, ${ex.lastAt.gym}` : exName(ex.name), exerciseBests(athleteId, sessionGymFor(athleteId, selected)).get(nameKey(ex.name)));
    try { navigator.vibrate?.(15); } catch { /* not supported */ }
  };
  body?.addEventListener("pointerdown", (e) => {
    const exBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-ex]");
    cancelPress();
    pressFired = false;
    if (!exBtn) return;
    pressAt = [e.clientX, e.clientY];
    pressTimer = window.setTimeout(() => openRmFor(exBtn), 450);
  });
  body?.addEventListener("pointermove", (e) => {
    if (pressTimer != null && Math.hypot(e.clientX - pressAt[0], e.clientY - pressAt[1]) > 10) cancelPress();
  });
  body?.addEventListener("pointerup", cancelPress);
  body?.addEventListener("pointercancel", cancelPress);
  // Android Chrome claims a held finger for its own long-press (it fires pointercancel,
  // then contextmenu) before our timer runs — so contextmenu opens the popup too.
  body?.addEventListener("contextmenu", (e) => {
    const exBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-ex]");
    if (!exBtn) return;
    e.preventDefault();
    openRmFor(exBtn);
  });

  body?.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const dayBtn = t.closest<HTMLElement>("[data-day]");
    if (dayBtn) { selected = dayBtn.dataset.day!; manualOpen.clear(); return render(); }
    const gotoBtn = t.closest<HTMLElement>("[data-goto]");
    if (gotoBtn) { selected = gotoBtn.dataset.goto!; manualOpen.clear(); return render(); }
    if (t.closest("[data-notes]")) { toggleNotes(); return render(); }
    const film = t.closest<HTMLElement>("[data-film]");
    if (film) return openShareVideo(athleteId, selected, Number(film.dataset.film)); // also after the session is finished: nothing in it changes
    const rest = t.closest<HTMLElement>("[data-rest]");
    if (rest) {
      if (!unlockGate()) return;
      getSessionFor(athleteId, selected).exercises[Number(rest.dataset.rest)]?.sets.filter((st) => !setLogged(st) && !setNotDone(st)).forEach((st) => markNotDone(st.key));
      return;
    }
    // Mark an exercise as not done / undo it.
    const skipBtn = t.closest<HTMLElement>("[data-skip]");
    if (skipBtn) {
      if (!unlockGate()) return;
      const ei = Number(skipBtn.dataset.skipEi);
      return skipPicker.open(skipBtn.dataset.skip!, ei, getSessionFor(athleteId, selected).exercises[ei]?.name ?? T("this exercise"));
    }
    const unskip = t.closest<HTMLElement>("[data-unskip]");
    if (unskip) {
      if (!unlockGate()) return;
      return setExerciseSkipped(athleteId, selected, unskip.dataset.unskip!, false);
    }

    // The week's pain alternative: swap this day for it (once per week), or back.
    const painSwap = t.closest<HTMLElement>("[data-pain]");
    if (painSwap) {
      if (!unlockGate()) return;
      const s = getSessionFor(athleteId, selected);
      if (painSwap.dataset.pain === "on") {
        if (s.loggedCount > 0 && !confirm(T("Switch to the pain alternative? What you logged for the planned session stays saved, but today counts as the pain alternative."))) return;
        const r = setSessionChoice(athleteId, selected, "P");
        if (!r.ok) {
          const when = new Date(`${r.usedOn}T00:00:00`).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "short" });
          showToast(T`You already used this week's pain alternative on ${when}.`);
          return;
        }
      } else {
        if (s.loggedCount > 0 && !confirm(T("Back to the planned session? What you logged in the pain alternative stays saved."))) return;
        setSessionChoice(athleteId, selected, "A");
      }
      manualOpen.clear();
      return render();
    }
    const optBtn = t.closest<HTMLElement>("[data-opt]");
    if (optBtn) {
      setSessionChoice(athleteId, selected, optBtn.dataset.opt as "A" | "B");
      manualOpen.clear();
      return render();
    }
    if (t.closest("#dayPickBtn") || t.closest("#calOpen")) return calendar.open();
    const wkNav = t.closest<HTMLElement>("[data-week]");
    if (wkNav) { selected = addDays(selected, Number(wkNav.dataset.week) * 7); manualOpen.clear(); return render(); }
    if (t.closest("#refToggle")) { showBests = !showBests; return render(); }
    if (t.closest("#gymPick")) {
      const cur = sessionGymFor(athleteId, selected);
      // Only switching to ANOTHER gym is an edit (gated on a confirmed session).
      return pickSessionGym(athleteId, cur, (id) => { if (id !== cur && unlockGate()) setSessionGym(athleteId, selected, id); });
    }
    const vid = t.closest<HTMLElement>("[data-video]");
    if (vid?.dataset.video) { window.open(vid.dataset.video, "_blank", "noopener"); return; }
    const exBtn = t.closest<HTMLElement>("[data-ex]");
    if (exBtn && pressFired) { pressFired = false; return; } // that was a long-press
    if (exBtn) {
      const i = Number(exBtn.dataset.ex);
      const session = getSessionFor(athleteId, selected);
      const willOpen = !isExOpen(session, i);
      // Accordion: opening one collapses the rest so the page stays clean. Manual
      // toggle still wins over the in-progress auto-open, and closing just closes i.
      if (willOpen) session.exercises.forEach((_, j) => manualOpen.set(j, j === i));
      else manualOpen.set(i, false);
      const wasAt = body.scrollTop;
      render();
      // Closing a long exercise above can push the tapped one out of sight: bring it back.
      const head = body.querySelector<HTMLElement>(`[data-ex="${i}"]`);
      const off = head ? appRect(head).top - appRect(body).top : 0;
      // Opened near the bottom, its sets would sit below the screen: slide it up.
      if (willOpen && off > body.clientHeight * 0.4) body.scrollTo({ top: body.scrollTop + off - 8, behavior: "smooth" });
      else if (off < 0) body.scrollTo({ top: Math.max(0, Math.min(wasAt, body.scrollTop) + off - 8), behavior: "smooth" });
      return;
    }

    // Tap a set's REPS box → log how many were actually done.
    const repsEl = t.closest<HTMLElement>("[data-repsedit]");
    if (repsEl) {
      const k = repsEl.dataset.repsedit!;
      if (!unlockGate()) return;
      return countReps(k);
    }

    const undone = t.closest<HTMLElement>("[data-undone]");
    if (undone) {
      if (!unlockGate()) return;
      const k = undone.dataset.undone!, was = before.get(`${selected} ${k}`);
      before.delete(`${selected} ${k}`);
      return logSet(athleteId, selected, k, was ?? { repsDone: null });
    }

    // edits are gated when the session is confirmed/locked
    if (t.closest("[data-same],[data-done],[data-donefix],[data-rpeopen],[data-secs],[data-wi],[data-note]") && !unlockGate()) return;

    // Plain DONE for a fixed/%1RM set the coach isn't asking RPE for: confirm the
    // prescribed load in one tap (tap again to un-confirm).
    const doneFix = t.closest<HTMLElement>("[data-donefix]");
    if (doneFix) {
      const k = doneFix.dataset.donefix!;
      const kg = parseFloat(doneFix.dataset.fixkg ?? "");
      const st = findSet(k);
      const has = st?.weightKg != null && !st.prefill;
      // The exact load the coach typed (6,25 stays 6,25). Un-ticking takes the reps back too.
      return logSet(athleteId, selected, k, has ? { weightKg: null, repsDone: null } : { weightKg: isFinite(kg) ? kg : null, failed: false });
    }

    // RPE button → open the big slider popup. For a fixed / %1RM set (data-fixkg),
    // picking an RPE also logs the prescribed load, so it's a one-tap complete.
    const rpeOpen = t.closest<HTMLElement>("[data-rpeopen]");
    if (rpeOpen) {
      const k = rpeOpen.dataset.rpeopen!;
      const fixKg = parseFloat(rpeOpen.dataset.fixkg ?? "");
      return rateSet(k, isFinite(fixKg) ? fixKg : null, rpeOpen.dataset.goal);
    }

    const done = t.closest<HTMLElement>("[data-done]");
    if (done) {
      const k = done.dataset.done!;
      let cur = false;
      getSessionFor(athleteId, selected).exercises.forEach((ex) => ex.sets.forEach((st) => { if (st.key === k) cur = st.done; }));
      return logSet(athleteId, selected, k, { done: !cur });
    }
    const same = t.closest<HTMLElement>("[data-same]");
    if (same) {
      const k = same.dataset.same!;
      const s = parseKg(body?.querySelector<HTMLInputElement>(`[data-wi="${k}"]`)?.dataset.seed || "");
      if (isFinite(s) && s > 0) logSet(athleteId, selected, k, { weightKg: s, failed: false });
      return;
    }
  });

  body?.addEventListener("change", (e) => {
    committed = e.target as Element; // this field shows the stored value again after saving
    try { onFieldChange(e.target as HTMLInputElement); } finally { committed = null; }
  });
  function onFieldChange(t: HTMLInputElement) {
    if (isLocked()) return;
    if (t.matches("[data-cf]")) {
      const id = t.dataset.cid!;
      const field = t.dataset.cf!;
      const v = t.value.trim();
      if (field === "rpe") {
        const n = parseInt(v.replace(/[^0-9]/g, ""), 10);
        logCardio(athleteId, selected, id, { rpe: v === "" || !Number.isFinite(n) ? undefined : Math.max(1, Math.min(10, n)) });
      } else if (field === "type") logCardio(athleteId, selected, id, { type: v || undefined });
      else if (field === "time") logCardio(athleteId, selected, id, { time: v || undefined });
      else if (field === "distance") logCardio(athleteId, selected, id, { distance: v || undefined });
      return;
    }
    if (t.matches("[data-secs]")) {
      const v = parseInt(t.value.replace(/[^0-9]/g, ""), 10);
      if (t.value.trim() === "") logSet(athleteId, selected, t.dataset.secs!, { heldSeconds: null, done: false });
      else if (Number.isFinite(v) && v > 0) logSet(athleteId, selected, t.dataset.secs!, { heldSeconds: v, done: true });
    }
    else if (t.matches("[data-wi]")) {
      const v = t.value.trim();
      if (v === "") {
        logSet(athleteId, selected, t.dataset.wi!, { weightKg: null });
      } else {
        let kg = parseKg(v);
        const cap = parseFloat(t.dataset.fixed ?? ""); // top of the range / the single fixed value
        const lo = parseFloat(t.dataset.fixmin ?? ""); // low end of the range (== cap when single)
        const rangeLabel = isFinite(lo) && isFinite(cap) && lo !== cap ? T`${fmtKg(lo)}–${fmtKg(cap)} kg range` : `${fmtKg(cap)} kg`;
        if (isFinite(cap) && isFinite(kg) && kg > cap) {
          // above the cap → clamp, and reassure (lighter is always the safe direction)
          showToast(T`That's above your ${rangeLabel}, so it's set to ${fmtKg(cap)} kg. Going lighter is always fine.`);
          kg = cap;
        } else if (isFinite(lo) && isFinite(kg) && kg < lo) {
          showToast(T`That's below your ${rangeLabel}. No problem, lighter is always fine.`);
        }
        if (isFinite(kg) && kg > 0 && kg <= MAX_SET_KG) {
          // Mislog guard — only for free (non-capped) entries: a value far above
          // everything known for this exercise is almost always a typo.
          if (!isFinite(cap)) {
            const ref = refWeight(t.dataset.wi!);
            if (ref >= 20 && kg > ref * 1.6 && kg - ref >= 25) {
              if (!confirm(T`${fmtKg(kg)} kg is well above anything logged for this exercise (best so far ${fmtKg(ref)} kg).\n\nIs that right?`)) {
                render(); // typo — revert the field to the stored value
                return;
              }
            }
          }
          logSet(athleteId, selected, t.dataset.wi!, { weightKg: kg, failed: false });
        } else {
          showToast(T`Enter a weight between 0 and ${MAX_SET_KG} kg.`);
          render(); // revert the field to the stored value
        }
      }
    }
  }
  // Enter / the keyboard's "Next" on a weight field logs it (via the blur→change
  // above) and jumps straight to the NEXT SET of the same exercise — never the next
  // exercise — so logging set after set is one keypress. Only on Enter, so tapping
  // away to the RPE button or another field is never hijacked. Stops on the last set.
  body?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const t = e.target as HTMLInputElement;
    if (isLocked() || !t.matches("[data-wi]")) return;
    e.preventDefault();
    const key = t.dataset.wi!;
    // "Next" on a fixed load that was left as it is = done at that load.
    const st = t.dataset.fixmin && t.value === t.defaultValue ? findSet(key) : undefined;
    if (st && (st.weightKg == null || st.prefill) && !st.failed) logSet(athleteId, selected, key, { weightKg: parseFloat(t.dataset.fixmin!) });
    t.blur(); // fires change → logs the weight → re-renders synchronously
    const parts = key.split("_");
    const si = Number(parts.pop());
    const nextEl = body?.querySelector<HTMLInputElement>(`[data-wi="${parts.join("_")}_${si + 1}"]`);
    if (nextEl) { nextEl.focus(); nextEl.select(); }
  });
  body?.addEventListener("blur", (e) => {
    const t = e.target as HTMLInputElement;
    if (!isLocked() && t.matches("[data-note]")) logSet(athleteId, selected, t.dataset.note!, { note: t.value });
  }, true);

  // Pain / session-RPE: tap opens the centered picker (guarded when locked).
  painBtn?.addEventListener("click", () => {
    if (!unlockGate()) return;
    ratePain(getSessionFor(athleteId, selected).pain);
  });
  sessRpeBtn?.addEventListener("click", () => {
    if (!unlockGate()) return;
    rateSession(getSessionFor(athleteId, selected).sessionRpe);
  });
  finishBtn?.addEventListener("click", () => {
    const s = getSessionFor(athleteId, selected);
    if (s.rest) return;
    if (s.confirmed) {
      if (confirm(T("Unlock this confirmed session to make changes?"))) setSessionMeta(athleteId, selected, { finished: false });
      return;
    }
    const { sets, setsLeft, rpeLeft } = openWork(s);
    if (setsLeft === 0 && rpeLeft === 0 && s.setCount > 0) {
      setSessionMeta(athleteId, selected, { finished: true });
      if (sets > 0) celebrate(); // nothing to share when all was skipped
    } else if (setsLeft === 0) {
      const open = openRpes(s);
      if (open.some((o) => o.rpe != null)) plannedSheet.open(open);
      else { showToast(T`Rate the RPE on every set first: ${rpeLeft} still to go.`); goTo((ex) => unrated(ex) > 0); }
    } else goTo((ex) => toDo(ex) > 0); // still sets to do
  });

  // A new Loom from the coach → popup (here too: the app may reopen on this screen).
  // Only on opening — never mid-logging, so it can't pop up between two sets.
  maybeLoomNotice(athleteId);
  const unsub = subscribeDashboard(() => render());
  render();

  return () => {
    unsub();
    closeLoomNotice();
    calendar.root.remove();
    slider.root.remove();
    skipPicker.root.remove();
    rmPopup.root.remove();
    plannedSheet.root.remove();
  };
}
