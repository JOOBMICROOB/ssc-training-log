import { T } from "../../lib/i18n";
import { getDashboard, getSessionFor } from "../../lib/data/athleteData";
import { currentWeekWindow } from "../../lib/calc/adherence";
import { icon } from "./icons";
import { closeSheet, openSheet } from "./motion";
import { buildShareData, renderCardPng, shareOptions } from "../../lib/share/sessionCard";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Shows the shareable "session complete" cards: renders each available layout as
 * a transparent sticker PNG, lets the athlete swipe between them, and offers the
 * phone's native share sheet (Instagram Stories etc.), with a save/copy fallback.
 */
export async function showShareSheet(athleteId: string, date: string) {
  const data = getDashboard(athleteId);

  // This week's sessions (for the weekly S/B/D layout).
  const start = currentWeekWindow(data.weekStartsOn, new Date(`${date}T00:00:00`)).start;
  const weekSessions = [];
  for (let i = 0; i < 7; i++) {
    const dd = new Date(start);
    dd.setDate(start.getDate() + i);
    const ds = iso(dd);
    if (ds !== date) weekSessions.push(getSessionFor(athleteId, ds));
  }

  const shareData = buildShareData(getSessionFor(athleteId, date), data.prs, weekSessions, data.athlete.sex === "female");
  const options = shareOptions(shareData);

  const overlay = document.createElement("div");
  overlay.className = "n-shade";
  // Only the preview has a colour behind it; the PNG itself is see-through.
  const behind = "background:linear-gradient(150deg,#1F3B57,#141B22 70%)";
  overlay.innerHTML = `<div class="n-sheet">
      <div class="n-head"><h2>${T("Share your session")}</h2><button data-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
      <p class="n-lead">${T("Copy it and paste it on your story. The background stays see-through.")}</p>
      <div style="position:relative;margin-top:14px;">
        <div data-scroller style="display:flex;overflow-x:auto;scroll-snap-type:x mandatory;border-radius:22px;scrollbar-width:none;min-height:160px;${behind}">
          <div style="flex:0 0 100%;display:grid;place-items:center;min-height:160px;color:#fff;font-weight:500">${T("Making your image…")}</div>
        </div>
      </div>
      <div style="display:flex;justify-content:center;align-items:center;gap:10px;margin:8px 0 12px">
        <button data-prev aria-label="${T("Previous layout")}" class="n-round" style="display:none">${icon("back")}</button>
        <div data-dots style="display:flex"></div>
        <button data-next aria-label="${T("Next layout")}" class="n-round" style="display:none">${icon("go")}</button>
      </div>
      <button data-copy class="n-btn">${T("Copy PNG")}</button>
      <button data-share class="n-btn q" style="margin-top:8px">${T("Share or save")}</button>
    </div>`;
  document.body.appendChild(overlay);
  openSheet(overlay);

  const urls: string[] = [];
  const cleanup = () => {
    urls.forEach((u) => URL.revokeObjectURL(u));
    closeSheet(overlay, true);
  };
  overlay.querySelector("[data-close]")?.addEventListener("click", cleanup);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) cleanup();
  });

  const scroller = overlay.querySelector<HTMLElement>("[data-scroller]")!;
  const dotsWrap = overlay.querySelector<HTMLElement>("[data-dots]")!;

  let blobs: Blob[];
  try {
    blobs = await Promise.all(options.map((o) => renderCardPng(shareData, o.n)));
  } catch {
    scroller.innerHTML = `<div style="flex:0 0 100%;display:grid;place-items:center;min-height:160px;color:#fff;font-weight:500">${T("Could not make the image.")}</div>`;
    return;
  }

  // Build one slide per layout.
  scroller.innerHTML = options
    .map((_, i) => {
      const u = URL.createObjectURL(blobs[i]);
      urls.push(u);
      return `<div style="flex:0 0 100%;scroll-snap-align:center;display:flex;align-items:center;justify-content:center;padding:18px 12px;box-sizing:border-box;"><img src="${u}" style="width:100%;height:auto;display:block;"></div>`;
    })
    .join("");

  // Dots + arrows + caption, tracking the current slide.
  let current = 0;
  const multi = options.length > 1;
  dotsWrap.innerHTML = options
    .map((_, i) => `<button data-dot="${i}" aria-label="${T`Layout ${i + 1}`}" style="padding:10px 5px"><i style="display:block;width:8px;height:8px;border-radius:50%;background:var(--n-accent);opacity:${i === 0 ? 1 : 0.25}"></i></button>`)
    .join("");
  const dots = Array.from(dotsWrap.querySelectorAll<HTMLButtonElement>("[data-dot]"));
  const prev = overlay.querySelector<HTMLButtonElement>("[data-prev]")!;
  const next = overlay.querySelector<HTMLButtonElement>("[data-next]")!;
  if (multi) {
    prev.style.display = next.style.display = "grid";
  }

  const setCurrent = (i: number) => {
    current = Math.max(0, Math.min(options.length - 1, i));
    prev.disabled = current === 0; next.disabled = current === options.length - 1;
    prev.style.opacity = prev.disabled ? ".35" : ""; next.style.opacity = next.disabled ? ".35" : "";
    dots.forEach((d, j) => ((d.firstElementChild as HTMLElement).style.opacity = j === current ? "1" : ".25"));
  };
  setCurrent(0);

  scroller.addEventListener("scroll", () => {
    const i = Math.round(scroller.scrollLeft / scroller.clientWidth);
    if (i !== current) setCurrent(i);
  });
  const goTo = (i: number) => scroller.scrollTo({ left: Math.max(0, Math.min(options.length - 1, i)) * scroller.clientWidth, behavior: "smooth" });
  dots.forEach((d, i) => d.addEventListener("click", () => goTo(i)));
  prev.addEventListener("click", () => goTo(current - 1));
  next.addEventListener("click", () => goTo(current + 1));

  const fileFor = (i: number) => new File([blobs[i]], `ssc-${options[i].title.toLowerCase().replace(/[^a-z]/g, "")}.png`, { type: "image/png" });
  const copyImage = async (i: number): Promise<boolean> => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ [blobs[i].type]: blobs[i] })]);
      return true;
    } catch {
      return false;
    }
  };
  const download = (i: number) => {
    const a = document.createElement("a");
    a.href = urls[i];
    a.download = fileFor(i).name;
    a.click();
  };

  const nav = navigator as Navigator & { canShare?: (d: { files?: File[] }) => boolean };
  overlay.querySelector("[data-share]")?.addEventListener("click", async () => {
    const file = fileFor(current);
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: T("Session complete"), text: T("Session done with Specific Strength Coaching.") });
      } catch {
        /* user cancelled */
      }
    } else if (!(await copyImage(current))) {
      download(current);
    }
  });
  const copyBtn = overlay.querySelector<HTMLButtonElement>("[data-copy]");
  copyBtn?.addEventListener("click", async () => {
    if (await copyImage(current)) {
      copyBtn.textContent = T("Copied");
      setTimeout(() => (copyBtn.textContent = T("Copy PNG")), 1500);
    } else {
      download(current);
    }
  });
}
