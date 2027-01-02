import { useEffect, useRef, useState } from "react";
import "../athlete/color.css";
import { SocialChat, warmSocials } from "../athlete/social/SocialsPage";
import { videoWhy } from "../athlete/social/setText";
import { showToast } from "../athlete/toast";
import { localIso } from "../../lib/data/meets";
import { exName, resolveName } from "../../lib/program/exerciseNames";
import { share } from "../../lib/social/social";
import { draftPost, emptyDraft, type PostDraft } from "../../lib/social/draft";
import { MAX_SECONDS, openVideo, shrink, VideoError, type Ready } from "../../lib/social/video";
import { loadExercises } from "./coachProgram";
import { Icon } from "./Icon";
import "./social-coach.css";

/** What was typed and not posted yet: still there after a look at another page. */
let kept: PostDraft = emptyDraft();

const roomOf = (userId: string) => `coach:${userId}`;
/** The newest already here before the page is opened. */
export const warmRoom = (userId: string) => warmSocials(roomOf(userId), true);

/** Socials in the console: the chat of the athletes, to follow, to answer, to take down what doesn't belong, and to post in. */
export function SocialView({ userId, onSeen }: { userId: string; onSeen: () => void }) {
  const [posted, setPosted] = useState(0);
  return (
    <div className="cc-page so-page">
      <div className="n so-room">
        <SocialChat id={roomOf(userId)} boss onSeen={onSeen} posted={posted} empty={<p>Post the first message below, or wait for the first set an athlete shares.</p>} />
        <Composer onPosted={() => setPosted((n) => n + 1)} />
      </div>
    </div>
  );
}

function Composer({ onPosted }: { onPosted: () => void }) {
  const [d, setD] = useState(kept), [err, setErr] = useState(""), [film, setFilm] = useState(false), [busy, setBusy] = useState(""), [part, setPart] = useState(0);
  const file = useRef<HTMLInputElement>(null), video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null), stop = useRef<AbortController | null>(null), box = useRef<HTMLTextAreaElement>(null);
  const put = (x: Partial<PostDraft>) => { kept = { ...kept, ...x }; setD(kept); setErr(""); };
  const clear = () => { const v = video.current; if (v?.src) { URL.revokeObjectURL(v.src); v.removeAttribute("src"); v.load(); } setFilm(false); };
  useEffect(() => () => { if (stop.current) { stop.current.abort(); showToast("Not posted: you left the page while it was being sent.", 5000); } }, []);
  // The box grows with the text, up to six lines.
  useEffect(() => { const b = box.current!; b.style.height = "auto"; b.style.height = `${Math.min(b.scrollHeight, 156)}px`; }, [d.text]);

  const pick = async () => {
    const f = file.current!.files?.[0]; file.current!.value = "";
    if (!f) return;
    clear(); setErr(""); setBusy("Opening the video…");
    try { await openVideo(video.current!, f); setFilm(true); void video.current!.play().catch(() => {}); } catch (e) { clear(); setErr(videoWhy(e instanceof VideoError ? e : new VideoError("unreadable"))); }
    setBusy("");
  };
  const post = draftPost(d, film, (typed) => resolveName(typed, loadExercises().map((x) => x.name)));
  const send = async () => {
    if (busy || post === null) return;
    if (typeof post === "string") { setErr(post); return; }
    if (!navigator.onLine) { setErr("You are offline. Posting needs internet."); return; }
    const mine = (stop.current = new AbortController());
    setErr(""); setPart(0);
    try {
      let made: Ready | null = null;
      if (film) { setBusy("Preparing the video…"); made = await shrink(video.current!, canvas.current!, (p) => setPart(p * 0.6), mine.signal); } // first: a phone only plays while the tap is fresh
      setBusy("Posting…");
      await share({ ...post, day: localIso() }, made, (p) => setPart(0.6 + p * 0.4), mine.signal);
      stop.current = null; kept = emptyDraft(); setD(kept); clear(); onPosted();
    } catch (e) {
      if (stop.current !== mine || mine.signal.aborted) return; // left the page
      stop.current = null; void video.current?.play().catch(() => {});
      setErr(film || /too many/.test(String(e)) ? videoWhy(e) : "It didn't get through. Your message is still here: try again.");
    } finally { setBusy(""); }
  };

  const num = (k: "sets" | "reps" | "kg", label: string) => <label>{label}<input className="cc-db-search" inputMode={k === "kg" ? "decimal" : "numeric"} maxLength={6} value={d[k]} disabled={!!busy} onChange={(e) => put({ [k]: e.target.value })} /></label>;
  return (
    <form className="so-write" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {d.open && <div className="so-fields">
        <label className="wide">Exercise<input className="cc-db-search" list="so-ex" autoComplete="off" value={d.exercise} maxLength={80} disabled={!!busy} onChange={(e) => put({ exercise: e.target.value })} /></label>
        <datalist id="so-ex">{loadExercises().map((x) => <option key={x.id} value={exName(x.name)} />)}</datalist>
        {num("sets", "Sets")}{num("reps", "Reps")}{num("kg", "Kg")}
      </div>}
      <div className="so-film" hidden={!film}>
        <video ref={video} playsInline muted loop preload="auto" hidden={film && !!busy} /><canvas ref={canvas} hidden={!film || !busy} />
        <span>The sound is left out.</span>
        {!busy && <button type="button" className="cc-round" aria-label="Remove the video" onClick={clear}><Icon name="x" /></button>}
      </div>
      {err && <p className="so-wrong" role="alert">{err}</p>}
      <textarea ref={box} rows={1} maxLength={500} value={d.text} disabled={!!busy} aria-label="Message to all athletes" placeholder="Message to all athletes" onChange={(e) => put({ text: e.target.value })} />
      <div className="so-tools">
        <button type="button" className={d.open ? "on" : ""} aria-pressed={d.open} disabled={!!busy} onClick={() => put(d.open ? { open: false, exercise: "", sets: "", reps: "", kg: "" } : { open: true })}><Icon name="bar" />Set</button>
        <button type="button" className={film ? "on" : ""} title={`Up to ${MAX_SECONDS} seconds`} disabled={!!busy} onClick={() => file.current!.click()}><Icon name="film" />Video</button>
        <button type="submit" className="go" disabled={!!busy || post === null}>{busy && film && <i style={{ transform: `scaleX(${part})` }} />}<span>{busy || "Post"}</span></button>
      </div>
      <input ref={file} type="file" accept="video/*" hidden onChange={() => void pick()} />
    </form>
  );
}
