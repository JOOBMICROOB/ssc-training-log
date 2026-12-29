import { useEffect, useMemo, useState } from "react";
import { kcalText, recipeItem, sum, uid } from "../../../lib/nutrition/calc";
import { freshItem } from "../../../lib/nutrition/mealPlans";
import { RECIPE_KINDS, type LibraryRecipe } from "../../../lib/nutrition/types";
import { photoToDataUrl } from "../../athlete/nutrition/photo";
import { showToast } from "../../athlete/toast";
import { Icon } from "../Icon";
import { Menu, MenuItem } from "../Menu";
import { Modal } from "../ProgramModals";
import { badAmount, ItemsEditor } from "./ItemsEditor";
import { NumIn, useCoach } from "./shared";

const blank = (): LibraryRecipe => ({ id: uid(), name: "", category: "", servings: 1, minutes: null, items: [], steps: "", image: null, archived: false, client_at: 0 });

/** Recipes for every athlete with Nutrition: they browse them under Recipes and log a serving with one tap. */
export function RecipeLibrary() {
  const c = useCoach(), lv = c.library.snapshot(), fv = c.foods.snapshot(), [q, setQ] = useState(""), [kind, setKind] = useState(""), [old, setOld] = useState(false), [edit, setEdit] = useState<LibraryRecipe | null>(null);
  useEffect(() => { void c.library.sync(true); }, [c]);
  const every = useMemo(() => c.library.every().map((r) => ({ ...r, servings: +r.servings, items: r.items.map((i) => freshItem(i, (id) => c.foods.get(id))) })).sort((a, b) => a.name.localeCompare(b.name)), [lv, fv]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean), list = every.filter((r) => r.archived === old && (!kind || r.category === kind) && words.every((w) => `${r.name} ${r.items.map((i) => i.name).join(" ")}`.toLowerCase().includes(w))), live = every.filter((r) => !r.archived);
  const put = async (r: LibraryRecipe, archived: boolean) => { const { client_at: _c, updated_at: _u, image: _i, ...rest } = r; showToast((await c.saveRecipe({ ...rest, archived })) ?? (archived ? `${r.name} archived` : `${r.name} is back`)); };
  return (
    <div className="cc-page">
      <div className="cc-head-row cn-hero"><div><h1>Recipes</h1><p className="cc-sub">For every athlete with Nutrition, numbers per serving. Changing a recipe never changes what is already in a diary.</p></div><div className="cc-stats"><div className="cc-stat"><span className="cc-stat-k">Recipes</span><span className="cc-stat-v">{live.length}</span></div></div></div>
      <div className="cn-find"><input className="cc-db-search" placeholder="Search a recipe or ingredient" aria-label="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="cc-sel" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All kinds</option>{RECIPE_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
        <button className="cc-mini cc-mini-solid" onClick={() => setEdit({ ...blank(), name: q.trim() })}>New recipe</button></div>
      {every.some((r) => r.archived) && <div className="cc-chips">{([[false, "In use"], [true, "Archived"]] as const).map(([k, t]) => <button key={t} className="cc-chip" aria-current={old === k} onClick={() => setOld(k)}>{t}</button>)}</div>}
      {!list.length ? <p className="cc-sub" style={{ marginTop: 22 }}>{!c.library.loaded ? "Loading…" : every.length ? "Nothing here." : "No recipes yet. Make the first one: athletes see it right away."}</p>
        : <div className="cn-recipes n-num">{list.map((r) => { const t = recipeItem(r).nutrients; return <div key={r.id} className="cn-recipe"><button className="cn-name" onClick={() => setEdit(r)}><b>{r.name}</b><span className="cc-cell-s">{[r.category, `${r.servings} serving${r.servings === 1 ? "" : "s"}`, r.minutes ? `${r.minutes} min` : ""].filter(Boolean).join(" · ")}</span><span className="cc-cell-s">{kcalText(t.kcal)} kcal · {Math.round(t.protein)} P · {Math.round(t.carbs)} C · {Math.round(t.fat)} F</span></button>
          <Menu button={<Icon name="more" className="sm" />} title={`More for ${r.name}`}>{(close) => <><MenuItem icon="edit" onClick={() => { close(); setEdit(r); }}>Edit</MenuItem><MenuItem icon="copy" onClick={() => { close(); setEdit({ ...structuredClone(r), id: uid(), name: `${r.name} (copy)`.slice(0, 120), client_at: 0 }); }}>Duplicate</MenuItem><MenuItem icon={r.archived ? "redo" : "hide"} hint={r.archived ? undefined : "Athletes no longer see it"} onClick={() => { close(); void put(r, !r.archived); }}>{r.archived ? "Put back in use" : "Archive"}</MenuItem></>}</Menu></div>; })}</div>}
      {edit && <RecipeEditor start={edit} isNew={!every.some((r) => r.id === edit.id)} onClose={(msg) => { setEdit(null); if (msg) showToast(msg); }} />}
    </div>
  );
}

