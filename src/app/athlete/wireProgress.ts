import { T } from "../../lib/i18n";
import { exName } from "../../lib/program/exerciseNames";
import { getDashboard, subscribeDashboard, sessionOnDate } from "../../lib/data/athleteData";
import { DEFAULT_WEEK } from "../../lib/program/seedProgram";
import { liftProgress, weekTonnage, estimatedTotal, type LiftProgress, type SessionTonnage } from "../../lib/program/progress";
import { fmtKg } from "../../lib/calc/records";
import { runOn } from "./motion";
import { soft } from "./softText";
import type { MainLift } from "../../lib/program/program";

/**
 * Per-lift progress page (design 6a) — estimated-1RM card (lift selector +
 * weekly bars + rep-max tiles), tonnage card (week/block), and estimated total
 * + IPF GL. Bodyweight card removed (it lives on the dashboard / 6e).
 */

const LIFTS: { key: MainLift; label: string }[] = [
  { key: "squat", label: "Squat" },
  { key: "bench", label: "Bench" },
  { key: "deadlift", label: "Deadlift" },
];
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function e1rmCard(lift: MainLift, p: LiftProgress): string {
  const one = p.repMaxes[0]; // real 1RM (highest touched at ≥1 rep)
  const others = p.repMaxes.slice(1); // 2RM / 3RM / 4RM
  const maxE = Math.max(...p.weeks.map((w) => w.e1rm), 1);
  const bars = p.weeks
    .map((w, i) => `<span class="${i === p.weeks.length - 1 && w.e1rm > 0 ? "last" : ""}" title="${w.e1rm ? `${fmtKg(w.e1rm)} kg` : T("No sets")}"><span data-n="w${i}">${w.e1rm > 0 ? fmtKg(w.e1rm) : "–"}</span><i data-col="${i}" style="height:${w.e1rm > 0 ? Math.max(6, Math.round((w.e1rm / maxE) * 62)) : 3}px"></i>${w.label}</span>`)
    .join("");
  const li = (l: string, v: string, r = "", key = "") => `<div class="n-li n-num"><span style="flex:1;font-weight:500">${l}</span><b${key ? ` data-n="${key}"` : ""}>${v}</b>${r ? `<span class="n-s" style="width:34px;text-align:right">${r}</span>` : ""}</div>`;
  return `<div class="n-seg">${LIFTS.map((l) => `<button data-lift="${l.key}" class="${l.key === lift ? "on" : ""}">${l.label}</button>`).join("")}</div>
    <div class="n-num" style="margin-top:24px"><span class="n-2">${T("Heaviest single logged")}</span><div data-n="one" style="font-size:44px;line-height:1.15;font-weight:700;letter-spacing:-.03em">${one.weight != null ? `${fmtKg(one.weight)} kg` : "–"}</div></div>
    <div class="n-list">${others.map((rm) => li(`${rm.reps}RM`, rm.weight != null ? `${fmtKg(rm.weight)} kg` : "–", "", `rm${rm.reps}`)).join("")}</div>
    <div class="n-sec"><div class="n-between"><h2>${T("Estimated 1RM")}</h2><span class="n-s">${T`Last ${p.weeks.length} weeks`}</span></div>
      <div class="n-num" style="margin-top:6px"><span class="n-big" data-n="e1rm">${p.currentLabel}</span> <span class="n-s">${p.deltaLabel}</span></div>
      <div class="n-bars n-num">${bars}</div>
      <p class="n-s" style="margin-top:10px">${T("Calculated from each week's lowest-rep top set, not a tested max.")}</p></div>
    ${p.variants.length ? `<div class="n-sec"><h2>${T("Variations")}</h2><div class="n-list">${p.variants.map((v) => li(exName(v.name), `${fmtKg(v.weight)} kg`, `× ${v.reps}`)).join("")}</div></div>` : ""}`;
}

