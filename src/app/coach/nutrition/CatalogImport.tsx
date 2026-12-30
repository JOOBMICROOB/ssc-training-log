import { useState } from "react";
import { catalogDiff, prepareCatalog, type CatalogPut, type Prepared } from "../../../lib/nutrition/catalog";
import type { CatalogRow } from "../../../lib/nutrition/catalogMerge";
import { parseCsv } from "../../../lib/nutrition/foods";
import { readXlsx } from "../../../lib/nutrition/xlsx";
import { showToast } from "../../athlete/toast";
import { Modal } from "../ProgramModals";
import { useCoach } from "./shared";

const nr = (n: number) => n.toLocaleString("en-GB");
const csv = (head: string[], rows: (string | number)[][], name: string) => {
  const cell = (x: string | number) => { const s = String(x).replace(/^[=+@-]/, "'$&"); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF", [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
const HEAD = ["group", "product", "brand", "barcode", "barcodes", "kcal", "protein", "carbs", "sugars", "fat"];
const line = (g: CatalogRow[], i: number) => g.map((r) => [i + 1, r.name, r.brand, r.codes[0], r.codes.length, r.kcal, r.protein, r.carbs, r.sugars ?? "", r.fat]);
type Ready = Prepared & { fresh: CatalogPut[]; changed: CatalogPut[]; gone: string[]; had: number };

/** The sheet of the nutritionist → the big product list. Nothing is saved before Update is pressed. */
export function CatalogImport({ onClose }: { onClose: () => void }) {
  const c = useCoach(), [r, setR] = useState<Ready | null>(null), [say, setSay] = useState(""), [bad, setBad] = useState(""), [done, setDone] = useState<number | null>(null), [sure, setSure] = useState(false);
  const read = async (f?: File) => {
    if (!f) return; setBad(""); setR(null); setSure(false); setSay("Reading the sheet…");
    await new Promise((x) => setTimeout(x, 60)); // let the words appear first
    try {
      const p = prepareCatalog(/\.xlsx$/i.test(f.name) ? await readXlsx(await f.arrayBuffer(), /^producten$/i) : parseCsv(await f.text()));
      if (p.problem) { setBad(p.problem); return; }
      setSay("Comparing with what is there…");
      const now = await c.catalogNow(); if (typeof now === "string") { setBad(now); return; }
      setR({ ...p, ...catalogDiff(p.rows, now), had: Object.keys(now).length });
    } catch { setBad("This file can't be read. Use the Excel file (.xlsx) or a CSV."); } finally { setSay(""); }
  };
  const total = r ? r.fresh.length + r.changed.length + r.gone.length : 0, many = !!r && r.gone.length > Math.max(200, r.had * 0.1);
  const go = async () => {
    if (!r) return; setDone(0); setBad("");
    const x = await c.updateCatalog([...r.fresh, ...r.changed], r.gone, setDone); setDone(null);
    if (x.problem) { setBad(`${nr(x.saved)} of ${nr(total)} saved. Then: ${x.problem} Choose the file again to go on where it stopped.`); setR(null); } else { showToast(`Product list updated, ${nr(r.rows.length)} products`); onClose(); }
  };
  return (
    <div className="cn-wide-modal"><Modal title="Update the product list" sub="Choose the sheet as Excel or CSV. In Google Sheets: File, Download, Microsoft Excel. Barcodes of the same product come together by themselves; another flavour, zero or light stays apart." onClose={() => { if (done == null) onClose(); }}>
      <div className="cn-form">
        {done == null && <div className="cn-acts"><label className="cc-mini cc-mini-solid">Choose the sheet<input type="file" accept=".xlsx,.csv,text/csv" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} /></label></div>}
        {say && <p className="cn-say" role="status">{say}</p>}
        {bad && <p className="cn-warn bad" role="alert">{bad}</p>}
        {r && <>
          <table className="cn-table n-num"><tbody>
            <tr><td>Rows in the sheet</td><td>{nr(r.read)}</td></tr>
            <tr><td>Products, each with all its barcodes</td><td><b>{nr(r.rows.length)}</b></td></tr>
            <tr><td>New</td><td>{nr(r.fresh.length)}</td></tr><tr><td>Changed</td><td>{nr(r.changed.length)}</td></tr><tr><td>No longer in the sheet</td><td>{nr(r.gone.length)}</td></tr>
          </tbody></table>
          <div className="cn-acts">
            {r.joined.length > 0 && <button className="cc-xbtn" onClick={() => csv(HEAD, r.joined.flatMap(line), "products-put-together.csv")}>Put together ({nr(r.joined.length)})</button>}
            {r.doubt.length > 0 && <button className="cc-xbtn" onClick={() => csv(HEAD, [...r.doubt].sort((a, b) => Math.max(...b.map((x) => x.codes.length)) - Math.max(...a.map((x) => x.codes.length))).flatMap(line), "products-to-check.csv")}>Same name, other values ({nr(r.doubt.length)})</button>}
            {r.skipped.length > 0 && <button className="cc-xbtn" onClick={() => csv(["line", "product", "why"], r.skipped.map((x) => [x.line, x.name, x.why]), "products-left-out.csv")}>Left out ({nr(r.skipped.length)})</button>}
          </div>
          {many && <label className="cn-warn" style={{ display: "flex", gap: 10 }}><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />{nr(r.gone.length)} products are not in this sheet any more, so athletes won't find them. That is right.</label>}
          {done != null ? <p className="cn-say" role="status">{nr(done)} of {nr(total)} saved. Keep this window open.</p>
            : total ? <button className="cc-mini cc-mini-solid" disabled={many && !sure} onClick={() => void go()}>Update {nr(total)} {total === 1 ? "Product" : "Products"}</button> : <p className="cn-say">Everything is up to date.</p>}
        </>}
      </div>
    </Modal></div>
  );
}
