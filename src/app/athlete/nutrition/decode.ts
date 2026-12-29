import { normalizeEan } from "../../../lib/nutrition/ean";

/**
 * Reading an EAN from the camera or a photo. Android's Chrome can do it itself; iPhones
 * can't (Safari has no BarcodeDetector), so there our own copy of the ZXing reader does
 * it. That is a download of about 1 MB, only at the first scan, from our own site.
 */
type Source = HTMLVideoElement | ImageBitmap;
type Detector = { detect: (s: Source) => Promise<{ rawValue: string }[]> };
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

let zxing: Promise<(img: ImageData, hard: boolean) => Promise<string[]>> | null = null;
const loadZxing = () => (zxing ??= (async () => {
  const [{ prepareZXingModule, readBarcodes }, wasm] = await Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]);
  await prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasm.default : prefix + path) }, fireImmediately: true });
  return async (img: ImageData, hard: boolean) => (await readBarcodes(img, { formats: ["EAN13", "EAN8", "UPCA"], tryHarder: hard, tryRotate: true, tryInvert: hard, maxNumberOfSymbols: 1 })).map((r) => r.text);
})().catch((e) => { zxing = null; throw e; }));

const canvas = () => document.createElement("canvas");
function pixels(s: Source, c: HTMLCanvasElement, max: number, crop: boolean, tilt = false): ImageData | null {
  const w = s instanceof HTMLVideoElement ? s.videoWidth : s.width, h = s instanceof HTMLVideoElement ? s.videoHeight : s.height;
  if (!w || !h) return null;
  // While filming only the middle matters: faster, and it ignores the pack next to it. A square,
  // so a code that stands up (a can, a bottle) fits as well, also with the phone on its side.
  const side = Math.min(w, h), cw = crop ? side : w, ch = crop ? side : h, k = Math.min(1, max / Math.max(cw, ch));
  c.width = Math.round(cw * k); c.height = Math.round(ch * k);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  if (tilt) { g.translate(c.width / 2, c.height / 2); g.rotate(Math.PI / 4); g.translate(-c.width / 2, -c.height / 2); }
  g.drawImage(s, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}
async function native(): Promise<Detector | null> {
  const D = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!D) return null;
  try { const f = (await D.getSupportedFormats?.()) ?? []; return f.includes("ean_13") && f.includes("ean_8") ? new D({ formats: ["ean_13", "ean_8", ...(f.includes("upc_a") ? ["upc_a"] : [])] }) : null; } catch { return null; }
}
const first = (codes: string[]) => { for (const c of codes) { const e = normalizeEan(c); if (e) return e; } return null; };

/** Watch a playing video until a code is seen twice in a row (one glance can misread). */
export function watchVideo(video: HTMLVideoElement, onCode: (ean: string) => void, onFail: () => void): () => void {
  let stop = false, last = "";
  void (async () => {
    let det = await native(), read: Awaited<ReturnType<typeof loadZxing>> | null = null;
    const c = canvas();
    let glance = 0;
    while (!stop) {
      if (video.readyState >= 2 && !document.hidden) {
        let code: string | null = null;
        try {
          if (det) code = first((await det.detect(video)).map((r) => r.rawValue));
          else { read ??= await loadZxing(); const look = glance++ % 3, img = pixels(video, c, 960, true, look === 2); if (img) code = first(await read(img, look === 1)); } // in turn: as it is, harder (small, badly lit), and tilted (a code held at an angle)
        } catch { if (det) det = null; else { if (!stop) onFail(); return; } }
        if (stop) return;
        if (code && code === last) { onCode(code); return; }
        if (code) last = code;
      }
      await new Promise((r) => setTimeout(r, last ? 60 : 140));
    }
  })();
  return () => { stop = true; };
}
export async function readPhoto(file: Blob): Promise<string | null> {
  const bmp = await createImageBitmap(file);
  try {
    const det = await native();
    if (det) { const c = first((await det.detect(bmp).catch(() => [])).map((r) => r.rawValue)); if (c) return c; }
    const read = await loadZxing(), c = canvas();
    for (const size of [1200, 2000, 700]) { const img = pixels(bmp, c, size, false); const code = img && first(await read(img, true)); if (code) return code; }
    return null;
  } finally { bmp.close(); }
}
