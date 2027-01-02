/**
 * A video from the phone, made smaller on the phone itself: 720p, 30 pictures a second, without sound. A minute of an iPhone is 60 to 400 MB,
 * this is about 20. What the camera hides in the file (where it was filmed!) is gone too, because every picture is drawn again. It takes as
 * long as the video lasts, and the app has to stay open.
 */
export const MAX_SECONDS = 60;
const AREA = 1280 * 720, LONG = 1280, BITS = 2_800_000;
/** H.264 first: every phone plays it. */
const KINDS = ["video/mp4;codecs=avc1.42E01F", "video/mp4;codecs=avc1.4D401F", "video/mp4;codecs=avc1", "video/webm;codecs=vp8", "video/webm"];
export const recorderKind = (): string | null => (typeof MediaRecorder === "undefined" || !("captureStream" in HTMLCanvasElement.prototype) ? null
  // Safari says yes to plain mp4 only, and that is H.264 there.
  : KINDS.find((k) => MediaRecorder.isTypeSupported(k)) ?? (MediaRecorder.isTypeSupported("video/mp4") ? "video/mp4" : null));

/** Even numbers, never larger than it was. */
export function fitSize(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, LONG / Math.max(w, h), Math.sqrt(AREA / (w * h))), even = (x: number) => Math.max(2, Math.floor((x * k) / 2 + 0.01) * 2);
  return { w: even(w), h: even(h) };
}
/** The still picture is what everybody loads: small, about 35 kB. */
const THUMB = 720;
function small(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const k = Math.min(1, THUMB / Math.max(canvas.width, canvas.height)), c = document.createElement("canvas");
  c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k); c.getContext("2d")!.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}
export class VideoError extends Error { constructor(public why: "long" | "unreadable" | "phone" | "stopped" | "stuck") { super(why); } }

/** Opens the chosen file in `v`: the preview, and later the source. */
export function openVideo(v: HTMLVideoElement, file: File): Promise<void> {
  return new Promise((done, fail) => {
    const late = setTimeout(() => fail(new VideoError("unreadable")), 20_000), end = (e?: VideoError) => { clearTimeout(late); v.onloadeddata = v.onerror = null; if (e) fail(e); else done(); };
    v.onloadeddata = () => end(!v.videoWidth ? new VideoError("unreadable") : isFinite(v.duration) && v.duration > MAX_SECONDS + 1 ? new VideoError("long") : undefined);
    v.onerror = () => end(new VideoError("unreadable"));
    v.src = URL.createObjectURL(file); v.load();
  });
}

export type Ready = { video: Blob; poster: Blob; w: number; h: number };
/** `v` is open (openVideo); call this from a tap, or a phone in low power mode refuses to play. `canvas` shows what is being made. */
export async function shrink(v: HTMLVideoElement, canvas: HTMLCanvasElement, on: (part: number) => void, stop: AbortSignal): Promise<Ready> {
  const kind = recorderKind(), ctx = canvas.getContext("2d");
  if (!kind || !ctx) throw new VideoError("phone");
  const { w, h } = fitSize(v.videoWidth, v.videoHeight), length = isFinite(v.duration) && v.duration > 0 ? v.duration : MAX_SECONDS;
  canvas.width = w; canvas.height = h;
  v.loop = false; v.controls = false; v.muted = true; v.pause();
  const playing = v.play(); // right away, while the tap still counts
  await playing.catch(() => { throw new VideoError("phone"); });
  v.pause();
  if (v.currentTime > 0) await new Promise<void>((r) => { const t = setTimeout(r, 3000); v.onseeked = () => { clearTimeout(t); v.onseeked = null; r(); }; v.currentTime = 0; });
  ctx.drawImage(v, 0, 0, w, h);

  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: kind, videoBitsPerSecond: BITS }), bits: Blob[] = [];
  let poster: Blob | null = null, picture: Promise<void> | null = null;
  const still = () => (picture ??= new Promise((r) => small(canvas).toBlob((b) => { poster = b; r(); }, "image/jpeg", 0.72)));
  const next = (f: () => void) => ("requestVideoFrameCallback" in v ? v.requestVideoFrameCallback(f) : requestAnimationFrame(f));
  const made = await new Promise<Blob>((done, fail) => {
    let over = false, seen = -1, since = Date.now();
    const end = (e?: VideoError) => {
      if (over) return;
      over = true; clearInterval(watch); document.removeEventListener("visibilitychange", away); stop.removeEventListener("abort", halt); v.onended = null; v.pause();
      if (e) { try { rec.stop(); } catch { /* not started */ } fail(e); return; }
      rec.onstop = () => done(new Blob(bits, { type: kind.split(";")[0] }));
      setTimeout(() => rec.stop(), 120); // the last picture still has to get in
    };
    const halt = () => end(new VideoError("stopped"));
    const draw = () => { if (over) return; ctx.drawImage(v, 0, 0, w, h); on(Math.min(1, v.currentTime / length)); if (v.currentTime > length * 0.4) void still(); if (v.currentTime > MAX_SECONDS + 1) end(); else next(draw); };
    // The phone stops a video behind another app: then the recording waits too.
    const away = () => { since = Date.now(); if (document.hidden) { v.pause(); if (rec.state === "recording") rec.pause(); } else { if (rec.state === "paused") rec.resume(); void v.play().catch(() => end(new VideoError("phone"))); } };
    const watch = setInterval(() => { if (document.hidden || v.currentTime !== seen) { seen = v.currentTime; since = Date.now(); } else if (Date.now() - since > 12_000) end(new VideoError("stuck")); }, 500);
    rec.ondataavailable = (e) => { if (e.data.size) bits.push(e.data); };
    rec.onerror = () => end(new VideoError("phone"));
    v.onended = () => end();
    document.addEventListener("visibilitychange", away); stop.addEventListener("abort", halt);
    if (stop.aborted) { halt(); return; }
    rec.start(1000); next(draw); void v.play().catch(() => end(new VideoError("phone")));
  });
  await still();
  if (!poster || made.size < 1000) throw new VideoError("phone");
  on(1);
  return { video: made, poster, w, h };
}
