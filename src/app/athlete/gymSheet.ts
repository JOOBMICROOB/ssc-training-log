import { T } from "../../lib/i18n";
import { getGyms, saveGym, removeGym, setMainGym } from "../../lib/data/athleteData";
import { icon } from "./icons";
import { closeSheet, fillSheet, openSheet } from "./motion";
import { GYM_TYPES, GYM_TYPE_SHORT, type Gym, type GymType } from "../../lib/program/gyms";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const head = (title: string, sub: string) => `<div class="n-head"><h2>${title}</h2><button data-g-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div><p class="n-lead">${sub}</p>`;

/**
 * "My gyms": the athlete's main gym plus any others they train at. Machine / cable /
 * dumbbell exercises are tracked per gym, so a second gym gets its own numbers.
 * With no gym yet it opens straight on the add form.
 */
export function openGyms(athleteId: string, onChange?: () => void): void {
  const root = document.createElement("div");
  root.dataset.sscPopup = "gyms";
  root.className = "n-shade";
  let editing: Gym | "new" | null = getGyms(athleteId).gyms.length ? null : "new";

  const form = (g: Gym | null, type: GymType | null) => {
    const first = !getGyms(athleteId).gyms.length;
    return `<div class="n-sheet">
      ${head(first ? T("Add your main gym") : g ? T("Edit gym") : T("Add a gym"), first ? T("Where you usually train. You can add a second one later.") : T("Machine, cable and dumbbell exercises get their own numbers per gym."))}
      <label class="n-label">${T("Gym name")}<input data-g-name class="n-field" style="margin-top:7px" placeholder="${T("Gym name")}" value="${esc(g?.name ?? "")}" autocomplete="off"></label>
      <label class="n-label">${T("City")}<input data-g-city class="n-field" style="margin-top:7px" placeholder="${T("City")}" value="${esc(g?.city ?? "")}" autocomplete="off"></label>
      <span class="n-label">${T("Type of gym")}</span>
      <div class="n-opts" style="margin:0 0 18px;grid-template-columns:1fr 1fr">${GYM_TYPES.map((t) => `<button data-g-type="${t.id}" class="${type === t.id ? "on" : ""}" style="font-size:14px;line-height:1.25">${t.label}</button>`).join("")}</div>
      <button data-g-save class="n-btn">${T("Save")}</button>
      ${first ? "" : `<button data-g-back class="n-quiet">${T("Back")}</button>`}
    </div>`;
  };

  const list = () => {
    const { gyms, mainId } = getGyms(athleteId);
    const row = (g: Gym) => {
      const main = g.id === mainId;
      return `<div class="n-block" style="padding:14px 0 8px"><div class="n-who">${icon("pin")}<div style="flex:1;min-width:0"><b>${esc(g.name)}${main ? `<span class="n-badge">${T("Main")}</span>` : ""}</b><span class="n-s">${esc([g.city, GYM_TYPE_SHORT[g.type]].filter(Boolean).join(", "))}</span></div></div>
        <div style="display:flex;gap:22px;padding-left:34px">${main ? "" : `<button data-g-main="${g.id}" class="n-link">${T("Make main")}</button>`}<button data-g-edit="${g.id}" class="n-link">${T("Edit")}</button><button data-g-del="${g.id}" class="n-link n-bad">${T("Remove")}</button></div></div>`;
    };
    return `<div class="n-sheet">
      ${head(T("My gyms"), T("Your main gym is the default for every session. Training somewhere else? Pick that gym at the top of the session."))}
      <div style="margin:8px 0 12px">${gyms.map(row).join("")}</div>
      <button data-g-add class="n-btn">${gyms.length ? T("Add another gym") : T("Add a gym")}</button>
    </div>`;
  };

  let pickedType: GymType | null = null; // the type tapped in the form (before saving)
  const render = () => {
    const base = editing && editing !== "new" ? editing : null;
    fillSheet(root, editing ? form(base, pickedType ?? base?.type ?? null) : list());
  };
  render();

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest("[data-g-close]")) { closeSheet(root, true); onChange?.(); return; }
    const typeBtn = t.closest<HTMLElement>("[data-g-type]");
    if (typeBtn) {
      const name = root.querySelector<HTMLInputElement>("[data-g-name]")?.value ?? "";
      const city = root.querySelector<HTMLInputElement>("[data-g-city]")?.value ?? "";
      pickedType = typeBtn.dataset.gType as GymType;
      render();
      const n = root.querySelector<HTMLInputElement>("[data-g-name]"); if (n) n.value = name;
      const c = root.querySelector<HTMLInputElement>("[data-g-city]"); if (c) c.value = city;
      return;
    }
    if (t.closest("[data-g-save]")) {
      const name = root.querySelector<HTMLInputElement>("[data-g-name]")?.value.trim() ?? "";
      const city = root.querySelector<HTMLInputElement>("[data-g-city]")?.value.trim() ?? "";
      const type = pickedType ?? (editing !== "new" && editing ? editing.type : null);
      if (!name) { alert(T("Give your gym a name.")); return; }
      if (!type) { alert(T("Pick the type of gym.")); return; }
      saveGym(athleteId, { id: editing !== "new" && editing ? editing.id : undefined, name, city, type });
      editing = null; pickedType = null;
      render(); onChange?.();
      return;
    }
    if (t.closest("[data-g-back]")) { editing = null; pickedType = null; render(); return; }
    if (t.closest("[data-g-add]")) { editing = "new"; pickedType = null; render(); return; }
    const ed = t.closest<HTMLElement>("[data-g-edit]");
    if (ed) { editing = getGyms(athleteId).gyms.find((g) => g.id === ed.dataset.gEdit) ?? null; pickedType = null; render(); return; }
    const mk = t.closest<HTMLElement>("[data-g-main]");
    if (mk) { setMainGym(athleteId, mk.dataset.gMain!); render(); onChange?.(); return; }
    const del = t.closest<HTMLElement>("[data-g-del]");
    if (del) {
      const g = getGyms(athleteId).gyms.find((x) => x.id === del.dataset.gDel);
      if (g && confirm(T`Remove ${g.name}? Sessions you trained there keep their numbers.`)) { removeGym(athleteId, g.id); render(); onChange?.(); }
    }
  });
  document.body.appendChild(root);
  openSheet(root);
}

