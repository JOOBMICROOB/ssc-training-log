/** Reads one sheet of an .xlsx in the browser, without a library: a zip with a few text files in it. */
const text = new TextDecoder();
async function files(buf: ArrayBuffer) {
  const v = new DataView(buf), b = new Uint8Array(buf); let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip");
  const out = new Map<string, () => Promise<string>>();
  for (let i = 0, at = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); i < n; i++) {
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), l = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
    out.set(text.decode(b.subarray(at + 46, at + 46 + l)), async () => {
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), part = b.subarray(start, start + size);
      return how === 0 ? text.decode(part) : new Response(new Blob([part as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw" as CompressionFormat))).text();
    });
    at += 46 + l + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plainXml = (s: string) => (s.includes("&") ? s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, k: string) => (k[0] === "#" ? String.fromCodePoint(k[1].toLowerCase() === "x" ? parseInt(k.slice(2), 16) : +k.slice(1)) : ENT[k] ?? m)) : s);
const textOf = (x: string) => { let s = ""; for (const m of x.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)) s += m[1]; return plainXml(s); };
const col = (ref: string) => { let n = 0; for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c < 65) break; n = n * 26 + c - 64; } return n - 1; };

/** `pick` chooses the sheet by its name; without a match the first one. */
export async function readXlsx(buf: ArrayBuffer, pick: RegExp): Promise<string[][]> {
  const z = await files(buf), open = async (p: string) => (await z.get(p)?.()) ?? "";
  const book = await open("xl/workbook.xml"), rels = await open("xl/_rels/workbook.xml.rels");
  const attr = (s: string, k: string) => plainXml(s.match(new RegExp(`\\s${k}="([^"]*)"`))?.[1] ?? "");
  const sheets = [...book.matchAll(/<sheet\s[^>]*>/g)].map((m) => ({ name: attr(m[0], "name"), rid: attr(m[0], "r:id") })), s = sheets.find((x) => pick.test(x.name)) ?? sheets[0];
  if (!s) throw new Error("no sheet");
  const target = [...rels.matchAll(/<Relationship\s[^>]*>/g)].find((m) => attr(m[0], "Id") === s.rid), path = attr(target?.[0] ?? "", "Target").replace(/^\/?(xl\/)?/, "xl/");
  const [strings, sheet] = await Promise.all([open("xl/sharedStrings.xml"), open(path)]), shared: string[] = [], rows: string[][] = [];
  for (const m of strings.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) shared.push(textOf(m[1] ?? ""));
  for (const r of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const out: string[] = [];
    for (const c of r[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (!c[2]) continue;
      const i = col(c[1].match(/r="([A-Z]+)/)?.[1] ?? ""), v = c[2].match(/<v[^>]*>([^<]*)<\/v>/)?.[1]; if (i < 0) continue;
      out[i] = /t="s"/.test(c[1]) ? shared[+(v ?? -1)] ?? "" : v != null ? plainXml(v) : textOf(c[2]);
    }
    rows.push(Array.from(out, (x) => x ?? ""));
  }
  return rows;
}