function RecipeEditor({ start, isNew, onClose }: { start: LibraryRecipe; isNew: boolean; onClose: (msg?: string) => void }) {
  const c = useCoach(), [r, setR] = useState(start), [image, setImage] = useState<string | null | undefined>(undefined), [shown, setShown] = useState<string | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { if (!isNew) void c.library.image(start.id).then((x) => setShown((s) => s ?? x)); }, [start.id]);
  const set = (p: Partial<LibraryRecipe>) => setR((x) => ({ ...x, ...p })), good = r.servings > 0 && r.servings <= 100, okMin = r.minutes == null || (r.minutes >= 1 && r.minutes <= 1440), ok = !!r.name.trim() && good && okMin && r.items.length > 0 && !r.items.some(badAmount), t = sum(r.items.filter((i) => +i.amount > 0)), k = good ? r.servings : 1;
  const leave = () => { if ((JSON.stringify(r) === JSON.stringify(start) && image === undefined) || confirm("Close without saving?")) onClose(); };
  const save = async () => { const { client_at: _c, updated_at: _u, image: _i, ...rest } = r; setBusy(true); setErr(""); const bad = await c.saveRecipe({ ...rest, name: r.name.trim(), steps: r.steps.trim(), minutes: r.minutes == null ? null : Math.round(r.minutes), ...(image === undefined ? {} : { image }) }); setBusy(false); if (bad) setErr(bad); else onClose(`${r.name.trim()} saved`); };
  const photo = async (f?: File) => { if (!f) return; const u = await photoToDataUrl(f); if (u) { setImage(u); setShown(u); } else setErr("This picture couldn't be read."); };
  return (
    <div className="cn-wide-modal"><Modal title={isNew ? "New recipe" : "Edit recipe"} sub="Every athlete with Nutrition sees it under Recipes." onClose={leave}>
      <div className="cn-form">
        <div className="cn-num"><label htmlFor="lr-name">Name</label><input id="lr-name" className="cc-db-search" maxLength={120} value={r.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div className="cn-cols"><div className="cn-num"><label htmlFor="lr-kind">Kind</label><select id="lr-kind" className="cc-sel" style={{ width: "100%" }} value={r.category} onChange={(e) => set({ category: e.target.value })}><option value="">No kind</option>{RECIPE_KINDS.map((x) => <option key={x}>{x}</option>)}</select></div><NumIn label="Servings" value={Number.isFinite(r.servings) ? r.servings : null} bad={!good} onValue={(n) => set({ servings: n ?? NaN })} /><NumIn label="Time" optional unit="min" value={r.minutes} bad={!okMin} onValue={(n) => set({ minutes: n })} /></div>
        <section className="cn-mealbox"><b className="cn-k">Ingredients, for all servings together</b><ItemsEditor items={r.items} onItems={(items) => set({ items })} /></section>
        <div className="cn-info n-num"><b>Per serving {kcalText(t.kcal / k)} kcal</b>, {Math.round(t.protein / k)} g protein, {Math.round(t.carbs / k)} g carbs, {Math.round(t.fat / k)} g fat</div>
        <div className="cn-num"><label htmlFor="lr-steps">How to make it <span>optional</span></label><textarea id="lr-steps" className="cc-db-search" rows={5} maxLength={8000} value={r.steps} onChange={(e) => set({ steps: e.target.value })} /></div>
        <div className="cn-photo">{shown ? <img src={shown} alt="" /> : <span className="cc-cell-s">No photo</span>}<label className="cc-xbtn">{shown ? "Change" : "Add photo"}<input type="file" accept="image/*" hidden onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ""; }} /></label>{shown && <button className="cc-xbtn" onClick={() => { setImage(null); setShown(null); }}>Remove photo</button>}</div>
        {err && <p className="cn-warn bad" role="alert">{err}</p>}
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={leave}>Cancel</button><button className="cc-mini cc-mini-solid" disabled={!ok || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save recipe"}</button></div>
    </Modal></div>
  );
}
