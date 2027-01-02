import { LOCALE, T } from "../../lib/i18n";
import { getDashboard } from "../../lib/data/athleteData";
import { addDays } from "../../lib/program/program";
import { icon } from "./icons";
import { soft } from "./softText";
import { closeSheet, fillSheet, openSheet } from "./motion";
import { athleteBlocks, noteHasContent, NOTE_SECTIONS, SECTION_LABEL, type AthleteBlock, type BlockNote } from "../../lib/program/blockNotes";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const localIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });

/** The athlete's blocks, the one running today first if there is one. */
export function blocksFor(athleteId: string): AthleteBlock[] {
  const d = getDashboard(athleteId);
  return athleteBlocks(d.publishedWeeks, d.blockNotes, addDays);
}
/** The block that covers today, if any. */
export function currentBlock(blocks: AthleteBlock[], today = localIso()): AthleteBlock | undefined {
  return blocks.find((b) => b.start && b.end && b.start <= today && today <= b.end);
}

/**
 * "My blocks": every block the athlete has had (newest first) with the coach's
 * notes per lift and the block's Loom. The current block opens expanded; tap any
 * other to read it. Read-only — the coach writes these from the builder.
 */
export function openBlockNotes(athleteId: string): void {
  const blocks = blocksFor(athleteId);
  markLoomsSeen(athleteId, blocks.map((b) => b.note).filter((n): n is BlockNote => !!n));
  const today = localIso();
  const cur = currentBlock(blocks, today);
  const open = new Set<string>(cur ? [cur.key] : blocks[0] ? [blocks[0].key] : []);

  const root = document.createElement("div");
  root.dataset.sscPopup = "blocks";
  root.className = "n-shade";

  const card = (b: AthleteBlock) => {
    const isOpen = open.has(b.key);
    const isNow = b === cur;
    const upcoming = !!b.start && b.start > today;
    const has = noteHasContent(b.note);
    const span = b.start ? T`${fmtDay(b.start)} to ${fmtDay(b.end)}${b.weeks ? (b.weeks === 1 ? T(", 1 week") : T`, ${b.weeks} weeks`) : ""}` : "";
    const tag = isNow ? `<span class="n-badge">${T("Now")}</span>` : upcoming ? `<span class="n-badge">${T("Next")}</span>` : "";
    const head = `<button data-bn="${esc(b.key)}" aria-expanded="${isOpen}"><span style="flex:1;min-width:0"><b>${esc(soft(b.name))}</b>${tag}<br><span class="n-s">${span}${has ? `${span ? ". " : ""}<span class="n-acc">${T("Coach notes")}</span>` : ""}</span></span><span style="transform:rotate(${isOpen ? 180 : 0}deg);color:var(--n-faint)">${icon("down", "sm")}</span></button>`;
    if (!isOpen) return `<div class="n-block">${head}</div>`;
    const n = b.note;
    const loom = n?.loomUrl && /^https?:\/\//i.test(n.loomUrl)
      ? `<button data-loom="${esc(n.loomUrl)}" class="n-btn q" style="margin:0 0 18px">${icon("play", "sm")}${T("Watch the Loom")}</button>`
      : "";
    const secs = n
      ? NOTE_SECTIONS.filter((s) => n.sections[s]?.trim()).map((s) => `<h3>${SECTION_LABEL[s]}</h3><div class="txt">${esc(n.sections[s].trim())}</div>`).join("")
      : "";
    return `<div class="n-block">${head}${has ? `${loom}${secs}` : `<p class="n-2" style="padding-bottom:18px">${T("No coach notes for this block yet.")}</p>`}</div>`;
  };

  const render = () => {
    fillSheet(root, `<div class="n-sheet">
      <div class="n-head"><h2>${T("My blocks")}</h2><button data-bn-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <p class="n-lead" style="margin-bottom:8px">${T("Your coach's notes per block and lift.")}</p>
      ${blocks.length ? blocks.map(card).join("") : `<p class="n-empty">${T("No blocks yet. They show up here once your coach publishes your program.")}</p>`}
    </div>`);
  };
  render();
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest("[data-bn-close]")) return closeSheet(root, true);
    const loom = t.closest<HTMLElement>("[data-loom]");
    if (loom?.dataset.loom) { window.open(loom.dataset.loom, "_blank", "noopener"); return; }
    const head = t.closest<HTMLElement>("[data-bn]");
    if (head?.dataset.bn) {
      const k = head.dataset.bn;
      if (open.has(k)) open.delete(k); else open.add(k);
      render();
    }
  });
  document.body.appendChild(root);
  openSheet(root);
}

