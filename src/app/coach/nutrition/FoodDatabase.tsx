import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isPhone } from "../phone";
import { fineText, kcalText } from "../../../lib/nutrition/calc";
import { eanProblem, normalizeEan } from "../../../lib/nutrition/ean";
import { CATEGORIES, codesOf, emptyFood, findDouble, foodErrors, foodKey, foodWarnings, isVerified, readFoods, searchFoods, splitCodes, withCodes, withVerified, writeFoods, type FoodDraft, type ImportRow } from "../../../lib/nutrition/foods";
import type { Food } from "../../../lib/nutrition/types";
import { localIso, uid } from "../../../lib/nutrition/calc";
import { photoToDataUrl } from "../../athlete/nutrition/photo";
import { Scanner } from "../../athlete/nutrition/Scanner";
import { Verified } from "../../athlete/nutrition/ui";
import { showToast } from "../../athlete/toast";
import { getAthleteUserId, type ClientRow } from "../coachData";
import { Icon } from "../Icon";
import { Menu, MenuItem } from "../Menu";
import { Modal } from "../ProgramModals";
import { CatalogImport } from "./CatalogImport";
import { useCatalog } from "../../athlete/nutrition/useCatalog";
import { SOURCE, asFood, isLookedUp } from "../../../lib/nutrition/catalog";
import { changesIn, type Report } from "../../../lib/nutrition/reports";
import { NumIn, useCoach } from "./shared";

type Show = "big" | "check" | "reports" | "active" | "archived" | "test" | "double" | "athletes";
const num = (f: Food): Food => ({ ...f, kcal: +f.kcal, protein: +f.protein, carbs: +f.carbs, fat: +f.fat, sat_fat: f.sat_fat == null ? null : +f.sat_fat, sugars: f.sugars == null ? null : +f.sugars, fiber: f.fiber == null ? null : +f.fiber, salt: f.salt == null ? null : +f.salt, package_size: f.package_size == null ? null : +f.package_size, serving_size: f.serving_size == null ? null : +f.serving_size });

