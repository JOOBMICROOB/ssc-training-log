import { useLayoutEffect, useRef } from "react";
import { EASE_OUT, reducedMotion } from "./motion";
import { appRect } from "./upright";

export type Module = "training" | "nutrition";
const COLOR: Record<Module, string> = { training: "var(--n-ink)", nutrition: "var(--c-green)" };
const COVERED = 190, FILL = 210, BACK = 520, END = 840; // ms after the tap

/**
 * From Training to Nutrition and back: the emblem that was tapped flies to the middle, fills up
 * with the colour of the other half, and lands in its place on the new page. The page changes
 * (`onCovered`) while it is out of sight.
 *
 * The sheet has the page's own colour, never a bright one: Safari paints its bars in the colour
 * of such a sheet and lets go of it too late.
 */
export function Opening({ to, onCovered, onDone }: { to: Module; onCovered: () => void; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current!, shell = root.parentElement!;
    if (reducedMotion() || typeof root.animate !== "function") { onCovered(); onDone(); return; }
    const [sheet, em] = [...root.children] as HTMLElement[], fill = em.lastElementChild!;
    // Where the page's own emblem is, seen from the middle of the screen.
    const spot = () => {
      const el = shell.querySelector(".n-flip .em");
      if (!el) return null;
      const a = appRect(el), b = appRect(root);
      return `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.height / em.offsetHeight})`;
    };
    const middle = "translate(0px, 0px) scale(1)", from = spot();
    shell.classList.add("opening"); // hides the page's own emblem, this one stands in for it
    sheet.animate([{ opacity: 0 }, { opacity: 1 }], { duration: COVERED - 20, easing: "ease-out", fill: "both" });
    em.animate(from ? [{ transform: from }, { transform: middle }] : [{ transform: middle, opacity: 0 }, { transform: middle, opacity: 1 }], { duration: 340, easing: EASE_OUT, fill: "both" });
    fill.animate([{ clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { delay: FILL, duration: 270, easing: "ease-in-out", fill: "both" });
    const timers = [
      setTimeout(onCovered, COVERED),
      setTimeout(() => {
        const back = spot(), o = { duration: END - BACK, fill: "both" as const };
        em.animate(back ? [{ transform: middle }, { transform: back }] : [{ transform: middle, opacity: 1 }, { transform: middle, opacity: 0 }], { ...o, easing: "cubic-bezier(.5,0,.2,1)" });
        sheet.animate([{ opacity: 1 }, { opacity: 0 }], { ...o, easing: "ease-in-out" });
      }, BACK),
      setTimeout(onDone, END),
    ];
    return () => { timers.forEach(clearTimeout); shell.classList.remove("opening"); };
  }, [to]);
  return (
    <div className="n-open" ref={ref} aria-hidden="true">
      <div className="bg" />
      <div className="em"><i style={{ background: COLOR[to === "nutrition" ? "training" : "nutrition"] }} /><i style={{ background: COLOR[to] }} /></div>
    </div>
  );
}
