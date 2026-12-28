import { getDashboard, subscribeDashboard, getMonthFor, optInComp, getAttemptPlans, type DashboardData } from "../../lib/data/athleteData";
import { icon } from "./icons";
import { autoWarmups, type AttemptPlan, type LiftKey, type Which } from "../coach/coachAttempts";

/**
 * Competitions (design 5a). Coach-managed meet calendar + the athlete's opt-ins.
 * Filter defaults to NATIONAL — international meets need a placement/selection,
 * so nationals are what most athletes look at first. The calendar overlays the
 * training-block colour codes (blue dot) with meet markers (national = blue
 * outline, international = navy fill) for clear contrast. Opting in is a one-way
 * action for the athlete: it takes a confirmation and then locks — only the
 * coach can withdraw an entry (they follow up from the dashboard).
 */

type Comp = DashboardData["competitions"][number];
type Filter = "all" | "national" | "international";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const esc = (s: string) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const isoLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Whole weeks between today and a meet date (never negative). */
function weeksOut(dateStr: string, today: string): number {
  const a = new Date(today + "T00:00:00");
  const b = new Date(dateStr + "T00:00:00");
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / (7 * 864e5)));
}
function weeksLabel(w: number) {
  return w <= 0 ? "this week" : `${w} week${w === 1 ? "" : "s"} out`;
}

