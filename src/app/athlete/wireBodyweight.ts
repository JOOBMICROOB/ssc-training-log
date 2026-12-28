import {
  getDashboardModel,
  setBwRange,
  subscribeDashboard,
  type DashboardModel,
} from "../../lib/data/athleteData";
import { renderBwSvgInner, SOFT_STYLE, type BwRange } from "../../lib/calc/bwChart";
import { logWithConfirm } from "./bwLog";
import { soft } from "./softText";

/**
 * Wires the full bodyweight screen (design 6e): the glowing graph, the header
 * stats, the ALL / THIS MESO / THIS WEEK range selector (persisted, so the
 * dashboard sparkline matches), the log input, and the ✕ close.
 */

const RANGES: { key: BwRange; label: string }[] = [
  { key: "all", label: "All" },
  { key: "meso", label: "This block" },
  { key: "week", label: "This week" },
];

function txt(host: HTMLElement, id: string, v: string) {
  const el = host.querySelector<HTMLElement>(`#${id}`);
  if (el) el.textContent = v;
}

function render(host: HTMLElement, model: DashboardModel) {
  const bw = model.bw;
  txt(host, "bwHeaderLabel", soft(bw.headerLabel.replace("BODYWEIGHT · ", "")).replace("This meso", "This block"));
  txt(host, "bwBig", bw.currentLabel);
  txt(host, "bwDeltaBlock", bw.deltaBlock);
  txt(host, "bwClass", model.bodyweight.classLabel);
  txt(host, "bwNow", bw.currentKg == null ? "No weigh-in yet" : `Now ${bw.currentLabel}`);
  txt(host, "bwDeltaPrev", bw.deltaPrev);
  txt(host, "bwClassNote", model.bodyweight.note ? `${soft(model.bodyweight.note)}.` : "");

  const svg = host.querySelector("#bwFullSvg");
  if (svg) svg.innerHTML = renderBwSvgInner(bw, SOFT_STYLE);

  const axis = host.querySelector<HTMLElement>("#bwAxis");
  if (axis) axis.innerHTML = bw.labels.map((l) => `<span>${soft(l)}</span>`).join("");

  const ranges = host.querySelector<HTMLElement>("#bwRanges");
  if (ranges)
    ranges.innerHTML = RANGES.map(
      (r) =>
        `<button data-range="${r.key}" class="${r.key === bw.range ? "on" : ""}">${r.label}</button>`,
    ).join("");

  const input = host.querySelector<HTMLInputElement>("#bwFullInput");
  if (input) {
    if (document.activeElement !== input) input.value = "";
    input.placeholder = model.bwLoggedToday ? `Today: ${bw.currentLabel}` : "Today's weight";
  }
}

export function wireBodyweight(host: HTMLElement, athleteId: string, onClose: () => void): () => void {
  render(host, getDashboardModel(athleteId));

  host.querySelector<HTMLElement>("#bwClose")?.addEventListener("click", onClose);

  const ranges = host.querySelector<HTMLElement>("#bwRanges");
  ranges?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-range]");
    if (btn) setBwRange(athleteId, btn.dataset.range as BwRange);
  });

  const input = host.querySelector<HTMLInputElement>("#bwFullInput");
  const doLog = () => {
    const v = (input?.value || "").trim();
    if (v) logWithConfirm(athleteId, v);
  };
  host.querySelector<HTMLElement>("#bwFullLog")?.addEventListener("click", doLog);
  input?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") doLog();
  });

  const unsub = subscribeDashboard(() => render(host, getDashboardModel(athleteId)));
  return () => unsub();
}
