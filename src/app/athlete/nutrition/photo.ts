/** A small copy of a photo (max 720 px, well under the limit the database accepts). */
export async function photoToDataUrl(f: Blob, max = 720): Promise<string | null> {
  try {
    const b = await createImageBitmap(f), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement("canvas");
    c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close();
    for (const q of [0.8, 0.65, 0.5, 0.35]) { const u = c.toDataURL("image/jpeg", q); if (u.length < 190_000) return u; }
  } catch { /* not a picture */ }
  return null;
}
