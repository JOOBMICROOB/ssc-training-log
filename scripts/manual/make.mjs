/**
 * npm run manual: new pictures and a new PDF of the manual (src/app/coach/nutrition/manual.ts), in public/manual/.
 * Everything runs on this computer: a build of the app against a database in memory with the made-up people of sandbox/seed.mjs.
 * `npm run manual -- pdf` only makes the PDF again (a change in the text), `-- coach` or `-- athlete` one half of the pictures and the PDF. Needs a Mac with Google Chrome and cwebp.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBackend } from "../../sandbox/backend.mjs";
import { PASSWORD, seed } from "../../sandbox/seed.mjs";
import { MANUAL, partsOfText, SIDES } from "../../src/app/coach/nutrition/manual.ts";

const root = fileURLToPath(new URL("../../", import.meta.url)), out = join(root, "public/manual"), work = mkdtempSync(join(tmpdir(), "ssc-manual-")), PORT = 5178, HERE = `http://localhost:${PORT}`;
const only = process.argv[2];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- chrome --- */
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(work, "profile")}`, "--no-first-run", "--disable-background-networking", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const address = await new Promise((ok) => { let t = ""; chrome.stderr.on("data", (d) => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); });
const ws = new WebSocket(address); await new Promise((r) => { ws.onopen = r; });
let n = 0; const waiting = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true }, d.sessionId); const w = waiting.get(d.id); if (w) { waiting.delete(d.id); d.error ? w[1](new Error(d.error.message)) : w[0](d.result); } };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++n, late = setTimeout(() => no(new Error(`${method} took too long: ${(params.expression ?? "").slice(-300)}`)), 25_000); waiting.set(id, [(x) => { clearTimeout(late); ok(x); }, (x) => { clearTimeout(late); no(x); }]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const HELP = `const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),until=async(f)=>{for(let i=0;i<60;i++){const x=f();if(x)return x;await wait(150)}throw new Error('not there: '+f)},vis=(s,r=document)=>[...r.querySelectorAll(s)].filter(x=>x.getClientRects().length),top=()=>[...document.querySelectorAll('[data-nu-sheet], .cc-modal')].at(-1),
btn=(t,r=document)=>{const x=vis('button',r).find(x=>t.test(x.textContent.trim())||t.test(x.getAttribute('aria-label')||''));if(!x)throw new Error('no button '+t);return x},set=(e,v)=>{const P=e.tagName==='TEXTAREA'?HTMLTextAreaElement:e.tagName==='SELECT'?HTMLSelectElement:HTMLInputElement;Object.getOwnPropertyDescriptor(P.prototype,'value').set.call(e,v);e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))},
part=(t)=>vis('section').find(x=>t.test(x.querySelector('h2')?.innerText||x.innerText)),shut=async()=>{for(let i=0;i<4&&top();i++){(vis('button',top()).find(x=>/^(Close|Cancel)$/.test(x.textContent.trim()||x.getAttribute('aria-label')))).click();await wait(450)}};`;
async function page(width, height, phone) {
  const { browserContextId } = await send("Target.createBrowserContext"), { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }), c = (m, p) => send(m, p, sessionId);
  await c("Page.enable"); await c("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: phone }); await c("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  const run = async (code) => { const r = await c("Runtime.evaluate", { expression: `(async()=>{${HELP}${code}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\nin: ${code}`); return r.result.value; };
  const shot = async (name) => { await run(`document.querySelectorAll('.nu-undo, .cc-toast, .n-toast').forEach(x=>{x.style.visibility='hidden'});await wait(150)`); const { data } = await c("Page.captureScreenshot", { format: "png" }), png = join(work, `${name}.png`); writeFileSync(png, Buffer.from(data, "base64")); execFileSync("cwebp", ["-quiet", "-q", "80", "-resize", phone ? "600" : "1500", "0", png, "-o", join(out, `${name}.webp`)]); console.log("  ", name); };
  return { c, run, shot, go: async (url) => { await c("Page.navigate", { url }); await wait(1200); } };
}

/* -------------------------------------------------------------- pictures --- */
async function pictures() {
  execFileSync("npx", ["vite", "build", "--mode", "sandbox", "--outDir", join(work, "dist"), "--emptyOutDir"], { cwd: root, env: { ...process.env, VITE_SUPABASE_URL: HERE }, stdio: "ignore" });
  const api = await createBackend({ dir: undefined, log: () => {} }); await seed(api.db);
  // Three weeks without a weigh-in, for the dotted line; and a weekly check-in that is due today.
  const gone = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10), lena = "(select user_id from app_profiles where code = 'LENA')";
  await api.db.query(`update app_state set data = jsonb_set(data, '{bwEntries}', (select jsonb_agg(e) from jsonb_array_elements(data->'bwEntries') e where not (e->>'date' between '${gone(36)}' and '${gone(15)}'))) where user_id = ${lena}`);
  await api.db.query(`update nutri_settings set coach = jsonb_set(coach, '{checkin}', $1::text::jsonb) where user_id = ${lena}`, [JSON.stringify({ day: new Date().getDay(), since: gone(30) })]);
  const TYPE = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" }, dist = join(work, "dist");
  const server = http.createServer((q, r) => api.handle(q, r, () => { const p = decodeURIComponent(q.url.split("?")[0]); let f = join(dist, p); if (!f.startsWith(dist) || !existsSync(f) || statSync(f).isDirectory()) f = join(dist, p.startsWith("/coach") ? "coach.html" : "index.html"); r.setHeader("content-type", TYPE[extname(f)] ?? "application/octet-stream"); r.end(readFileSync(f)); }));
  server.on("upgrade", (q, k) => { if (q.url?.startsWith("/realtime/")) api.upgrade(q, k); }); await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
  const [coach, athlete] = [await page(1240, 820, false), await page(390, 844, true)];
  const both = await Promise.allSettled([only !== "athlete" && coachPictures(coach), only !== "coach" && athletePictures(athlete)]);
  server.closeAllConnections(); server.close();
  for (const r of both) if (r.status === "rejected") throw r.reason;
}
const signIn = (who) => `const i=vis('input');set(i.find(x=>x.type!=='password'),'${who}');set(i.find(x=>x.type==='password'),${JSON.stringify(PASSWORD)});await wait(100);btn(/log ?in|sign in/i).click();await wait(3200);`;
async function coachPictures({ go, run, shot }) {
  const to = (t, block = "start") => `part(${t}).scrollIntoView({block:'${block}'});scrollBy(0,-90);await wait(400);`;
  await go(`${HERE}/coach`); await run(signIn("head@sandbox.test"));
  await run(`for(const x of vis('.cc-modal button'))if(/nu niet|not now/i.test(x.innerText)){x.click();await wait(400)}await until(()=>document.querySelector('.cc-swap'));document.querySelector('.cc-swap').click();await until(()=>vis('.cn-row')[0]);await wait(900)`); await shot("coach-overzicht");
  await run(`btn(/^Access$/).click();await wait(900);const h=vis('h2').find(x=>/Athletes/.test(x.innerText));h.scrollIntoView();scrollBy(0,-90);await wait(300)`); await shot("coach-toegang");
  await run(`btn(/^Recipes$/).click();await wait(900)`); await shot("coach-recepten");
  await run(`btn(/^Food database$/).click();await wait(900)`); await shot("coach-producten");
  await run(`btn(/^Made by athletes/).click();await wait(900);vis('.cn-foods .cn-name')[0].click();await wait(700)`); await shot("coach-nakijken");
  await run(`await shut();btn(/^Overview$/).click();await wait(500);vis('.cn-row.cn-item').find(x=>/Lena/.test(x.innerText)).click();await wait(1500)`); await shot("coach-atleet");
  await run(`btn(/^Recap$/).click();await wait(900);const w=vis('.cc-wkbar-list button');(w.at(-2)??w.at(-1)).click();await wait(800);scrollTo(0,90);await wait(300)`); await shot("coach-recap");
  await run(`btn(/^Plan$/).click();await wait(900)`); await shot("coach-recap-plan");
  await run(`await shut();btn(/^Athlete$/).click();await wait(1200)`);
  await run(`${to("/^Check-in/")}`); await shot("coach-checkin");
  await run(`${to("/^Bodyweight/")}btn(/^From start$/).click();await wait(1500)`); await shot("coach-gewicht");
  await run(`btn(/^Edit hydration/).click();await wait(700);vis('.cn-show input',top())[1].click();await wait(200)`); await shot("coach-richtlijnen");
  await run(`await shut();btn(/^Edit supplements/).click();await wait(600);btn(/^Dosage range$/,top()).click();await wait(200);const i=vis('.supp.range input',top());set(i[0],'3');set(i[1],'5');await wait(200)`); await shot("coach-supplementen");
  await run(`await shut();const m=part(/^Template/);vis('.cn-plan button',m).find(x=>/^More/.test(x.getAttribute('aria-label')||x.title||'')).click();await wait(300);btn(/^Edit$/,vis('[role=menu]').at(-1)).click();await wait(900)`); await shot("coach-sjabloon");
  await run(`await shut();btn(/^New plan$/).click();await wait(700);btn(/^(Save|Start|Publish)/,top()).click();await wait(1500)`); await shot("coach-publiceren");
  await run(`btn(/^Change$/).click();await wait(800)`); await shot("coach-plan");
}
async function athletePictures({ go, run, shot }) {
  const popups = `for(let k=0;k<6;k++){for(const x of [...document.querySelectorAll('.n-shade:not([data-nu-sheet])')])if(getComputedStyle(x).display!=='none'){const l=[...x.querySelectorAll('button')].find(q=>/^(later|not now|close|liever niet|oké)/i.test(q.textContent.trim()))||x.querySelector('[data-close],.n-round');l?l.click():x.remove()}await wait(200)}`;
  await go(`${HERE}/`); await run(`${signIn("LENA")}${popups}vis('.n-flip')[0].click();await wait(2500);${popups}vis('button').find(x=>/I understand/.test(x.innerText))?.click();await wait(500)`); await shot("atleet-dagboek");
  await run(`btn(/^Log Food$/).click();await wait(600);const s=top().querySelector('select');set(s,[...s.options].find(x=>x.text==='Lunch').value);await wait(300);set(top().querySelector('input[type=search]'),'kwark');await wait(500)`); await shot("atleet-loggen");
  await run(`set(top().querySelector('input[type=search]'),'');await wait(300);btn(/^New food/,top()).click();await wait(700)`); await shot("atleet-product");
  await run(`await shut();btn(/^Water options$/).click();await wait(700)`); await shot("atleet-water");
  await run(`await shut();vis('.nu-weekly')[0].click();await wait(700)`); await shot("atleet-week");
  await run(`await shut();vis('[aria-label^="More for this day"]')[0].click();await wait(400);btn(/^My Data/,top()).click();await wait(900)`); await shot("atleet-privacy");
  await run(`await shut();btn(/^Check-in$/).click();await wait(800);vis('.nu-meal').find(x=>/^Daily check-in/.test(x.innerText)).querySelector('button').click();await wait(700)`); await shot("atleet-checkin");
  await run(`btn(/^2$/,top()).click();await wait(700)`); await shot("atleet-uitleg");
  await run(`await shut();btn(/^Mealplan$/).click();await wait(900)`); await shot("atleet-mealplan");
  await run(`btn(/^Guidelines$/).click();await wait(500);const e=[...document.querySelectorAll('*')].find(x=>x.children.length===0&&/^Minimum fiber intake/.test(x.textContent));e.scrollIntoView({block:'start'});vis('.n-stage')[0]&&(vis('.n-view')[0].closest('.n')||document.scrollingElement);await wait(500)`); await shot("atleet-richtlijnen");
  await run(`btn(/^Trends$/).click();await wait(900);btn(/^From start$/).click();await wait(1600)`); await shot("atleet-gewicht");
  await run(`btn(/^Food and water$/).click();await wait(1200)`); await shot("atleet-trends");
  await run(`btn(/^Diary$/).click();await wait(800);vis('.nu-torec')[0].click();await wait(1000)`); await shot("atleet-recepten");
}

/* ------------------------------------------------------------------- pdf --- */
async function pdf() {
  const jpeg = (name) => { const f = join(work, `${name}.jpg`); execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "72", join(out, `${name}.webp`), "--out", f], { stdio: "ignore" }); return readFileSync(f).toString("base64"); }; // a PDF keeps a JPEG as it is; anything else becomes many times bigger
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"), t = (s) => partsOfText(s).map((p) => (p.b ? `<b>${esc(p.t)}</b>` : esc(p.t))).join(""), list = (tag, l) => (l ? `<${tag}>${l.map((x) => `<li>${t(x)}</li>`).join("")}</${tag}>` : "");
  const pic = (b) => (b.img ? `<img class="${b.img.startsWith("atleet") ? "tall" : ""}" src="data:image/jpeg;base64,${jpeg(b.img)}" alt="${esc(b.alt ?? "")}">` : "");
  const block = (b) => { const side = b.img?.startsWith("atleet"), text = `${b.title ? `<h3>${esc(b.title)}</h3>` : ""}${b.text ? `<p>${t(b.text)}</p>` : ""}${list("ol", b.steps)}${list("ul", b.list)}${b.tip ? `<p class="tip">${t(b.tip)}</p>` : ""}`; return side ? `<div class="b two"><div>${text}</div>${pic(b)}</div>` : `<div class="b">${text}${pic(b)}</div>`; };
  const when = new Date().toLocaleDateString("nl-BE", { month: "long", year: "numeric" }), sides = Object.keys(SIDES);
  const html = `<!doctype html><html lang="nl"><meta charset="utf-8"><title>Handleiding Nutrition</title><style>
@page{size:A4;margin:18mm 17mm 20mm}*{box-sizing:border-box}body{margin:0;font:10.5pt/1.5 -apple-system,"Helvetica Neue",Arial,sans-serif;color:#16202b}h1{font-size:30pt;margin:0 0 6pt;letter-spacing:-.5pt}h2{font-size:19pt;margin:0 0 4pt;break-after:avoid}h3{font-size:12.5pt;margin:0 0 3pt;break-after:avoid}p{margin:0 0 6pt}ol,ul{margin:3pt 0 8pt;padding-left:15pt}li{margin:3pt 0}
.cover{height:235mm;display:flex;flex-direction:column;justify-content:center}.cover p{font-size:13pt;color:#51606f;max-width:120mm}.toc{break-before:page}.toc h2{margin-bottom:10pt}.toc h3{margin-top:14pt}.toc a{display:block;padding:4pt 0;color:inherit;text-decoration:none;border-bottom:.5pt solid #dfe5ea}
section{break-before:page}.k{font-size:9pt;color:#51606f}.in{font-size:12pt;color:#51606f;margin-bottom:12pt}.b{margin:0 0 15pt;break-inside:avoid}.b img{display:block;width:100%;margin-top:7pt;border:.75pt solid #dfe5ea;border-radius:7pt}.two{display:grid;grid-template-columns:1fr 52mm;gap:9mm;align-items:start}.two img.tall{margin:0;border-radius:11pt}.tip{padding:7pt 10pt;border-radius:7pt;background:#e8f1fb;color:#174f86}</style>
<div class="cover"><h1>Handleiding Nutrition</h1><p>Voor coaches van Specific Strength Coaching, en over wat de atleet in de app ziet. De knoppen staan er zoals ze in de app heten. De namen en cijfers op de foto's zijn verzonnen.</p><p>${when}</p></div>
<div class="toc"><h2>Inhoud</h2>${sides.map((s) => `<h3>${SIDES[s]}</h3>${MANUAL.filter((c) => c.side === s).map((c) => `<a href="#${c.id}">${esc(c.title)}</a>`).join("")}`).join("")}</div>
${sides.flatMap((s) => MANUAL.filter((c) => c.side === s)).map((c) => `<section id="${c.id}"><span class="k">${SIDES[c.side]}</span><h2>${esc(c.title)}</h2><p class="in">${t(c.intro)}</p>${c.blocks.map(block).join("")}</section>`).join("")}</html>`;
  const file = join(work, "manual.html"); writeFileSync(file, html);
  const p = await page(900, 1200, false); await p.go(`file://${file}`);
  const { data } = await p.c("Page.printToPDF", { preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: `<div style="width:100%;padding:0 17mm;font:8pt Helvetica;color:#7b8794;display:flex;justify-content:space-between"><span>Handleiding Nutrition</span><span class="pageNumber"></span></div>`, generateDocumentOutline: true, generateTaggedPDF: true });
  writeFileSync(join(out, "handleiding-nutrition.pdf"), Buffer.from(data, "base64")); console.log("   handleiding-nutrition.pdf");
}

let failed = 0;
try { if (only !== "pdf") await pictures(); await pdf(); } catch (e) { failed = 1; console.error(e.message); }
ws.close(); chrome.kill(); await wait(400); rmSync(work, { recursive: true, force: true, maxRetries: 5 }); process.exit(failed);
