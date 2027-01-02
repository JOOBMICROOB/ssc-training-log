import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LOCALE, T } from "../../../lib/i18n";
import { localIso } from "../../../lib/data/meets";
import { addDays } from "../../../lib/nutrition/calc";
import { exName } from "../../../lib/program/exerciseNames";
import { prText } from "../../../lib/social/shared";
import { staffPhoto } from "../../../lib/data/staffPhotos";
import { emojiIn, EMOJIS, loadFeed, mergeFeed, KEPT_DAYS, PAGE, react, removePost, sawAll, sign, tidy, withReaction, type Post } from "../../../lib/social/social";
import { icon } from "../icons";
import { closeSheet, openSheet, screenIn } from "../motion";
import { showToast } from "../toast";
import { appRect } from "../upright";
import { backdrop, turnBackdrop, warmBackdrop, WIDE } from "./backdrop";
import { rpeText, setText } from "./setText";
import "./social.css";

const Ic = ({ n }: { n: Parameters<typeof icon>[0] }) => <span className="so-i" dangerouslySetInnerHTML={{ __html: icon(n) }} />;
const TONES = ["blue", "green", "violet", "coral", "cyan", "gold"];
const toneOf = (name: string) => TONES[([...name].reduce((n, c) => (Math.imul(n, 33) ^ c.charCodeAt(0)) >>> 0, 5381) >>> 4) % TONES.length];
const initials = (name: string) => name.trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
const dayOf = (at: string) => localIso(new Date(at));
const dayName = (day: string) => { const t = localIso(); return day === t ? T("Today") : day === addDays(t, -1) ? T("Yesterday") : new Date(`${day}T12:00:00`).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" }); };
const clock = (at: string) => new Date(at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
const HELD = "ssc.social.held"; // somebody who held a message once knows how it works

/** What was there last time, so the page isn't empty while the newest is fetched. The newest first, like the database gives it. */
let kept: { id: string; posts: Post[]; end: boolean } | null = null;
/** The newest already in hand before the page is opened (only the list, no picture or video), so it slides in with what is in it. */
export async function warmSocials(id: string, boss = false): Promise<void> {
  warmBackdrop(boss);
  const had = kept?.id === id ? kept : null, got = await loadFeed().catch(() => null);
  if (!got || (kept?.id === id && kept !== had)) return; // the page was opened meanwhile and knows better
  const all = mergeFeed(had?.posts ?? [], got);
  kept = { id, posts: all, end: all.length > got.length ? had!.end : got.length < PAGE };
}
const SLIDE = 450; // as long as the page slides in, nothing on it changes (an empty page is filled at once)

/** The page in the athlete app. The coach console has the same chat, with a box to write in (coach/SocialView.tsx). */
export function SocialsPage({ athleteId, onClose, onTrain, onSeen }: { athleteId: string; onClose: () => void; onTrain: () => void; onSeen: () => void }) {
  return (
    <div className="n">
      <div className="n-bar"><div className="n-bar-l"><button className="n-round" aria-label={T("Back to dashboard")} onClick={onClose}><Ic n="back" /></button><h1>{T("Socials")}</h1></div></div>
      <SocialChat id={athleteId} onSeen={onSeen} empty={<><p>{T("Log a set in your training, tap Add a video, and the whole team sees it here.")}</p><button className="n-btn q" onClick={onTrain}>{T("To your training")}</button></>} />
    </div>
  );
}

/**
 * Socials as a chat: the newest at the bottom, your own on the right. Hold a message to answer with an emoji. `boss` = a strength
 * coach, who can take down anything. `posted` goes up when something was sent: then the newest is fetched and shown.
 */
export function SocialChat({ id: athleteId, onSeen, empty, boss = false, posted = 0 }: { id: string; onSeen: () => void; empty: ReactNode; boss?: boolean; posted?: number }) {
  const mine = kept?.id === athleteId ? kept : null;
  const [posts, set] = useState<Post[] | null>(mine?.posts ?? null), [end, setEnd] = useState(mine?.end ?? false), [lost, setLost] = useState(false), [playing, setPlaying] = useState<string | null>(null), [held, setHeld] = useState<{ id: string; y: number } | null>(null), [down, setDown] = useState(false); // down: the finger that held the message is still there
  const [hint, setHint] = useState(() => { try { return !localStorage.getItem(HELD); } catch { return false; } });
  const view = useRef<HTMLDivElement>(null), here = useRef(true), busy = useRef(false), now = useRef(posts), low = useRef(true), tall = useRef(0), added = useRef(false), saw = useRef(false), told = useRef(onSeen), opened = useRef(performance.now());
  told.current = onSeen;
  const put = useCallback((p: Post[], e?: boolean) => { now.current = p; if (here.current) { set(p); if (e != null) setEnd(e); } kept = { id: athleteId, posts: p, end: e ?? kept?.end ?? false }; }, [athleteId]);
  const fresh = useCallback(async () => {
    try { const [got] = await Promise.all([loadFeed(), now.current && new Promise((r) => setTimeout(r, opened.current + SLIDE - performance.now()))]), had = now.current ?? [], all = mergeFeed(had, got); put(all, all.length > got.length ? undefined : got.length < PAGE); saw.current = true; if (here.current) setLost(false); void sawAll().catch(() => {}); told.current(); }
    catch { if (here.current) setLost(true); }
  }, [put]);
  useEffect(() => {
    here.current = true; if (!boss) screenIn(view.current!.parentElement!, true); void fresh(); const late = window.setTimeout(() => void tidy().catch(() => {}), 4000);
    const back = () => { if (!document.hidden) void fresh(); }; // no asking again and again: only on opening and on coming back
    document.addEventListener("visibilitychange", back);
    return () => { here.current = false; clearTimeout(late); document.removeEventListener("visibilitychange", back); if (saw.current) told.current(); };
  }, [fresh, boss]);
  useEffect(() => { if (posted) { low.current = true; void fresh(); } }, [posted, fresh]);

  // Like a chat: it opens at the newest and stays there; older ones come in above without moving what is on the screen.
  useLayoutEffect(() => {
    const v = view.current!;
    if (added.current) v.scrollTop += v.scrollHeight - tall.current; else if (low.current) v.scrollTop = v.scrollHeight;
    added.current = false; tall.current = v.scrollHeight;
  }, [posts, lost]);
  // The box to write in grows, or the keyboard opens: the newest stays in sight.
  useEffect(() => { const v = view.current!, ro = new ResizeObserver(() => { if (low.current) v.scrollTop = v.scrollHeight; }); ro.observe(v); return () => ro.disconnect(); }, []);
  const more = useCallback(async () => {
    const list = now.current;
    if (busy.current || end || !list?.length) return;
    busy.current = true;
    try { const p = await loadFeed(list[list.length - 1].at), have = new Set(now.current!.map((x) => x.id)); if (here.current) { tall.current = view.current!.scrollHeight; added.current = true; } put([...now.current!, ...p.filter((x) => !have.has(x.id))], p.length < PAGE); }
    catch { showToast(T("The rest can't be loaded now. Check your connection.")); }
    busy.current = false;
  }, [end, put]);
  const onScroll = () => { const v = view.current!; low.current = v.scrollHeight - v.scrollTop - v.clientHeight < 120; if (v.scrollTop < 300 && v.scrollHeight > v.clientHeight + 300 && !low.current) void more(); };

  const [photo] = useState(backdrop), [seen, setSeen] = useState(false);
  useEffect(() => () => turnBackdrop(boss), [boss]);

  const turn = useRef(new Map<string, number>());
  const answer = async (p: Post, e: string) => {
    setHeld(null);
    const was = (now.current ?? []).find((x) => x.id === p.id)?.reactions ?? p.reactions, { list, emoji } = withReaction(was, e, T("You")), n = (turn.current.get(p.id) ?? 0) + 1;
    const swap = (r: Post["reactions"]) => put((now.current ?? []).map((x) => (x.id === p.id ? { ...x, reactions: r } : x)));
    turn.current.set(p.id, n); swap(list);
    try { await react(p.id, emoji); } catch { if (turn.current.get(p.id) === n) { swap(was); showToast(T("That didn't get through. Check your connection.")); } }
  };
  const takeDown = async (p: Post) => {
    setHeld(null);
    if (!confirm(p.video ? T("Take this video down? It is gone for everyone and can't be brought back.") : T("Take this message down? It is gone for everyone and can't be brought back."))) return;
    try { await removePost(p); put((now.current ?? []).filter((x) => x.id !== p.id)); showToast(p.video ? T("The video is gone.") : T("The message is gone.")); } catch { showToast(T("It couldn't be taken down. Check your connection and try again.")); }
  };
  const renew = async (p: Post) => { try { const [x] = await sign([p], true); put((now.current ?? []).map((y) => (y.id === p.id ? { ...y, videoUrl: x.videoUrl, posterUrl: x.posterUrl } : y))); } catch { /* stays as it is */ } };
  const hold = (p: Post, row: HTMLElement, finger: boolean) => {
    // The menu comes up under the finger: letting go is not a choice yet.
    if (finger) {
      setDown(true);
      const ups = ["pointerup", "touchend", "touchcancel"], up = () => { ups.forEach((n) => removeEventListener(n, up, true)); clearTimeout(late); setTimeout(() => setDown(false), 80); }, late = window.setTimeout(up, 3000);
      ups.forEach((n) => addEventListener(n, up, true));
    }
    // Above the message, but never above the screen.
    setHeld({ id: p.id, y: Math.max(-60, appRect(view.current!).top - appRect(row).top + 8) });
    try { navigator.vibrate?.(15); localStorage.setItem(HELD, "1"); } catch { /* not there */ }
    setHint(false);
  };

  const line = posts && [...posts].reverse();
  return (
    <div className="so-wall">
      <div className={`so-back${seen ? " in" : ""}`} aria-hidden="true"><picture>{boss && <source media={WIDE} srcSet={photo.wide} />}<img src={photo.src} alt="" draggable={false} style={{ objectPosition: `${photo.x}% 50%` }} onLoad={() => setSeen(true)} /></picture></div>
      <div className="n-view" data-scroll="" ref={view} onScroll={onScroll}>
        <div className={`so-chat${!mine && posts ? " new" : ""}${held ? " held" : ""}${down ? " down" : ""}`}>
          {!posts && !lost && <div className="so-load" role="status" aria-label={T("Loading")}><i /><i /></div>}
          {posts && !posts.length && !lost && <div className="n-empty"><div className="n-round"><Ic n="film" /></div><h2>{T("No videos yet")}</h2>{empty}</div>}
          {!!posts?.length && !end && <button className="n-link so-older" onClick={() => void more()}>{T("Older messages")}</button>}
          {!!posts?.length && end && <p className="n-s so-hint">{T`Messages stay here for ${KEPT_DAYS} days.`}</p>}
          {line?.map((p, i) => <Fragment key={p.id}>
            {(i === 0 || dayOf(line[i - 1].at) !== dayOf(p.at)) && <div className="so-day"><span>{dayName(dayOf(p.at))}</span></div>}
            <Message p={p} playing={playing === p.id} held={held?.id === p.id ? held.y : null} boss={boss} onPlay={() => setPlaying(p.id)} onHold={(row, finger) => hold(p, row, finger)} onAnswer={(e) => void answer(p, e)} onRemove={() => void takeDown(p)} onWho={() => showWho(p, () => void answer(p, p.reactions.find((r) => r.me)!.e))} onLost={() => renew(p)} />
          </Fragment>)}
          {lost && <p className="n-cue" role="status">{posts?.length ? T("No connection: this is what was here last time.") : T("This needs internet. Open it again when you are connected.")}</p>}
          {hint && !lost && !!posts?.length && <p className="n-s so-hint">{T("Hold a message to react.")}</p>}
        </div>
        {held && <div className="so-off" onClick={() => { if (!down) setHeld(null); }} />}
      </div>
    </div>
  );
}

function Message({ p, boss, playing, held, onPlay, onHold, onAnswer, onRemove, onWho, onLost }: { p: Post; boss: boolean; playing: boolean; held: number | null; onPlay: () => void; onHold: (row: HTMLElement, finger: boolean) => void; onAnswer: (e: string) => void; onRemove: () => void; onWho: () => void; onLost: () => Promise<void> }) {
  const row = useRef<HTMLElement>(null), again = useRef(0), press = useRef<{ t: number; x: number; y: number } | null>(null), fired = useRef(false);
  const name = p.mine ? T("You") : p.name || T("Athlete"), pr = prText(p.pr, p.reps), my = p.reactions.find((r) => r.me)?.e, what = p.exercise ? exName(p.exercise) : "", tone = toneOf(p.name), face = p.coach ? staffPhoto({ name: p.name }) : undefined, ratio = Math.min(1.9, Math.max(0.5, (p.w ?? 1) / (p.h ?? 1)));
  const time = <time dateTime={p.at}>{clock(p.at)}</time>;
  const lost = () => { if (again.current < 1) { again.current++; void onLost(); } }; // an address works for a few hours
  const off = () => { if (press.current) { clearTimeout(press.current.t); press.current = null; } };
  const fire = () => { off(); if (fired.current) return; fired.current = true; onHold(row.current!, true); };
  useEffect(() => off, []);
  const kinds = [...new Set(p.reactions.map((r) => r.e))];
  return (
    <article ref={row} className={`so-msg${p.mine ? " me" : ""}${held != null ? " on" : ""}${kinds.length ? " re" : ""}${p.video ? "" : " txt"}`} aria-label={[name, what].filter(Boolean).join(", ")}>
      {!p.mine && <span className={`so-av c-${tone}`} aria-hidden="true">{face ? <img src={face} alt="" /> : initials(p.name)}</span>}
      <div className="so-bub" style={{ "--r": ratio } as React.CSSProperties}
        onPointerDown={(e) => { off(); fired.current = false; if (e.button === 0) press.current = { t: window.setTimeout(fire, 420), x: e.clientX, y: e.clientY }; }}
        onPointerMove={(e) => { if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) off(); }}
        onPointerUp={off} onPointerCancel={off} onContextMenu={(e) => { e.preventDefault(); fire(); }}
        onClickCapture={(e) => { if (fired.current) { fired.current = false; e.preventDefault(); e.stopPropagation(); } }}>
        {!p.mine && <b className={`so-name c-${tone}`}><span>{name}</span>{p.coach && <i>{T("Coach")}</i>}</b>}
        {p.video && <div className="so-vid">
          {playing && p.videoUrl ? <video key={p.videoUrl} src={p.videoUrl} poster={p.posterUrl} playsInline muted autoPlay loop controls controlsList="nodownload noplaybackrate" disablePictureInPicture onError={lost} />
            : <button onClick={onPlay} aria-label={T`Play the video of ${name}`}>{p.posterUrl && <img src={p.posterUrl} alt="" draggable={false} decoding="async" loading="lazy" onLoad={(e) => e.currentTarget.classList.add("in")} ref={(el) => { if (el?.complete && el.naturalWidth) el.classList.add("in"); }} onError={lost} />}<span className="so-play"><Ic n="play" /></span></button>}
        </div>}
        {what && <div className="so-what"><b>{what}</b>{pr && <i className="so-pr"><Ic n="cup" />{pr}</i>}</div>}
        {what && (p.sets || p.reps || p.secs || p.kg || !p.note) && <div className="so-line n-num"><span>{p.coach && !(p.sets || p.reps || p.secs || p.kg) ? "" : `${setText(p)} ${rpeText(p.rpe)}`}</span>{!p.note && time}</div>}
        {p.note ? <p className="so-note">{p.note}{time}</p> : !what && <div className="so-line n-num">{time}</div>}
        {kinds.length > 0 ? <button className={`so-re n-num${my ? " my" : ""}`} onClick={onWho} aria-label={`${T("Reactions")}: ${p.reactions.map((r) => `${r.me ? T("You") : r.name} ${r.e}`).join(", ")}`}>{kinds.slice(0, 4).join("")}{p.reactions.length > 1 && <span>{p.reactions.length}</span>}</button> : null}
        <button className="so-sr" onClick={() => onHold(row.current!, false)}>{T("React")}</button>
      </div>
      {held != null && <div className="so-menu" style={{ top: held }}>
        <div className="so-bar5">{EMOJIS.map((e) => <button key={e} className={my === e ? "on" : ""} aria-pressed={my === e} onClick={() => onAnswer(e)}>{e}</button>)}
          <label><Ic n="plus" /><input type="text" autoComplete="off" autoCorrect="off" aria-label={T("Type an emoji")} placeholder={T("Type an emoji")} onChange={(ev) => { const e = emojiIn(ev.target.value); if (e) onAnswer(e); else if (ev.target.value.length > 12) ev.target.value = ""; }} /></label></div>
        {(p.mine || boss) && <button className="so-down" onClick={onRemove}><Ic n="bin" />{p.video ? T("Take this video down") : T("Take this message down")}</button>}
      </div>}
    </article>
  );
}

/** Who answered with what; your own can be taken back here. */
function showWho(p: Post, onBack: () => void): void {
  const sheet = document.createElement("div"), esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  sheet.className = "n-shade";
  sheet.innerHTML = `<div class="n-sheet" role="dialog" aria-modal="true" aria-label="${T("Reactions")}"><div class="n-head"><h2>${T("Reactions")}</h2><button type="button" data-close class="n-round" aria-label="${T("Close")}">${icon("x")}</button></div>
    ${[...p.reactions].sort((a, b) => +b.me - +a.me).map((r) => `<${r.me ? 'button type="button" data-back' : "div"} class="n-row"><span class="t"><b>${r.me ? T("You") : esc(r.name || T("Athlete"))}</b>${r.me ? `<span class="n-s">${T("Tap to take it back")}</span>` : ""}</span><span style="font-size:24px">${esc(r.e)}</span></${r.me ? "button" : "div"}>`).join("")}</div>`;
  sheet.addEventListener("click", (e) => {
    const at = e.target as HTMLElement;
    if (at.closest("[data-back]")) onBack();
    if (at === sheet || at.closest("[data-back],[data-close]")) closeSheet(sheet, true);
  });
  document.body.appendChild(sheet); openSheet(sheet);
}