export function FoodDatabase({ clients }: { clients: ClientRow[] }) {
  const c = useCoach(); useSyncExternalStore(c.subscribe, c.snapshot);
  const v = c.foods.snapshot(), [q, setQ] = useState(""), [cat, setCat] = useState(""), [show, setShow] = useState<Show>(c.reports.length ? "reports" : "active"), [edit, setEdit] = useState<{ food: Food | null; draft?: FoodDraft; from?: Food; check?: boolean; report?: Report } | null>(null), [link, setLink] = useState<{ codes: string[]; food?: Food } | null>(null), [incoming, setIncoming] = useState(false), [scan, setScan] = useState(false), [limit, setLimit] = useState(60), [mine, setMine] = useState<Food[]>([]), field = useRef<HTMLInputElement>(null);
  useEffect(() => { void c.foods.sync(true); void c.readReports(); }, [c]);
  const ids = clients.map((x) => getAthleteUserId(x.athleteId)).filter((x): x is string => !!x).join();
  useEffect(() => { let on = true; void c.athleteFoods(ids ? ids.split(",") : []).then((l) => on && setMine(l.map(num))); return () => { on = false; }; }, [ids, v]);
  const every = useMemo(() => c.foods.every().map(num), [v]), active = every.filter((f) => !f.archived);
  const doubles = useMemo(() => { const by = new Map<string, Food[]>(); for (const f of active) { const k = foodKey(f); by.set(k, [...(by.get(k) ?? []), f]); } return [...by.values()].filter((l) => l.length > 1).flat(); }, [v]);
  const [came, setCame] = useState<Food[]>([]); useEffect(() => { let on = true; void c.foods.catalog.recent().then((l) => on && l && setCame(l.map(num))); return () => { on = false; }; }, [v, show]);
  const pool = show === "check" ? came : show === "archived" ? every.filter((f) => f.archived) : show === "test" ? active.filter((f) => f.is_test) : show === "double" ? doubles : show === "athletes" ? mine : active;
  const code = normalizeEan(q), list = useMemo(() => {
    const p = cat ? pool.filter((f) => (f.category || "Other") === cat) : pool;
    if (code) return p.filter((f) => codesOf(f).includes(code));
    if (!q.trim() && show === "check") return p; // the newest first
    if (!q.trim()) return [...p].sort((a, b) => (show === "double" ? foodKey(a).localeCompare(foodKey(b)) : a.name.localeCompare(b.name)));
    return searchFoods(p.map((f) => ({ ...f, archived: false })), q, new Map(), 500).map((f) => pool.find((x) => x.id === f.id)!);
  }, [pool, q, cat, code, show]);
  const big = useCatalog(c.foods.catalog, show === "big" && !code ? q : ""), [scanned, setScanned] = useState<Food[]>([]), [stage, setStage] = useState<Stage>(""), [sheet, setSheet] = useState(false);
  useEffect(() => { setScanned([]); setStage(show === "big" && code ? "list" : ""); let on = true; if (show === "big" && code) void c.foods.catalog.scan(code, () => on && setStage("outside")).then((f) => { if (!on) return; setStage(typeof f === "string" ? f : f ? "" : "none"); setScanned(f && typeof f !== "string" ? [f] : []); }); return () => { on = false; }; }, [show, code]);
  const mineToo = (f: Food) => fresh({ ...f, id: uid(), source: withVerified(isLookedUp(f) ? SOURCE : f.source || SOURCE, false) }); // a copy of our own, which wins from then on
  const open = (f: Food) => setEdit(show === "check" ? { food: null, draft: { ...f, id: uid(), source: SOURCE }, check: true } : show === "athletes" ? { food: null, draft: { ...f, source: "athlete" }, from: f } : { food: f });
  /** Opens with what the athlete suggests filled in. One of the big list becomes ours when it is saved, and wins from then on. */
  const check = (r: Report) => {
    const own = c.foods.every().find((f) => f.id === r.food_id), val = Object.fromEntries(Object.entries(r.val).map(([k, x]) => [k, +x!]));
    if (own) setEdit({ food: { ...num(own), ...val }, report: r }); else if (r.big) setEdit({ food: null, draft: { ...num(asFood(r.big as Parameters<typeof asFood>[0])), id: uid(), source: SOURCE, ...val }, report: r });
  };
  const cats = [...new Set(pool.map((f) => f.category || "Other"))].sort(), tests = active.filter((f) => f.is_test).length;
  const fresh = (draft: Partial<FoodDraft> = {}) => setEdit({ food: null, draft: { ...emptyFood(), ...draft } });
  // A barcode scanner on the desk types the numbers and presses Enter: straight to the product, or to a new one.
  const enter = () => { if (!code) return; const f = c.foods.byBarcode(code); if (f) { setEdit({ food: num(f) }); setQ(""); } };
  const download = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([writeFoods(list)], { type: "text/csv;charset=utf-8" })); a.download = `foods-${localIso()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  const archive = async (f: Food, archived: boolean) => { const { client_at: _c, updated_at: _u, owner: _o, image: _i, ...rest } = f; const bad = await c.saveFood({ ...rest, archived }); showToast(bad ?? (archived ? `${f.name} archived` : `${f.name} is back`)); };
  return (
    <div className="cc-page">
      <div className="cc-head-row cn-hero">
        <div><h1>Food database</h1><p className="cc-sub">Our own products, used by every athlete with Nutrition. Changing a product never changes what is already in a diary.</p></div>
        <div className="cc-stats"><div className="cc-stat"><span className="cc-stat-k">Our products</span><span className="cc-stat-v">{active.length}</span></div><div className="cc-stat"><span className="cc-stat-k">With a barcode</span><span className="cc-stat-v">{active.filter((f) => f.barcode).length}</span></div>{tests > 0 && <div className="cc-stat"><span className="cc-stat-k">Test products</span><span className="cc-stat-v">{tests}</span></div>}</div>
      </div>
      <form className="cn-find" onSubmit={(e) => { e.preventDefault(); enter(); }}>
        <input ref={field} className="cc-db-search" autoFocus={!isPhone()} placeholder="Search a product or brand, or scan a barcode" aria-label="Search products" value={q} onChange={(e) => { setQ(e.target.value); setLimit(60); }} />
        <button type="button" className="cc-xbtn" onClick={() => setScan(true)}><Icon name="scan" className="sm" />Scan</button>
        <select className="cc-sel" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{cats.map((x) => <option key={x}>{x}</option>)}</select>
        <button type="button" className="cc-xbtn" onClick={() => setIncoming(true)}>Import</button><button type="button" className="cc-xbtn" onClick={download} disabled={!list.length}>Export {list.length}</button>
        <button type="button" className="cc-mini cc-mini-solid" onClick={() => fresh(code ? { barcode: code } : { name: q.trim() })}>New product</button>
      </form>
      <div className="cc-chips">{([["active", "Our own products"], ["big", "Big product list"], ["check", `Scanned, to check (${came.length < 100 ? came.length : "100+"})`], ["reports", `Reported (${c.reports.length})`], ["athletes", `Made by athletes (${mine.length})`], ["double", `Possible doubles (${doubles.length})`], ["test", `Test products (${tests})`], ["archived", "Archived"]] as [Show, string][]).map(([k, t]) => <button key={k} className="cc-chip" aria-current={show === k} onClick={() => { setShow(k); setLimit(60); }}>{t}</button>)}</div>
      {show === "big" ? <BigList hits={code ? scanned : big.hits} busy={big.state === "busy"} stage={code ? stage : ""} q={q} onOwn={mineToo} onSheet={() => setSheet(true)} /> : show === "reports" ? <Reports clients={clients} onCheck={check} /> : <>
      {show === "check" && <p className="cc-sub">Scanned by an athlete and found at Open Food Facts. Until you check them, only who scans the barcode gets them, with a note that nobody checked the numbers. Save and Verify makes it a product of our own, for everyone.</p>}
      {show === "athletes" && <p className="cc-sub">Products athletes typed in themselves. Open one, check it against the label, and Save and Verify puts it in the database for everyone.</p>}
      {code && !list.length && show !== "check" ? <div className="cc-panel" style={{ marginTop: 18, maxWidth: 520 }}><b>Barcode {code} isn't in the database yet.</b><div className="cn-acts"><button className="cc-xbtn" onClick={() => setShow("big")}>Look in the big list</button><button className="cc-mini" onClick={() => { fresh({ barcode: code }); setQ(""); }}>Add as a new product</button><button className="cc-xbtn" onClick={() => setLink({ codes: [code] })}>Another size of a product we have</button></div></div>
        : /^\d{6,}$/.test(q.replace(/\s/g, "")) && eanProblem(q) ? <p className="cn-info">{eanProblem(q)}</p>
        : !list.length ? <p className="cc-sub" style={{ marginTop: 22 }}>{c.foods.loaded ? "Nothing here." : "Loading…"}</p>
        : <div className="cn-scroll"><table className="cn-table cn-foods n-num"><thead><tr><th>Product</th><th>Category</th><th>Barcode</th><th>Serving</th><th>kcal</th><th>Protein</th><th>Carbs</th><th>Fat</th><th /></tr></thead><tbody>
          {list.slice(0, limit).map((f) => <tr key={f.id} title="Double-click to edit" onDoubleClick={(e) => { if (!(e.target as Element).closest("button, a, .cc-menu")) { getSelection()?.removeAllRanges(); open(f); } }}><td><button className="cn-name" onClick={() => open(f)}><b className="cn-vname">{f.name}<Verified f={f} /></b>{f.is_test && <span className="cn-tag warn">Test</span>}<span className="cc-cell-s">{f.brand || "No brand"}</span></button></td><td>{f.category || "—"}</td><td>{f.barcode ?? "—"}{!!f.other_barcodes?.length && <span className="cc-cell-s">and {f.other_barcodes.length} more</span>}</td><td>{f.serving_size ? `${f.serving_label || "Serving"}, ${fineText(f.serving_size)} ${f.unit}` : "—"}</td><td>{kcalText(f.kcal)}</td><td>{fineText(f.protein)}</td><td>{fineText(f.carbs)}</td><td>{fineText(f.fat)}</td><td>
            {show === "athletes" || show === "check" ? <button className="cc-xbtn" onClick={() => open(f)}>Check</button> : <Menu button={<Icon name="more" className="sm" />} title={`More for ${f.name}`}>{(close) => <><MenuItem icon="edit" onClick={() => { close(); setEdit({ food: f }); }}>Edit</MenuItem><MenuItem icon="copy" hint="For another flavour" onClick={() => { close(); setEdit({ food: null, draft: { ...f, id: uid(), barcode: null, other_barcodes: [], image: null, is_test: false, source: withVerified(f.source, false) } }); }}>Duplicate</MenuItem>{!f.archived && <MenuItem icon="swap" hint="One product, all barcodes together" onClick={() => { close(); setLink({ codes: codesOf(f), food: f }); }}>Same as another product</MenuItem>}<MenuItem icon={f.archived ? "redo" : "hide"} hint={f.archived ? undefined : "Diaries keep their numbers"} onClick={() => { close(); void archive(f, !f.archived); }}>{f.archived ? "Put back in use" : "Archive"}</MenuItem></>}</Menu>}
          </td></tr>)}
        </tbody></table><p className="cc-cell-s">Values per 100 g or 100 ml.</p>{list.length > limit && <button className="cc-xbtn" onClick={() => setLimit(limit + 100)}>Show more ({list.length - limit})</button>}</div>}
      </>}
      {sheet && <CatalogImport onClose={() => setSheet(false)} />}
      {edit && <FoodEditor key={edit.food?.id ?? edit.draft?.id} food={edit.food} draft={edit.draft} from={edit.from} check={edit.check} report={edit.report} onClose={(msg) => { setEdit(null); if (msg) showToast(msg); field.current?.focus(); }} onOpen={(f) => setEdit({ food: num(f) })} />}
      {incoming && <Importer onClose={() => setIncoming(false)} />}
      {scan && <Scanner onClose={() => setScan(false)} onCode={(ean) => { setScan(false); const f = c.foods.byBarcode(ean); if (f) setEdit({ food: num(f) }); else { setShow("active"); setCat(""); setQ(ean); } }} />}
      {link && <LinkTo codes={link.codes} from={link.food} onClose={(msg) => { setLink(null); if (msg) { setQ(""); showToast(msg); } }} />}
    </div>
  );
}

/** The big list: to look in, and to take one product over when something has to be different for our athletes. */
type Stage = "" | "list" | "outside" | "none" | "offline" | "away";
const STAGE: Record<Exclude<Stage, "">, string> = { list: "Looking in the big list…", outside: "Not in the big list. Looking it up at Open Food Facts…", none: "Not in the big list or at Open Food Facts, or it is in our own products.", offline: "No internet to look this up.", away: "Not in the big list, and Open Food Facts gives no answer. Try again in a moment." };
function BigList({ hits, busy, stage, q, onOwn, onSheet }: { hits: Food[]; busy: boolean; stage: Stage; q: string; onOwn: (f: Food) => void; onSheet: () => void }) {
  return <>
    <div className="cn-between" style={{ marginTop: 14 }}><p className="cc-sub" style={{ margin: 0 }}>Every athlete finds these when searching or scanning, after our own products. The sheet is where they are kept. A scanned barcode that isn't in here is looked up at Open Food Facts and waits under Scanned, to check.</p><button className="cc-mini" onClick={onSheet}>Update from the Sheet</button></div>
    {!q.trim() ? <p className="cc-sub" style={{ marginTop: 22 }}>Search a product or brand above, or scan a barcode. The list is too long to show as a whole, so it stays empty until you search.</p> : !hits.length ? <p className="cc-sub" role="status" style={{ marginTop: 22 }}>{stage ? STAGE[stage] : busy ? "Searching…" : "Nothing found, or it is in our own products."}</p>
      : <div className="cn-scroll"><table className="cn-table cn-foods n-num"><thead><tr><th>Product</th><th>Category</th><th>Barcode</th><th>kcal</th><th>Protein</th><th>Carbs</th><th>Fat</th><th /></tr></thead><tbody>
        {hits.map((f) => <tr key={f.id}><td><b className="cn-vname">{f.name}<Verified f={f} /></b>{isLookedUp(f) && <span className="cn-tag" style={{ marginLeft: 8 }}>Looked up</span>}<span className="cc-cell-s">{f.brand || "No brand"}</span></td><td>{f.category}</td><td>{f.barcode}{!!f.other_barcodes?.length && <span className="cc-cell-s">and {f.other_barcodes.length} more</span>}</td><td>{kcalText(f.kcal)}</td><td>{fineText(f.protein)}</td><td>{fineText(f.carbs)}</td><td>{fineText(f.fat)}</td><td><button className="cc-xbtn" style={{ whiteSpace: "nowrap" }} onClick={() => onOwn(f)}>Make Our Own</button></td></tr>)}
      </tbody></table><p className="cc-cell-s">Values per 100 g or 100 ml. Make Our Own copies a product, so you can change it; the update from the sheet never touches it.</p></div>}
  </>;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
/** What an athlete says is different: old → new. */
const Changes = ({ r }: { r: Report }) => <ul className="cn-changes n-num">{changesIn(r.was, r.val).map((x) => <li key={x.k}>{x.label} <s>{x.was == null ? "empty" : fineText(x.was)}</s> <b>{fineText(x.now)}</b> {x.unit}</li>)}</ul>;
function Reports({ clients, onCheck }: { clients: ClientRow[]; onCheck: (r: Report) => void }) {
  const c = useCoach(), [busy, setBusy] = useState(""), who = (id: string | null) => clients.find((x) => getAthleteUserId(x.athleteId) === id)?.name ?? "An athlete";
  const right = async (r: Report) => { setBusy(r.id); const bad = await c.reportDone(r.food_id, "right"); setBusy(""); showToast(bad ?? `${r.name} stays as it is`); };
  return <>
    <p className="cc-sub">An athlete says these values are different on the label. Nothing changes until you check them: Check opens the product with their numbers filled in.</p>
    {!c.reports.length ? <p className="cc-sub" style={{ marginTop: 22 }}>Nothing reported.</p> : <div className="cn-reports">{c.reports.map((r) => <div key={r.id} className="cc-panel">
      <div><b>{r.name}</b><span className="cc-cell-s">{[r.brand, `per 100 ${r.unit}`].filter(Boolean).join(" · ")}</span></div>
      <div><Changes r={r} />{r.note && <p className="cn-say">“{r.note}”</p>}<span className="cc-cell-s">{who(r.who)}, {day(r.at)}</span></div>
      <div className="cn-acts"><button className="cc-mini" onClick={() => onCheck(r)}>Check</button><button className="cc-xbtn" disabled={!!busy} onClick={() => void right(r)}>Values Are Right</button></div>
    </div>)}</div>}
  </>;
}

function FoodEditor({ food, draft, from, check, report, onClose, onOpen }: { /** an athlete says these values are wrong; theirs are filled in */ report?: Report; food: Food | null; draft?: FoodDraft; /** the product as an athlete typed it in: saving verifies it */ from?: Food; /** found at Open Food Facts: saving makes it ours, verified */ check?: boolean; onClose: (msg?: string) => void; onOpen: (f: Food) => void }) {
  const c = useCoach(), [f, setF] = useState<FoodDraft>(() => ({ ...(food ?? draft ?? emptyFood()) })), [others, setOthers] = useState((f.other_barcodes ?? []).join(" ")), [tried, setTried] = useState(false), [busy, setBusy] = useState(false), [bad, setBad] = useState(""), [image, setImage] = useState<string | null | undefined>(food || from ? undefined : draft?.image ?? undefined), [shown, setShown] = useState<string | null>(draft?.image ?? null);
  useEffect(() => { if (food ?? from) void c.foods.image((food ?? from)!.id).then((x) => setShown((s) => s ?? x)); }, [food?.id]);
  const set = <K extends keyof FoodDraft>(k: K, v: FoodDraft[K]) => setF((o) => ({ ...o, [k]: v }));
  const errors = foodErrors(f), warnings = foodWarnings(f), double = findDouble(f, c.foods.list());
  const save = async (again: boolean) => {
    setTried(true); if (errors.length || double?.by === "barcode") return;
    setBusy(true); setBad("");
    const { image: _i, client_at: _c, updated_at: _u, owner: _o, ...rest } = f as Food;
    const err = await (from ? c.verifyFood.bind(c) : c.saveFood.bind(c))({ ...rest, name: f.name.trim(), brand: f.brand.trim(), serving_label: f.serving_label.trim(), package_label: f.package_label.trim(), ...withCodes({ barcode: f.barcode, other_barcodes: splitCodes(others) }, []), source: from || check || report ? withVerified(f.source, true) : f.source || "coach", ...(image !== undefined ? { image } : {}) });
    if (!err && report) void c.reportDone(report.food_id, "changed").then((no) => no && showToast(`The product is saved, but the report is still open. ${no}`));
    setBusy(false);
    if (err) { setBad(err); return; }
    if (again) { showToast(`${f.name} saved`); setF({ ...emptyFood(), brand: f.brand, category: f.category, unit: f.unit }); setOthers(""); setImage(undefined); setShown(null); setTried(false); } else onClose(from || check || report ? `${f.name} is verified and in the database` : `${f.name} saved`);
  };
  const photo = async (file?: File) => { if (!file) return; const u = await photoToDataUrl(file); if (u) { setImage(u); setShown(u); } else setBad("This picture couldn't be read."); };
  const text = (k: "name" | "brand" | "package_label" | "serving_label", label: string, o: { ph?: string; opt?: boolean; max?: number } = {}) => <div className="cn-num"><label htmlFor={`cf-${k}`}>{label}{o.opt && <span> optional</span>}</label><input id={`cf-${k}`} className="cc-db-search" maxLength={o.max ?? 120} placeholder={o.ph} value={f[k]} autoFocus={k === "name" && !f.name} onChange={(e) => set(k, e.target.value)} /></div>;
  return (
    <div className="cn-wide-modal"><Modal title={food && !report ? "Edit product" : from || check || report ? "Check this product" : "New product"} sub={report ? "An athlete says the values are different. Their numbers are filled in: check every number against the label before you save. It changes for everyone, diaries keep what was logged." : check ? "Found at Open Food Facts, filled in by users. Check every number against the label; it becomes a verified product for everyone." : from ? "Typed in by an athlete. Check every number against the label; it becomes a verified product for everyone." : food ? "Diaries keep the values they were logged with." : "Take the numbers from the label, per 100 g or 100 ml."} onClose={() => onClose()}>
      <form className="cn-form" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
        <div className="cn-cols">{text("name", "Name")}{text("brand", "Brand", { opt: true })}<div className="cn-num"><label htmlFor="cf-cat">Category</label><select id="cf-cat" className="cc-db-search" value={f.category} onChange={(e) => set("category", e.target.value)}><option value="">Choose</option>{[...new Set([...CATEGORIES, f.category].filter(Boolean))].map((x) => <option key={x}>{x}</option>)}</select></div></div>
        <div className="cn-cols"><div className="cn-num"><label htmlFor="cf-code">Barcode <span>optional</span></label><input id="cf-code" className="cc-db-search" inputMode="numeric" value={f.barcode ?? ""} onChange={(e) => set("barcode", e.target.value.replace(/[^\d ]/g, "") || null)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />{f.barcode && <small>{normalizeEan(f.barcode) ? "Valid EAN" : eanProblem(f.barcode)}</small>}</div>
          <div className="cn-num"><label htmlFor="cf-unit">Measured in</label><select id="cf-unit" className="cc-db-search" value={f.unit} onChange={(e) => set("unit", e.target.value as "g" | "ml")}><option value="g">Grams</option><option value="ml">Millilitres</option></select></div>
          <div className="cn-photo">{shown ? <img src={shown} alt="" /> : <span className="cc-cell-s">No photo</span>}<label className="cc-xbtn">{shown ? "Change" : "Add photo"}<input type="file" accept="image/*" hidden onChange={(e) => void photo(e.target.files?.[0])} /></label>{shown && <button type="button" className="cn-link" onClick={() => { setImage(null); setShown(null); }}>Remove</button>}</div></div>
        <div className="cn-num"><label htmlFor="cf-others">Other barcodes of this product <span>optional</span></label><textarea id="cf-others" className="cc-db-search" rows={2} inputMode="numeric" placeholder="Can, large bottle, multipack, Christmas edition" value={others} onChange={(e) => { setOthers(e.target.value); set("other_barcodes", splitCodes(e.target.value)); }} /><small>With a space between them. Scanning any of them finds this product.</small></div>
        <b className="cn-k">Per 100 {f.unit}</b>{report && <div className="cn-info"><Changes r={report} />{report.note && <p className="cn-say">“{report.note}”</p>}</div>}
        <div className="cn-line eight"><NumIn label="Calories" unit="kcal" value={f.kcal} onValue={(n) => set("kcal", n ?? NaN)} bad={tried && !Number.isFinite(f.kcal)} /><NumIn label="Fat" unit="g" value={f.fat} onValue={(n) => set("fat", n ?? NaN)} bad={tried && !Number.isFinite(f.fat)} /><NumIn label="Saturated" unit="g" value={f.sat_fat} onValue={(n) => set("sat_fat", n)} /><NumIn label="Carbs" unit="g" value={f.carbs} onValue={(n) => set("carbs", n ?? NaN)} bad={tried && !Number.isFinite(f.carbs)} /><NumIn label="Sugar" unit="g" value={f.sugars} onValue={(n) => set("sugars", n)} /><NumIn label="Fiber" unit="g" value={f.fiber} onValue={(n) => set("fiber", n)} /><NumIn label="Protein" unit="g" value={f.protein} onValue={(n) => set("protein", n ?? NaN)} bad={tried && !Number.isFinite(f.protein)} /><NumIn label="Salt" unit="g" value={f.salt} onValue={(n) => set("salt", n)} /></div>
        <div className="cn-cols four">{text("serving_label", "One serving is", { ph: "slice, pot, scoop", opt: true, max: 60 })}<NumIn label="Serving size" optional unit={f.unit} value={f.serving_size} onValue={(n) => set("serving_size", n)} />{text("package_label", "Pack", { ph: "box, bottle, 6 x 125 g", opt: true, max: 60 })}<NumIn label="Pack size" optional unit={f.unit} value={f.package_size} onValue={(n) => set("package_size", n)} /></div>
        {f.is_test && <label className="cn-check"><input type="checkbox" checked onChange={() => set("is_test", false)} />Test product. Untick when the values are checked and real.</label>}
        {!f.is_test && !from && !check && !report && <label className="cn-check"><input type="checkbox" checked={isVerified(f)} onChange={(e) => set("source", withVerified(f.source, e.target.checked))} /><span>Verified: I held these values next to the label. Athletes see a small check.</span></label>}
        {double && <p className={`cn-warn${double.by === "barcode" ? " bad" : ""}`}>{double.by === "barcode" ? "This barcode is already on" : "Looks like the same product as"} {double.food.name}{double.food.brand ? `, ${double.food.brand}` : ""}. <button type="button" className="cn-link" onClick={() => onOpen(double.food)}>Open it</button></p>}
        {!errors.length && warnings.map((x) => <p key={x} className="cn-warn">{x}</p>)}
        {tried && errors.map((x) => <p key={x} className="cn-warn bad">{x}</p>)}{bad && <p className="cn-warn bad" role="alert">{bad}</p>}
        <div className="cc-modal-foot"><button type="button" className="cc-xbtn" onClick={() => onClose()}>Cancel</button>{!food && !from && !check && !report && <button type="button" className="cc-mini" disabled={busy} onClick={() => void save(true)}>Save and add another</button>}<button className="cc-mini cc-mini-solid" disabled={busy}>{busy ? "Saving…" : from || check || report ? "Save and Verify" : "Save"}</button></div>
      </form>
    </Modal></div>
  );
}

/** The same product under another barcode, or in the list twice: everything goes to one product. */
function LinkTo({ codes, from, onClose }: { codes: string[]; from?: Food; onClose: (msg?: string) => void }) {
  const c = useCoach(), [q, setQ] = useState(from ? from.name.split(" ").slice(0, 2).join(" ") : ""), [busy, setBusy] = useState(false), [bad, setBad] = useState("");
  const hits = searchFoods(c.foods.list().filter((f) => f.id !== from?.id), q, new Map(), 8).map(num);
  const strip = ({ client_at: _c, updated_at: _u, owner: _o, image: _i, ...rest }: Food) => rest;
  const go = async (to: Food) => {
    setBusy(true);
    const err = (await c.saveFood(withCodes(strip(to), codes))) ?? (from ? await c.saveFood({ ...strip(from), archived: true }) : null);
    setBusy(false); if (err) setBad(err); else onClose(from ? `${from.name} is now part of ${to.name}` : `Barcode added to ${to.name}`);
  };
  return (
    <Modal title={from ? `Same product as ${from.name}` : "Which product is it?"} sub={from ? "The product you choose stays and gets all the barcodes. This one goes to Archived; diaries keep their numbers." : `Barcode ${codes[0]} will find the product you choose.`} onClose={() => onClose()}>
      <input className="cc-db-search" autoFocus placeholder="Search a product or brand" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="cn-pick">{hits.map((f) => <button key={f.id} type="button" disabled={busy} onClick={() => void go(f)}><b>{f.name}</b><span className="cc-cell-s">{[f.brand, `${kcalText(f.kcal)} kcal, ${fineText(f.protein)} protein, ${fineText(f.carbs)} carbs, ${fineText(f.fat)} fat per 100 ${f.unit}`].filter(Boolean).join(" · ")}</span></button>)}{q.trim() && !hits.length && <p className="cc-sub">Nothing found.</p>}</div>
      {bad && <p className="cn-warn bad" role="alert">{bad}</p>}
      <div className="cc-modal-foot"><button type="button" className="cc-xbtn" onClick={() => onClose()}>Cancel</button></div>
    </Modal>
  );
}

const TEMPLATE = "name;brand;barcode;other_barcodes;category;unit;package_size;package_label;serving_size;serving_label;kcal;fat;sat_fat;carbs;sugars;fiber;protein;salt\r\n";
function Importer({ onClose }: { onClose: () => void }) {
  const c = useCoach(), [rows, setRows] = useState<ImportRow[] | null>(null), [problem, setProblem] = useState(""), [update, setUpdate] = useState(false), [busy, setBusy] = useState(0), [test, setTest] = useState(false);
  const read = async (f?: File) => {
    if (!f) return; setProblem("");
    if (/\.xlsx?$/i.test(f.name)) { setProblem("Save the sheet as CSV first. Excel: File, Save as, CSV. Google Sheets: File, Download, CSV."); return; }
    const buf = await f.arrayBuffer(); let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { text = new TextDecoder("windows-1252").decode(buf); } // Excel on Windows
    take(text);
  };
  const take = (text: string) => {
    if (!text.trim()) { setProblem(""); setRows(null); return; }
    // Our own products are on every phone, so the whole sheet never belongs here.
    if (text.split("\n", 5002).length > 5001) { setRows(null); setProblem("This is a very long list. Every phone keeps our own products, so that would make the app slow. Close this and use Big product list, Update from the Sheet."); return; }
    const r = readFoods(text, c.foods.every().map(num)); setProblem(r.problem ?? ""); setRows(r.problem ? null : r.rows);
  };
  const wrong = rows?.filter((r) => r.errors.length) ?? [], ok = rows?.filter((r) => !r.errors.length) ?? [], known = ok.filter((r) => r.double), fresh = ok.filter((r) => !r.double), odd = ok.filter((r) => r.warnings.length), more = update ? [] : known.filter((r) => codesOf(r.food).some((x) => !codesOf(r.double!.food).includes(x))), n = fresh.length + (update ? known.length : more.length);
  const go = async () => {
    setBusy(1);
    const list = [...fresh.map((r) => r.food), ...(update ? known.map((r) => ({ ...r.food, id: r.double!.food.id })) : [])].map((f) => ({ ...f, is_test: test, source: f.source || "import" })).concat(more.map((r) => { const { client_at: _c, updated_at: _u, owner: _o, ...was } = r.double!.food; return { ...withCodes(was, codesOf(r.food)), source: was.source || "import" }; })); // a new barcode of a product we have
    // Two lines for the same product: the last one counts.
    const once = [...new Map(list.map((f) => [f.id, f])).values()], r = await c.importFoods(once, setBusy);
    setBusy(0);
    if (r.problem) { setProblem(`${r.saved} saved. Then: ${r.problem}`); setRows(null); } else { showToast(`${r.saved} products saved`); onClose(); }
  };
  const template = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF", TEMPLATE], { type: "text/csv" })); a.download = "foods-template.csv"; a.click(); };
  return (
    <div className="cn-wide-modal"><Modal title="Import products" sub="A CSV file, or rows copied from Google Sheets, with one product per line, all its barcodes together, values per 100 g or 100 ml. Dutch and English column names both work. Nothing is saved until you press Import." onClose={onClose}>
      <div className="cn-form">
        <div className="cn-acts"><label className="cc-mini cc-mini-solid">Choose a file<input type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} /></label><button className="cc-xbtn" onClick={template}>Download an empty example</button></div>
        <textarea className="cc-db-search" rows={3} aria-label="Paste rows from a sheet" placeholder="Or copy the rows in Google Sheets, with the column names, and paste them here" onChange={(e) => take(e.target.value)} />
        {problem && <p className="cn-warn bad" role="alert">{problem}</p>}
        {rows && <>
          <div className="cn-facts n-num"><div><b>{fresh.length}</b><span>new</span></div><div><b>{known.length}</b><span>already in the database</span></div><div><b>{odd.length}</b><span>to check</span></div><div><b>{wrong.length}</b><span>with a mistake, left out</span></div></div>
          {known.length > 0 && <label className="cn-check"><input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} />Also overwrite the {known.length} that already exist (photos stay)</label>}
          {more.length > 0 && <p className="cn-info">{more.length} of them bring new barcodes. Those are added to the product we already have.</p>}
          <label className="cn-check"><input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />These are test products</label>
          {(wrong.length > 0 || odd.length > 0) && <div className="cn-scroll" style={{ maxHeight: 260 }}><table className="cn-table"><thead><tr><th>Line</th><th style={{ textAlign: "left" }}>Product</th><th style={{ textAlign: "left" }}>What to look at</th></tr></thead><tbody>{[...wrong, ...odd].slice(0, 200).map((r) => <tr key={r.line}><td>{r.line}</td><td style={{ textAlign: "left" }}>{r.food.name || "—"}</td><td style={{ textAlign: "left" }}>{[...r.errors, ...r.warnings].join(" ")}</td></tr>)}</tbody></table></div>}
        </>}
      </div>
      <div className="cc-modal-foot"><button className="cc-xbtn" onClick={onClose}>Cancel</button><button className="cc-mini cc-mini-solid" disabled={!n || !!busy} onClick={() => void go()}>{busy ? `Saving ${busy > 1 ? busy : ""}…` : `Import ${n || ""}`}</button></div>
    </Modal></div>
  );
}
