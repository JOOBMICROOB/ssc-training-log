import { getDashboard, getSessionFor } from "../../lib/data/athleteData";
import { currentWeekWindow } from "../../lib/calc/adherence";
import { icon } from "./icons";
import { soft } from "./softText";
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

  const shareData = buildShareData(getSessionFor(athleteId, date), data.prs, weekSessions);
  const options = shareOptions(shareData);

  const overlay = document.createElement("div");
  overlay.className = "n-shade";
  const checker =
    "background-color:#6b7682;background-image:linear-gradient(45deg,#565f6a 25%,transparent 25%),linear-gradient(-45deg,#565f6a 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#565f6a 75%),linear-gradient(-45deg,transparent 75%,#565f6a 75%);background-size:24px 24px;background-position:0 0,0 12px,12px -12px,-12px 0;";
  const arrow = "display:none;position:absolute;top:calc(50% - 20px);width:40px;height:40px;border-radius:50%;background:rgba(17,26,36,.6);color:#fff;place-items:center;";
  overlay.innerHTML = `<div class="n-sheet">
      <div class="n-head"><h2>Share your session</h2><button data-close class="n-round" aria-label="Close">${icon("x")}</button></div>
      <p data-sub class="n-lead">A see-through sticker for your story.</p>
      <div style="position:relative;margin-top:14px;">
        <div data-scroller style="display:flex;overflow-x:auto;scroll-snap-type:x mandatory;border-radius:22px;scrollbar-width:none;min-height:160px;${checker}">
          <div style="flex:0 0 100%;display:grid;place-items:center;min-height:160px;color:#fff;font-weight:500">Making your image…</div>
        </div>
        <button data-prev aria-label="Previous layout" style="${arrow}left:8px;">${icon("back")}</button>
        <button data-next aria-label="Next layout" style="${arrow}right:8px;">${icon("go")}</button>
      </div>
      <div data-dots style="display:flex;justify-content:center;margin:6px 0 10px;"></div>
      <button data-share class="n-btn">Share to story</button>
      <button data-copy class="n-btn q" style="margin-top:8px">Copy image</button>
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
  const sub = overlay.querySelector<HTMLElement>("[data-sub]")!;
  const dotsWrap = overlay.querySelector<HTMLElement>("[data-dots]")!;

  let blobs: Blob[];
  try {
    blobs = await Promise.all(options.map((o) => renderCardPng(shareData, o.n)));
  } catch {
    scroller.innerHTML = '<div style="flex:0 0 100%;display:grid;place-items:center;min-height:160px;color:#fff;font-weight:500">Could not make the image.</div>';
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
    .map((_, i) => `<button data-dot="${i}" aria-label="Layout ${i + 1}" style="padding:10px 5px"><i style="display:block;width:8px;height:8px;border-radius:50%;background:var(--n-accent);opacity:${i === 0 ? 1 : 0.25}"></i></button>`)
    .join("");
  const dots = Array.from(dotsWrap.querySelectorAll<HTMLButtonElement>("[data-dot]"));
  const prev = overlay.querySelector<HTMLButtonElement>("[data-prev]")!;
  const next = overlay.querySelector<HTMLButtonElement>("[data-next]")!;
  if (multi) {
    prev.style.display = next.style.display = "grid";
  }

  const setCurrent = (i: number) => {
    current = Math.max(0, Math.min(options.length - 1, i));
    dots.forEach((d, j) => ((d.firstElementChild as HTMLElement).style.opacity = j === current ? "1" : ".25"));
    sub.textContent = multi
      ? `${soft(options[current].title)}, ${current + 1} of ${options.length}. Swipe for more.`
      : "A see-through sticker for your story.";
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
        await nav.share({ files: [file], title: "Session complete", text: "Session done — trained with Specific Strength Coaching." });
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
      copyBtn.textContent = "Copied";
      setTimeout(() => (copyBtn.textContent = "Copy image"), 1500);
    } else {
      download(current);
    }
  });
}
