import { coachSupabase, supabase } from "../supabase";
import type { Pr } from "./shared";

/**
 * Socials (0036): sets with a video, shared with everyone who trains with a strength coach. All of it goes through functions of the
 * database; the videos are in a closed bucket and are only reached with an address that works for a few hours.
 */
export const EMOJIS = ["🔥", "💪", "👏", "🚀", "❤️"] as const; // within reach when a message is held; any other one can be typed
const EMOJI = /^[\u200D\u203C-\u2BFF\u3030\u303D\u3297\u3299\uFE0F\u{1F000}-\u{1FBFF}\u{E0020}-\u{E007F}]{1,14}$/u; // the same as in 0036
/** The last emoji in what was typed, or null: words and numbers are no answer. */
export function emojiIn(typed: string): string | null {
  const Cut = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  const parts = Cut ? [...new Cut(undefined, { granularity: "grapheme" }).segment(typed)].map((x) => x.segment) : [typed.trim()];
  return parts.reverse().find((x) => EMOJI.test(x) && /[^\u200D\uFE0F]/u.test(x)) ?? null;
}
/** What was here and the newest page together (both the newest first). Without an overlap there may be a gap between them: then only the newest. */
export function mergeFeed(had: Post[], got: Post[]): Post[] {
  const last = got[got.length - 1];
  return last && had.some((p) => p.id === last.id) ? [...got, ...had.slice(had.findIndex((p) => p.id === last.id) + 1)] : got;
}
export type Reaction = { e: string; name: string; me: boolean };
export type Post = {
  id: string; at: string; day: string; name: string; mine: boolean;
  /** from a coach: can be only a message, or a set without a video */ coach: boolean; note: string | null; sets: number | null;
  exercise: string | null; kg: number | null; reps: number | null; secs: number | null; rpe: number | null; pr: Pr;
  video: string | null; poster: string | null; w: number | null; h: number | null; reactions: Reaction[];
  /** addresses that work for a few hours */ videoUrl?: string; posterUrl?: string;
};
export type NewPost = Pick<Post, "day" | "exercise" | "kg" | "reps" | "secs" | "rpe" | "pr" | "sets" | "note">;
export type Film = { video: Blob; poster: Blob; w: number; h: number };
type Failed = { code?: string; message?: string } | null;
// The console has a login of its own, also in the same browser.
const db = typeof location !== "undefined" && location.pathname.startsWith("/coach") ? coachSupabase : supabase;
const call = db as unknown as { rpc: <R>(f: string, a?: Record<string, unknown>) => Promise<{ data: R | null; error: Failed }> };
const BUCKET = "socials", HOURS = 24;
export const KEPT_DAYS = 20; // the same as social_kept in 0036

/* --- does this athlete have Socials: what the phone knew last time, so the menu is right at once --- */
const KEY = (id: string) => `ssc.social.${id}`;
export function socialKnown(athleteId: string): boolean { try { return localStorage.getItem(KEY(athleteId)) === "1"; } catch { return false; } }
export async function loadSocial(athleteId: string): Promise<boolean> {
  const { data, error } = await call.rpc<boolean>("social_on");
  // A database without Socials (PGRST202): not there. Offline: what we knew.
  if (error && error.code !== "PGRST202") return socialKnown(athleteId);
  const on = !error && data === true;
  try { localStorage.setItem(KEY(athleteId), on ? "1" : "0"); } catch { /* asked again next time */ }
  return on;
}

/** Is this a strength coach, in a database with Socials? null = can't be asked now. */
export async function coachHasSocial(): Promise<boolean | null> {
  const { data, error } = await call.rpc<boolean>("social_coach");
  return error ? (error.code === "PGRST202" ? false : null) : data === true;
}
/** What waits on the page, for the number in the menu: new posts, and answers on your own. null = can't be asked now. */
export type News = { posts: number; answers: number };
export async function loadNews(): Promise<News | null> { const { data, error } = await call.rpc<News>("social_news"); return error ? null : data; }
export const sawAll = async (): Promise<void> => { await call.rpc("social_saw"); };
/** In the menu: how many posts are new, or only a dot when somebody answered on yours. */
export const newsMark = (n: News | null): number | "dot" | undefined => (n?.posts ? n.posts : n?.answers ? "dot" : undefined);
/** Asks on opening and on coming back, at most once a minute; never again and again. */
export function keepNews(on: (n: News) => void): () => void {
  let last = 0, gone = false;
  const ask = () => { if (document.hidden || Date.now() - last < 60_000) return; last = Date.now(); void loadNews().then((n) => { if (n && !gone) on(n); }).catch(() => {}); };
  ask(); document.addEventListener("visibilitychange", ask);
  return () => { gone = true; document.removeEventListener("visibilitychange", ask); };
}

/** One page of the feed, the newest first. */
export const PAGE = 10;
export async function loadFeed(before?: string): Promise<Post[]> {
  const { data, error } = await call.rpc<Post[]>("social_feed", { before: before ?? null, n: PAGE });
  if (error) throw new Error(error.message);
  const posts = data ?? [];
  return sign(posts);
}
/**
 * Addresses for the files of these posts. The same one as long as it works, also after the app was closed: a phone keeps a picture or a
 * video by its address, so nothing is fetched twice. `anew` = the one we had doesn't work any more.
 */