export function wireCompetitions(host: HTMLElement, athleteId: string): () => void {
  const calEl = host.querySelector<HTMLElement>("#compCalendar");
  const countEl = host.querySelector<HTMLElement>("#compCount");
  const listEl = host.querySelector<HTMLElement>("#compList");

  const today = isoLocal(new Date());
  let filter: Filter = "national"; // default — internationals need selection
  // Calendar starts on the month of the next upcoming meet (or this month).
  const start = new Date(today + "T00:00:00");
  let year = start.getFullYear();
  let month = start.getMonth();

  const matches = (c: Comp) => filter === "all" || c.level === filter;

  function filterBtn(label: string, value: Filter): string {
    return `<button data-filter="${value}" class="${filter === value ? "on" : ""}">${label}</button>`;
  }

  function renderCalendar(d: DashboardData) {
    if (!calEl) return;
    const cells = getMonthFor(athleteId, year, month, today);

    // Map each visible day to a meet marker (respecting the active filter).
    const meetOn = new Map<string, { level: Comp["level"]; opted: boolean }>();
    for (const c of d.competitions) {
      if (!matches(c)) continue;
      const dd = new Date(c.date + "T00:00:00");
      if (dd.getFullYear() !== year || dd.getMonth() !== month) continue;
      const opted = d.optedInComps.includes(c.id);
      const prev = meetOn.get(c.date);
      // International outranks national on a shared day; an opt-in always wins.
      if (!prev || opted || (c.level === "international" && prev.level === "national"))
        meetOn.set(c.date, { level: c.level, opted: opted || prev?.opted || false });
    }

    const dayCells = cells
      .map((cell) => {
        if (!cell.date) return "<span></span>";
        const meet = meetOn.get(cell.date);
        const training = cell.status === "training" || cell.status === "logged";
        const cls = [meet ? (meet.level === "international" || meet.opted ? "now" : "meet") : "", cell.isToday ? "today" : ""].join(" ");
        const dot = !meet && training ? '<i style="position:absolute;bottom:3px;width:5px;height:5px;border-radius:50%;background:var(--n-mid)"></i>' : "";
        return `<span class="${cls}">${cell.day}${meet?.opted ? '<sup class="n-acc">★</sup>' : ""}${dot}</span>`;
      })
      .join("");

    calEl.innerHTML = `
      <div class="n-seg" style="margin-bottom:20px">${filterBtn("All", "all")}${filterBtn("National", "national")}${filterBtn("International", "international")}</div>
      <div class="n-head"><h2>${MONTHS_LONG[month]} ${year}</h2><span style="display:flex;gap:6px"><button data-nav="-1" class="n-round" aria-label="Previous month">${icon("back")}</button><button data-nav="1" class="n-round" aria-label="Next month">${icon("go")}</button></span></div>
      <div class="n-cal n-num">${["M", "T", "W", "T", "F", "S", "S"].map((w) => `<span class="h">${w}</span>`).join("")}${dayCells}</div>
      <div class="n-key n-s"><span><i style="width:6px;height:6px;background:var(--n-mid)"></i>Training</span><span><i style="border:2px solid var(--n-accent)"></i>National</span><span><i style="background:var(--n-btn)"></i>International</span></div>`;
  }

  function card(c: Comp, d: DashboardData): string {
    const opted = d.optedInComps.includes(c.id);
    const dd = new Date(c.date + "T00:00:00");
    const going = c.going + (opted ? 1 : 0);
    const plan = opted && (getAttemptPlans(athleteId)[c.id] as AttemptPlan | undefined)?.published;
    const past = c.date < today;
    const action = past
      ? plan ? `<button data-attempts="${c.id}" class="n-link">My attempts</button>` : ""
      : opted
      ? `<div class="n-between" style="margin-top:10px"><span class="n-good" style="display:flex;align-items:center;gap:8px;font-weight:600">${icon("check", "sm")}Your entry is confirmed</span><span class="n-s">${going} going</span></div>${plan ? `<button data-attempts="${c.id}" class="n-btn" style="margin-top:12px">My attempts</button>` : ""}`
      : `<div class="n-between" style="margin-top:4px"><button data-optin="${c.id}" class="n-link">Opt in to this meet</button><span class="n-s">${going} going</span></div>`;
    return `<div class="n-block" style="padding:18px 0 14px">
        <div style="display:flex;gap:14px;align-items:center"><div class="n-date n-num"><b>${dd.getDate()}</b>${MONTHS[dd.getMonth()]}</div>
          <div style="flex:1;min-width:0"><b style="font-weight:600;font-size:17px;line-height:1.3;display:block">${esc(c.name)}</b><span class="n-s">${esc(c.location)}, ${past ? "done" : weeksLabel(weeksOut(c.date, today))}. ${c.level === "international" ? "International" : "National"}</span></div></div>
        <div style="padding-left:68px">${action}</div>
      </div>`;
  }

  function render() {
    const d = getDashboard(athleteId);
    renderCalendar(d);

    const shown = d.competitions.filter(matches).slice().sort((a, b) => a.date.localeCompare(b.date));
    const upcoming = shown.filter((c) => c.date >= today);
    // Past meets only stay for athletes who lifted there (their attempts), newest first.
    const past = shown.filter((c) => c.date < today && d.optedInComps.includes(c.id)).reverse();
    const optedCount = upcoming.filter((c) => d.optedInComps.includes(c.id)).length;
    if (countEl)
      countEl.textContent = `${upcoming.length} coming up, ${optedCount} opted in`;
    if (listEl)
      listEl.innerHTML =
        (upcoming.length ? upcoming.map((c) => card(c, d)).join("") : `<p class="n-empty">No ${filter === "all" ? "" : filter + " "}meets coming up yet.</p>`) +
        (past.length ? `<div class="n-sec"><h2>Your past meets</h2>${past.map((c) => card(c, d)).join("")}</div>` : "");
  }

  calEl?.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const nav = t.closest<HTMLElement>("[data-nav]");
    if (nav) {
      month += Number(nav.dataset.nav);
      if (month < 0) { month = 11; year--; }
      if (month > 11) { month = 0; year++; }
      render();
      return;
    }
    const f = t.closest<HTMLElement>("[data-filter]");
    if (f?.dataset.filter) {
      filter = f.dataset.filter as Filter;
      render();
    }
  });

  listEl?.addEventListener("click", (e) => {
    const att = (e.target as HTMLElement).closest<HTMLElement>("[data-attempts]");
    if (att?.dataset.attempts) { openSheet(att.dataset.attempts); return; }
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-optin]");
    if (!b?.dataset.optin) return;
    const c = getDashboard(athleteId).competitions.find((x) => x.id === b.dataset.optin);
    if (!c) return;
    if (
      confirm(
        `Opt in to ${c.name}?\n\nThis confirms your entry and locks it — only your coach can withdraw you afterwards.`,
      )
    )
      optInComp(athleteId, c.id);
  });

  // ---- athlete attempt sheet (read view of the coach's plan + live ticks) ----
  const LIFTS: LiftKey[] = ["squat", "bench", "deadlift"];
  const WHICHES: Which[] = ["opener", "second", "third"];
  const LIFT_LABEL: Record<LiftKey, string> = { squat: "Squat", bench: "Bench press", deadlift: "Deadlift" };
  const WHICH_LABEL: Record<Which, string> = { opener: "Opener", second: "Second", third: "Third" };
  const kg = (n: number) => (n ? `${String(n).replace(".", ",")}` : "—");

  const overlay = document.createElement("div");
  overlay.className = "n n-full";
  overlay.style.cssText = "width:auto;height:auto;border-radius:0;display:none;";
  host.appendChild(overlay);
  const closeSheet = () => (overlay.style.display = "none");

  function statusChip(s: "pending" | "hit" | "miss"): string {
    return s === "hit" ? '<span class="n-good" style="font-weight:600">Good lift</span>' : s === "miss" ? '<span class="n-bad" style="font-weight:600">Missed</span>' : "";
  }

  function openSheet(compId: string) {
    const d = getDashboard(athleteId);
    const comp = d.competitions.find((c) => c.id === compId);
    if (!comp) return;
    overlay.dataset.comp = compId;
    const raw = getAttemptPlans(athleteId)[compId] as AttemptPlan | undefined;
    const plan = raw?.published ? raw : undefined; // only a published plan is visible
    const dd = new Date(comp.date + "T00:00:00");
    const head = `<div class="n-bar" style="position:sticky;top:0;z-index:1"><button data-close class="n-round" aria-label="Back">${icon("back")}</button><span class="n-2">${dd.getDate()} ${MONTHS[dd.getMonth()]} ${dd.getFullYear()}</span></div><div style="padding:8px 22px 0"><h1>${esc(comp.name)}</h1><p class="n-2" style="margin-top:4px">${esc(comp.location)}</p></div>`;

    if (!plan) {
      overlay.innerHTML = head + '<p class="n-empty">Your coach hasn\'t set your attempts for this meet yet. They show up here once they do.</p>';
      overlay.style.display = "flex";
      return;
    }

    const bestHit = (l: LiftKey) => { let b = 0; for (const w of WHICHES) if (plan.status[l][w] === "hit") b = Math.max(b, plan.attempts[l][w].neutral); return b; };
    const liveTotal = LIFTS.reduce((s, l) => s + bestHit(l), 0);
    const planned = LIFTS.reduce((s, l) => s + plan.attempts[l].third.neutral, 0);

    const liftBlocks = LIFTS.map((l) => {
      const warm = plan.warmups[l]?.trim() || autoWarmups(plan.attempts[l].opener.neutral);
      const rows = WHICHES.map((w) => {
        const a = plan.attempts[l][w];
        return `<div class="n-row n-num"><span class="n-2" style="width:62px">${WHICH_LABEL[w]}</span><span class="t"><b style="font-size:22px">${kg(a.neutral)} <span class="n-s">kg</span></b><span class="n-s">Low ${kg(a.low)}, high ${kg(a.high)}</span></span>${statusChip(plan.status[l][w])}</div>`;
      }).join("");
      return `<div class="n-sec" style="padding:0 22px"><h2>${LIFT_LABEL[l]}</h2>${warm ? `<p class="n-s" style="margin-top:4px">Warm-up: ${esc(warm)}</p>` : ""}${rows}</div>`;
    }).join("");

    const summary = `<div class="n-two n-num" style="padding:22px 22px 0"><div class="n-tot"><span class="n-s">Confirmed total</span><b>${liveTotal ? `${kg(liveTotal)} <small>kg</small>` : "–"}</b></div><div class="n-tot"><span class="n-s">Planned total</span><b>${kg(planned)} <small>kg</small></b></div></div>${plan.goals.placement ? `<p style="padding:14px 22px 0"><span class="n-2">Goal</span> <b style="font-weight:600">${esc(plan.goals.placement)}</b></p>` : ""}`;

    overlay.innerHTML = head + summary + liftBlocks + '<p class="n-s" style="padding:22px;text-align:center">Your coach updates this live during the meet.</p>';
    overlay.style.display = "flex";
  }

  overlay.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-close]")) closeSheet(); });

  const unsub = subscribeDashboard(() => { render(); if (overlay.style.display === "flex") { const id = overlay.dataset.comp; if (id) openSheet(id); } });
  render();
  return () => { unsub(); overlay.remove(); };
}