// --- "new Loom" notice -----------------------------------------------------------
// When the coach adds (or changes) a block's Loom, the athlete gets a popup the
// next time the app shows it: watch it, read the notes, or later. "Seen" is per
// block + Loom link, so editing only the text doesn't nag again; "Later" only
// snoozes it for this session.

const seenKey = (athleteId: string) => `ssc.athlete.loomSeen.${athleteId}`;
function seenLooms(athleteId: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(seenKey(athleteId)) || "{}") as Record<string, string>; } catch { return {}; }
}
function markLoomsSeen(athleteId: string, notes: BlockNote[]) {
  const seen = seenLooms(athleteId);
  let changed = false;
  for (const n of notes) if (n.loomUrl && !n.deleted && seen[n.id] !== n.loomUrl) { seen[n.id] = n.loomUrl; changed = true; }
  if (changed) { try { localStorage.setItem(seenKey(athleteId), JSON.stringify(seen)); } catch { /* ignore */ } }
}
const snoozed = new Set<string>(); // "Later" — this session only

/** The newest block note with a Loom the athlete hasn't seen yet. */
function unseenLoom(athleteId: string): BlockNote | undefined {
  const seen = seenLooms(athleteId);
  return Object.values(getDashboard(athleteId).blockNotes ?? {})
    .filter((n) => n && !n.deleted && n.loomUrl && /^https?:\/\//i.test(n.loomUrl) && seen[n.id] !== n.loomUrl && !snoozed.has(`${n.id}|${n.loomUrl}`))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/**
 * Show the "new Loom" popup if there is one and no other popup is open. Safe to call
 * on every data update (the note may only arrive after the cloud sync). Returns
 * true when it showed.
 */
export function maybeLoomNotice(athleteId: string): boolean {
  if (document.querySelector("[data-ssc-popup]")) return false;
  const n = unseenLoom(athleteId);
  if (!n?.loomUrl) return false;
  const root = document.createElement("div");
  root.dataset.sscPopup = "loom";
  root.className = "n-shade";
  root.innerHTML = `<div class="n-sheet n-msg">
      <div class="em">🎥</div>
      <h2>Nieuwe Loom van je coach</h2>
      <p class="n-lead">Je coach heeft een Loom${NOTE_SECTIONS.some((s) => n.sections[s]?.trim()) ? " en notities" : ""} toegevoegd voor <b style="font-weight:600;color:var(--n-ink)">${esc(soft(n.blockName))}</b>.</p>
      <button data-ln="watch" class="n-btn">Bekijk de Loom</button>
      <button data-ln="read" class="n-btn q" style="margin-top:8px">Lees de notities</button>
      <button data-ln="later" class="n-quiet">Later</button>
    </div>`;
  root.addEventListener("click", (e) => {
    const what = (e.target as HTMLElement).closest<HTMLElement>("[data-ln]")?.dataset.ln;
    if (!what) return;
    closeSheet(root, true);
    if (what === "later") { snoozed.add(`${n.id}|${n.loomUrl}`); return; }
    markLoomsSeen(athleteId, [n]);
    if (what === "watch") window.open(n.loomUrl!, "_blank", "noopener");
    else openBlockNotes(athleteId);
  });
  document.body.appendChild(root);
  openSheet(root);
  return true;
}

/** Remove a pending "new Loom" popup (screen unmount). */
export function closeLoomNotice() {
  document.querySelectorAll("[data-ssc-popup='loom']").forEach((el) => el.remove());
}