/** Small picker: which gym is this session at? (plus a link to manage gyms) */
export function pickSessionGym(athleteId: string, currentId: string | undefined, onPick: (gymId: string) => void): void {
  const { gyms, mainId } = getGyms(athleteId);
  const root = document.createElement("div");
  root.dataset.sscPopup = "gympick";
  root.className = "n-shade";
  root.innerHTML = `<div class="n-sheet">
    ${head(T("Which gym today?"), T("Machine, cable and dumbbell exercises show your numbers from this gym."))}
    <div class="n-opts">${gyms.map((g) => `<button data-gp="${g.id}" class="${g.id === currentId ? "on" : ""}"><span>${esc(g.name)}<br><span class="n-s">${esc([g.id === mainId ? T("Main gym") : "", g.city, GYM_TYPE_SHORT[g.type]].filter(Boolean).join(", "))}</span></span>${g.id === currentId ? icon("check") : ""}</button>`).join("")}</div>
    <button data-gp-manage class="n-quiet">${T("Manage my gyms")}</button>
  </div>`;
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === root || t.closest("[data-g-close]")) return closeSheet(root, true);
    const p = t.closest<HTMLElement>("[data-gp]");
    if (p) { closeSheet(root, true); onPick(p.dataset.gp!); return; }
    if (t.closest("[data-gp-manage]")) { closeSheet(root, true); openGyms(athleteId); }
  });
  document.body.appendChild(root);
  openSheet(root);
}
