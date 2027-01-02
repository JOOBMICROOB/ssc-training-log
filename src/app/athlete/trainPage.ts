/**
 * Pieces of the training page: the bar of the session, the heads above the sets, a set that wasn't done (docs/TRAIN-V2.md).
 * Everything that saves stays in wireTraining.ts, this only makes what the page looks like (train.css, rhythm.css).
 */
import { T } from "../../lib/i18n";
import { setLogged, setNotDone, type LoggedSet, type Session, type SessionExercise } from "../../lib/program/program";
import { icon } from "./icons";

const NOTES = "ssc.train.notes";
const read = (k: string) => { try { return localStorage.getItem(k) === "1"; } catch { return false; } };
const write = (k: string, on: boolean) => { try { if (on) localStorage.setItem(k, "1"); else localStorage.removeItem(k); } catch { /* stays as it is */ } };

/** The line for notes under every set: one button for all of them. A set with a note always shows it. */
export const notesShown = () => read(NOTES);
export const toggleNotes = () => write(NOTES, !read(NOTES));

/** How far the session is, in percent of ALL sets: what was done, and what was skipped on top of that. */
export function sessionParts(s: Pick<Session, "exercises">): { done: number; skipped: number } {
  const all = s.exercises.flatMap((e) => e.sets.map((st) => (e.skipped || setNotDone(st) ? "skip" : setLogged(st) ? "done" : "open")));
  const part = (k: string) => (all.length ? Math.round((all.filter((x) => x === k).length / all.length) * 100) : 0);
  return { done: part("done"), skipped: part("skip") };
}
export const sessionBar = (s: Session): string => {
  const { done, skipped } = sessionParts(s), upTo = Math.min(100, done + skipped);
  const bar = (key: string, pct: number, cls: string) => `<i class="${cls}" data-bar="${key}" data-pct="${pct}" style="transform:translateX(${pct - 100}%)"></i>`;
  return `<div class="n-prog" role="progressbar" aria-valuenow="${done}" aria-label="${T("Sets logged")}">${bar("skipped", upTo, "off")}${bar("session", done, "")}</div>`;
};

/** The heads above the sets, with the button for notes where the last column is empty. */
export const columns = () => `<div class="n-g hd"><span></span><span>${T("Reps")}</span><span>RPE</span><span>Kg</span><button data-notes class="n-same" aria-pressed="${notesShown()}" aria-label="${T("Notes and velocity per set")}">${icon("edit")}</button></div>`;

/** A set that wasn't done: no field any more, a dash for its number and what was planned struck through. */
export function notDoneRow(st: LoggedSet, n: number, dis: string, notes: string): string {
  const planned = [st.targetReps && T`${st.targetReps} reps`, st.targetRpe && `@${st.targetRpe.replace(/\./g, ",")}`].filter(Boolean).join(" ");
  return `<div class="n-st off"><div class="off-r n-num"><span class="n-n" data-tick="${st.key}" data-on="0" aria-label="${T`Set ${n}`}">–</span><span class="t">${T`Not done${planned ? ` <s>${planned.replace(/[<>&]/g, "")}</s>` : ""}`}</span><button data-undone="${st.key}" ${dis} class="n-link">${T("Undo")}</button></div>${st.note ? `<div class="n-under wide">${notes}</div>` : ""}</div>`;
}

/** Once an exercise is started, what is left of it can be skipped in one go. */
export const restButton = (ex: SessionExercise, ei: number, left: number, locked: boolean) =>
  ex.loggedCount > 0 && left > 0 && !locked ? `<button data-rest="${ei}" class="n-txt">${T`I didn't do the ${left === 1 ? T("last set") : T`other ${left} sets`}`}</button>` : "";