function tonnageCard(ton: { total: string; caption: string; sessions: SessionTonnage[] }, scope: "week" | "block"): string {
  const max = Math.max(...ton.sessions.map((s) => s.tonnage), 1);
  const bars =
    ton.sessions
      .map((s) => `<div class="n-num" style="display:flex;align-items:center;gap:12px;min-height:34px"><span class="n-2" style="width:96px;font-size:14px">${soft(s.label).replace(" · ", " ")}</span><span class="n-track"><i style="width:${Math.round((s.tonnage / max) * 100)}%"></i></span><span style="width:74px;text-align:right;font-weight:500;font-size:14px">${Math.round(s.tonnage).toLocaleString("de-DE")} kg</span></div>`)
      .join("") || `<p class="n-2">${scope === "week" ? T("No sessions logged yet this week.") : T("No sessions logged yet this block.")}</p>`;
  const scopeBtn = (key: "week" | "block", label: string) => `<button data-scope="${key}" class="${scope === key ? "on" : ""}">${label}</button>`;
  return `<div class="n-sec"><h2>${T("Tonnage")}</h2>
    <div class="n-seg" style="margin:12px 0 16px">${scopeBtn("week", T("This week"))}${scopeBtn("block", T("This block"))}</div>
    <div class="n-num"><span class="n-big" data-n="ton">${ton.total}</span> <span class="n-s">${ton.caption}</span></div>
    <div style="margin-top:8px">${bars}</div></div>`;
}

function estCard(est: { total: string; gl: string; glSub: string }): string {
  const row = (label: string, sub: string, val: string) => `<div class="n-row n-num"><span class="t"><b>${label}</b><span class="n-s">${sub}</span></span><span class="v">${val}</span></div>`;
  return `<div class="n-sec">${row(T("Estimated total"), "Squat + bench + deadlift", est.total)}${row(T("Estimated GL points"), est.glSub, est.gl)}</div>`;
}

export function wireProgress(host: HTMLElement, athleteId: string, initialLift: MainLift): () => void {
  const body = host.querySelector<HTMLElement>("#progressBody");
  const today = iso(new Date());
  let lift: MainLift = initialLift;
  let scope: "week" | "block" = "week";

  let shown = "";
  function render() {
    if (!body) return;
    const data = getDashboard(athleteId);
    const logs = data.programLogs ?? {};
    const baseName = lift === "deadlift" ? "dead" : lift;
    const basePr = data.prs.find((p) => new RegExp(baseName, "i").test(p.lift));
    const baseline = basePr ? parseFloat(basePr.value.replace(",", ".")) : 0;
    const tpl = data.programWeek ?? DEFAULT_WEEK;
    const on = (d: string) => sessionOnDate(data, d);
    const prog = liftProgress(tpl, logs, lift, data.weekStartsOn, today, baseline, 4, on);
    const ton = weekTonnage(tpl, logs, data.weekStartsOn, today, scope, data.blockStart, lift, on);
    const bwKg = data.bwEntries?.at(-1)?.kg ?? 68;
    const est = estimatedTotal(tpl, logs, data.weekStartsOn, today, data.athlete.sex, bwKg, on);
    const html = `<h1 style="margin-bottom:18px">${T("Progress")}</h1>${e1rmCard(lift, prog)}${tonnageCard(ton, scope)}${estCard(est)}`;
    if (html === shown) return; // a sync without changes: leave the screen (and its bars) alone
    shown = html;
    runOn(body, () => { body.innerHTML = html; });
  }

  body?.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const l = t.closest<HTMLElement>("[data-lift]");
    if (l?.dataset.lift) {
      lift = l.dataset.lift as MainLift;
      return render();
    }
    const sc = t.closest<HTMLElement>("[data-scope]");
    if (sc?.dataset.scope) {
      scope = sc.dataset.scope as "week" | "block";
      return render();
    }
  });

  const unsub = subscribeDashboard(render);
  render();
  return () => unsub();
}