const ADDRESSES = "ssc.social.urls";
type Address = { u: string; until: number };
let known: Record<string, Address> | null = null;
export const stillGood = (m: Record<string, Address>, now: number): Record<string, Address> => Object.fromEntries(Object.entries(m).filter(([, a]) => a?.u && a.until > now));
export async function sign(posts: Post[], anew = false): Promise<Post[]> {
  const files = posts.flatMap((p) => (p.video && p.poster ? [p.video, p.poster] : []));
  if (!known) { try { known = JSON.parse(localStorage.getItem(ADDRESSES) ?? "{}") as Record<string, Address>; } catch { known = {}; } }
  known = stillGood(known, Date.now());
  const ask = anew ? files : files.filter((f) => !known![f]);
  if (ask.length) {
    const { data, error } = await db.storage.from(BUCKET).createSignedUrls(ask, HOURS * 3600);
    if (error) throw new Error(error.message);
    const until = Date.now() + (HOURS - 4) * 3600_000;
    for (const x of data ?? []) if (x.path && x.signedUrl) known[x.path] = { u: x.signedUrl, until };
    try { localStorage.setItem(ADDRESSES, JSON.stringify(known)); } catch { /* asked again next time */ }
  }
  return posts.map((p) => ({ ...p, videoUrl: known![p.video ?? ""]?.u, posterUrl: known![p.poster ?? ""]?.u }));
}

/** Takes away what is older than 20 days: the files first, then the posts. At most once a day on this device; a coach does it for everyone. */
export async function tidy(): Promise<void> {
  const KEY = "ssc.social.tidy", day = new Date().toDateString();
  try { if (localStorage.getItem(KEY) === day) return; } catch { return; }
  for (let k = 0; k < 10; k++) {
    const { data, error } = await call.rpc<string[]>("social_old");
    if (error) return;
    if (!data?.length) break;
    const gone = await db.storage.from(BUCKET).remove(data);
    if (gone.error || !gone.data?.length) return;
  }
  const { error } = await call.rpc("social_tidy");
  if (!error) try { localStorage.setItem(KEY, day); } catch { /* again next time */ }
}

export async function react(post: string, emoji: string | null): Promise<void> {
  const { error } = await call.rpc("social_react", { post, emoji });
  if (error) throw new Error(error.message);
}
/** My answer on a post: the same emoji again takes it back, another one replaces it. Returns the new list and what the database must know. */
export function withReaction(list: Reaction[], e: string, name: string): { list: Reaction[]; emoji: string | null } {
  const had = list.find((r) => r.me), rest = list.filter((r) => !r.me);
  return had?.e === e ? { list: rest, emoji: null } : { list: [...rest, { e, name, me: true }], emoji: e };
}

/** The files first: who takes a video away must be sure that it is gone. */
export async function removePost(p: Post): Promise<void> {
  if (p.video && p.poster) { const gone = await db.storage.from(BUCKET).remove([p.video, p.poster]); if (gone.error) throw new Error(gone.error.message); }
  const { error } = await call.rpc("social_remove", { post: p.id });
  if (error) throw new Error(error.message);
}

/** A file to the bucket, with progress. Not through supabase-js: that stops after a minute, and a video in a gym can take longer. */
function upload(path: string, file: Blob, token: string, on: (part: number) => void, stop: AbortSignal): Promise<void> {
  return new Promise((done, fail) => {
    const x = new XMLHttpRequest(); let quiet = 0;
    const alive = () => { clearTimeout(quiet); quiet = window.setTimeout(() => x.abort(), 45_000); }; // nothing goes through any more
    x.open("POST", `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`);
    x.setRequestHeader("authorization", `Bearer ${token}`);
    x.setRequestHeader("apikey", import.meta.env.VITE_SUPABASE_ANON_KEY);
    x.setRequestHeader("content-type", file.type.split(";")[0]);
    x.setRequestHeader("cache-control", "max-age=31536000");
    x.upload.onprogress = (e) => { alive(); if (e.lengthComputable) on(e.loaded / e.total); };
    x.onloadend = () => { clearTimeout(quiet); stop.removeEventListener("abort", halt); if (x.status >= 200 && x.status < 300) done(); else fail(new Error(`upload ${x.status}`)); };
    const halt = () => x.abort();
    stop.addEventListener("abort", halt); alive();
    x.send(file);
  });
}
/** Share: the picture, the video, and only then the post itself. What fails on the way leaves nothing behind. */
export async function share(post: NewPost, film: Film | null, on: (part: number) => void, stop: AbortSignal): Promise<void> {
  const say = async (more: object) => { const { error } = await call.rpc("social_share", { post: { ...post, ...more } }); if (error) throw new Error(error.message); };
  if (!film) return say({});
  const { data } = await db.auth.getSession(), s = data.session;
  if (!s) throw new Error("no session");
  const name = `${s.user.id}/${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`, v = `${name}.${film.video.type.includes("webm") ? "webm" : "mp4"}`, p = `${name}.jpg`;
  try {
    await upload(p, film.poster, s.access_token, () => {}, stop);
    await upload(v, film.video, s.access_token, on, stop);
    if (stop.aborted) throw new Error("stopped");
    await say({ video: v, poster: p, w: film.w, h: film.h });
  } catch (e) {
    void db.storage.from(BUCKET).remove([v, p]).catch(() => {});
    throw e;
  }
}
