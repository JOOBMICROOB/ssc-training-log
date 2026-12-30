import { useState } from "react";
import { MANUAL, MANUAL_PDF, partsOfText, SIDES, type Block } from "./manual";
import { plain } from "../../../lib/nutrition/foodWords";

const T = ({ s }: { s: string }) => <>{partsOfText(s).map((p, i) => (p.b ? <b key={i}>{p.t}</b> : p.t))}</>;
const Part = ({ b }: { b: Block }) => (
  <div className="cn-mpart">{b.title && <h3>{b.title}</h3>}{b.text && <p><T s={b.text} /></p>}
    {b.steps && <ol>{b.steps.map((s) => <li key={s}><T s={s} /></li>)}</ol>}{b.list && <ul>{b.list.map((s) => <li key={s}><T s={s} /></li>)}</ul>}
    {b.tip && <p className="cn-mtip"><T s={b.tip} /></p>}
    {b.img && <img className={b.img.startsWith("atleet") ? "tall" : ""} src={`/manual/${b.img}.webp`} alt={b.alt ?? ""} width={b.img.startsWith("atleet") ? 600 : 1500} height={b.img.startsWith("atleet") ? 1298 : 992} loading="lazy" />}</div>
);
const words = (b: Block) => [b.title, b.text, b.tip, ...(b.steps ?? []), ...(b.list ?? [])].join(" ");

/** The manual to read in the console; everything in it comes from manual.ts, the same as the PDF. */
export default function Manual() {
  const [q, setQ] = useState(""), k = plain(q), found = MANUAL.filter((c) => !k || plain(`${c.title} ${c.intro} ${c.blocks.map(words).join(" ")}`).includes(k));
  const go = (id: string) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return (
    <div className="cc-page cn-manual" lang="nl">
      <div className="cn-between cn-mhead"><div><h1>Handleiding Nutrition</h1><p className="cc-cell-s">Voor coaches en over wat de atleet ziet. De knoppen staan er zoals ze in de app heten.</p></div><a className="cc-mini cc-mini-solid" href={MANUAL_PDF} download="Handleiding Nutrition.pdf">Download als PDF</a></div>
      <input className="cc-db-search" type="search" aria-label="Zoek in de handleiding" placeholder="Zoek in de handleiding" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="cn-mcols">
        <nav aria-label="Inhoud">{(Object.keys(SIDES) as (keyof typeof SIDES)[]).map((s) => { const l = found.filter((c) => c.side === s); return l.length > 0 && <div key={s}><b>{SIDES[s]}</b>{l.map((c) => <button key={c.id} onClick={() => go(c.id)}>{c.title}</button>)}</div>; })}</nav>
        <div>{found.map((c) => <section key={c.id} id={`m-${c.id}`} className="cc-panel"><span className="cc-cell-s">{SIDES[c.side]}</span><h2>{c.title}</h2><p>{c.intro}</p>{c.blocks.map((b, i) => <Part key={i} b={b} />)}</section>)}{!found.length && <p className="cc-cell-s">Niets gevonden voor “{q}”.</p>}</div>
      </div>
    </div>
  );
}
