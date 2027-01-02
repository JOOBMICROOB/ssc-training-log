import { T } from "../../../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { eanProblem, normalizeEan } from "../../../lib/nutrition/ean";
import { readPhoto, watchVideo } from "./decode";
import { I, Sheet, SheetHead } from "./ui";

type Cam = "asking" | "on" | "denied" | "none" | "slow";
const WHY: Record<Exclude<Cam, "on" | "asking">, string> = {
  denied: T("The camera is blocked. Allow it in your browser settings, take a photo, or type the numbers."),
  none: T("There is no camera available here. Take a photo or type the numbers."),
  slow: T("The scanner couldn't load. Type the numbers instead."),
};

/** Camera, photo or typing: whatever the phone can do, there is always a way that works. */
export function Scanner({ onCode, onClose }: { onCode: (ean: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), track = useRef<MediaStreamTrack | null>(null), got = useRef(false);
  const [cam, setCam] = useState<Cam>("asking"), [torch, setTorch] = useState<boolean | null>(null), [text, setText] = useState(""), [msg, setMsg] = useState("");
  const closeRef = useRef<(then?: () => void) => void>(() => {});
  const found = (ean: string) => { if (got.current) return; got.current = true; try { navigator.vibrate?.(30); } catch { /* no buzz */ } closeRef.current(() => onCode(ean)); };

  useEffect(() => {
    let gone = false, stop = () => {};
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setCam("none"); return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (gone) { s.getTracks().forEach((t) => t.stop()); return; }
        const t = s.getVideoTracks()[0], v = video.current!;
        track.current = t; v.srcObject = s; await v.play().catch(() => {});
        setCam("on");
        if ((t.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(false);
        stop = watchVideo(v, found, () => setCam("slow"));
      } catch (e) { if (!gone) setCam((e as Error).name === "NotAllowedError" ? "denied" : "none"); }
    })();
    return () => { gone = true; stop(); track.current?.stop(); track.current = null; };
  }, []);

  const typed = () => { const p = eanProblem(text); if (p) setMsg(p); else found(normalizeEan(text)!); };
  const photo = async (f: File | undefined) => {
    if (!f) return;
    setMsg(T("Reading the photo…"));
    try { const c = await readPhoto(f); if (c) found(c); else setMsg(T("No barcode found in that photo. Hold it closer and straight, or type the numbers.")); }
    catch { setMsg(T("That photo couldn't be read. Type the numbers instead.")); }
  };
  return (
    <Sheet label={T("Scan a barcode")} onClose={onClose}>{(close) => { closeRef.current = close; return <>
      <SheetHead title={T("Scan a barcode")} onClose={() => close()} />
      <div className={`nu-cam${cam === "on" ? "" : " off"}`} style={cam === "on" || cam === "asking" ? undefined : { height: "auto", padding: "26px 0" }}>
        <video ref={video} playsInline muted style={cam === "on" ? undefined : { display: "none" }} />
        {cam === "asking" && <p>{T("Starting the camera…")}</p>}
        {cam !== "on" && cam !== "asking" && <p>{WHY[cam]}</p>}
        {cam === "on" && torch != null && <button className="nu-torch" aria-pressed={torch} onClick={() => { const on = !torch; setTorch(on); void track.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {}); }}>{torch ? T("Light off") : T("Light on")}</button>}
      </div>
      {cam === "on" && <p className="n-s" style={{ margin: "10px 0 0", textAlign: "center" }}>{T("Any direction works, no need to turn your phone.")}</p>}
      <form onSubmit={(e) => { e.preventDefault(); typed(); }} style={{ display: "flex", gap: 10, marginTop: 16 }}>
        <input className="n-field n-num" inputMode="numeric" autoComplete="off" aria-label={T("Barcode numbers")} placeholder={T("Or type the numbers")} value={text} maxLength={18} onChange={(e) => { setText(e.target.value.replace(/[^\d ]/g, "")); setMsg(""); }} />
        <button className="n-btn q" style={{ width: 96, minHeight: 52 }}>{T("Find")}</button>
      </form>
      {msg && <p className="nu-warn" role="status">{msg}</p>}
      <label className="n-row" style={{ cursor: "pointer", marginTop: 6 }}><I n="plus" /><span className="t">{T("Use a photo of the barcode")}</span><input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ""; }} /></label>
    </>; }}</Sheet>
  );
}
