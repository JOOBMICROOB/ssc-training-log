/** Socials (0036): who sees it, who shares, one answer per person, and nobody reaches a video from outside. */
import { asUser, openDb } from "./backend.mjs";
import { seed } from "./seed.mjs";

let db, id;
// The clock of this small database counts in milliseconds: two things never at the same moment.
const as = async (who, sql, args = []) => { await new Promise((r) => setTimeout(r, 3)); return asUser(db, who ? id.get(who) : null, (tx) => tx.query(sql, args)); };
const refused = (p) => expect(p).rejects.toThrow();
const feed = async (who, before = null, n = 10) => (await as(who, "select social_feed($1, $2) as r", [before, n])).rows[0].r;
const file = (who, name) => as(who, "insert into storage.objects (bucket_id, name, owner) values ('socials', $1, $2)", [name, id.get(who)]);
const files = async (who) => (await as(who, "select name from storage.objects where bucket_id = 'socials'")).rows.length;
const post = (who, o = {}) => as(who, "select social_share($1::text::jsonb) as r", [JSON.stringify({ day: "2027-01-02", exercise: "SQUAT", kg: 140, reps: 5, rpe: 8, pr: "top", w: 720, h: 1280, video: `${id.get(who)}/a.mp4`, poster: `${id.get(who)}/a.jpg`, ...o })]).then((r) => r.rows[0].r);
beforeAll(async () => { db = await openDb(); id = await seed(db); }, 60000);
afterAll(() => db.close());

it("is for athletes of a strength coach; strength coaches may look, nobody else", async () => {
  const athletes = (await db.query("select a.code, c.code as coach, a.training, c.training as strength, c.role from app_profiles a left join app_profiles c on c.user_id = a.coach_user_id where a.role = 'athlete'")).rows;
  for (const a of athletes) expect((await as(a.code, "select social_on() as r")).rows[0].r, a.code).toBe(a.training && a.strength && a.role === "coach");
  for (const c of ["HEAD", "TRAIN"]) expect(await feed(c)).toEqual([]);
  for (const c of ["NUTRI", "FOOD", null]) await refused(feed(c));
  await db.query("update app_profiles set training = false where code = 'OSCAR'"); await refused(feed("OSCAR")); await db.query("update app_profiles set training = true where code = 'OSCAR'");
});
let made;
it("shares only with files of their own that are there", async () => {
  await refused(post("LENA"));
  await file("LENA", `${id.get("LENA")}/a.mp4`); await refused(post("LENA")); await file("LENA", `${id.get("LENA")}/a.jpg`);
  await refused(file("LENA", `${id.get("TESS")}/b.mp4`)); await refused(file("NUTRI", `${id.get("NUTRI")}/b.mp4`)); await refused(file("HEAD", `${id.get("LENA")}/b.mp4`)); await refused(file("FOOD", `${id.get("FOOD")}/b.mp4`));
  await refused(post("TESS", { video: `${id.get("LENA")}/a.mp4`, poster: `${id.get("LENA")}/a.jpg` })); await refused(post("LENA", { exercise: "" })); await refused(post("LENA", { kg: 5000 })); await refused(post("LENA", { pr: "best" }));
  await refused(post("LENA", { video: null, poster: null, w: null, h: null, note: "Hi" })); await refused(post("LENA", { exercise: null, note: "Hi" })); await refused(post("LENA", { sets: 3 })); await refused(post("LENA", { note: "a".repeat(501) })); // only a set with a video
  made = await post("LENA"); await refused(post("LENA")); // the same video twice
});
it("athletes of every strength coach see it, with name and record", async () => {
  const [p] = await feed("TESS"); expect(p).toMatchObject({ id: made, name: "Lena Prep", mine: false, exercise: "SQUAT", kg: 140, reps: 5, pr: "top", reactions: [] }); expect("user_id" in p).toBe(false);
  expect((await feed("LENA"))[0].mine).toBe(true); expect(await files("TESS")).toBe(2); expect(await files("HEAD")).toBe(2); expect(await files("NUTRI")).toBe(0); expect(await files(null)).toBe(0);
});
it("one answer per person, any emoji but no words, and it can be taken back", async () => {
  const react = (who, e) => as(who, "select social_react($1, $2)", [made, e]);
  await react("TESS", "🔥"); await react("TESS", "💪"); await react("LENA", "❤️");
  expect((await feed("TESS"))[0].reactions).toEqual([{ e: "💪", me: true, name: "Tess" }, { e: "❤️", me: false, name: "Lena" }]);
  await react("LENA", null); expect((await feed("LENA"))[0].reactions).toHaveLength(1);
  for (const e of ["👏🏽", "🏋️‍♀️", "🇧🇪", "⭐", "💪"]) await react("TESS", e); for (const t of ["nice", "10", "", "<b>", "🔥 ja", "🔥".repeat(15)]) await refused(react("TESS", t)); await refused(react("NUTRI", "🔥")); await refused(react("FOOD", "🔥")); await react("HEAD", "🔥"); await react("HEAD", null); await refused(react(null, "🔥"));
});
it("nobody reads or writes the tables themselves", async () => {
  for (const who of ["LENA", "HEAD", null]) for (const t of ["social_posts", "social_reactions", "social_seen"]) { await refused(as(who, `select * from ${t}`)); await refused(as(who, `delete from ${t}`)); }
});
it("a page at a time", async () => {
  for (let k = 0; k < 3; k++) { const n = `${id.get("TESS")}/${k}`; await file("TESS", `${n}.mp4`); await file("TESS", `${n}.jpg`); await post("TESS", { video: `${n}.mp4`, poster: `${n}.jpg`, kg: 100 + k }); }
  const a = await feed("LENA", null, 2), b = await feed("LENA", a[1].at, 2); expect([...a, ...b].map((p) => p.kg)).toEqual([102, 101, 100, 140]); expect(await feed("LENA", b[1].at, 2)).toEqual([]);
});
it("taken down by who shared it or by a strength coach, with its files and answers", async () => {
  const gone = (who, p) => as(who, "delete from storage.objects where bucket_id = 'socials' and name like $1 returning name", [`${id.get(p)}/%`]).then((r) => r.rows.length);
  const down = (who, p) => as(who, "select social_remove($1)", [p]);
  await refused(down("TESS", made)); await refused(down("NUTRI", made)); expect(await gone("TESS", "LENA")).toBe(0); expect(await gone("LENA", "LENA")).toBe(2);
  await down("LENA", made); expect((await db.query("select count(*)::int as n from social_reactions where post_id = $1", [made])).rows[0].n).toBe(0);
  expect(await gone("HEAD", "TESS")).toBe(6); await down("HEAD", (await feed("HEAD"))[0].id); expect(await feed("LENA")).toHaveLength(2);
});
it("can run a second time", async () => {
  const { readFileSync } = await import("node:fs"); await db.exec(readFileSync(new URL("../supabase/migrations/0036_socials.sql", import.meta.url), "utf8")); expect(await feed("LENA")).toHaveLength(2);
});
it("a coach posts a message, a set or a video, and everyone sees that it is a coach", async () => {
  const none = { exercise: null, kg: null, reps: null, rpe: null, pr: null, video: null, poster: null, w: null, h: null };
  await refused(post("HEAD", none)); await refused(post("HEAD", { ...none, note: "  " })); await refused(post("HEAD", { ...none, note: "x", reps: 5 })); await refused(post("HEAD", { ...none, note: "x", video: `${id.get("LENA")}/a.mp4` }));
  for (const c of ["NUTRI", "FOOD", null]) await refused(post(c, { ...none, note: "Hi" }));
  await post("HEAD", { ...none, note: "Great week everyone" }); await post("TRAIN", { ...none, exercise: "SQUAT", sets: 4, reps: 5, kg: 140, pr: "top" });
  const [set, said] = await feed("LENA"); expect(said).toMatchObject({ coach: true, name: "Robin Head", note: "Great week everyone", exercise: null, video: null }); expect(set).toMatchObject({ coach: true, sets: 4, reps: 5, kg: 140, pr: null, note: null });
  expect((await feed("LENA")).filter((p) => !p.coach)).toHaveLength(2); expect((await feed("HEAD"))[1].mine).toBe(true);
});
it("counts what is new for each person, until the page was open", async () => {
  const news = async (who) => (await as(who, "select social_news() as r")).rows[0].r, saw = (who) => as(who, "select social_saw()");
  expect(await news("YUNA")).toEqual({ posts: 4, answers: 0 }); await saw("YUNA"); expect(await news("YUNA")).toEqual({ posts: 0, answers: 0 }); expect((await news("LENA")).posts).toBe(4);
  await saw("HEAD"); const said = (await feed("LENA"))[1]; await as("LENA", "select social_react($1, $2)", [said.id, "🔥"]); await as("HEAD", "select social_react($1, $2)", [said.id, "💪"]);
  expect(await news("HEAD")).toEqual({ posts: 0, answers: 1 }); for (const c of ["NUTRI", "FOOD"]) expect(await news(c)).toBe(null); await refused(news(null)); await refused(saw(null));
});
it("after 20 days a post is gone for everyone, its files first, and only what is old", async () => {
  const old = async (who) => (await as(who, "select social_old() as r")).rows[0].r, left = async () => (await db.query("select count(*)::int as n from social_posts")).rows[0].n;
  const n0 = await left(), mine = (await feed("TESS")).find((p) => p.mine); await file("TESS", mine.video); await file("TESS", mine.poster); await db.query("update social_posts set at = now() - interval '21 days' where id = $1 or note = 'Great week everyone'", [mine.id]);
  await db.query("update storage.objects set created_at = now() - interval '21 days' where name in ($1, $2)", [mine.video, mine.poster]);
  for (const who of ["TESS", "LENA", "HEAD"]) expect((await feed(who)).map((p) => p.id)).not.toContain(mine.id);
  expect(await old("LENA")).toEqual([]); expect(await old("NUTRI")).toEqual([]); expect((await old("TESS")).sort()).toEqual([mine.poster, mine.video].sort()); expect(await old("TRAIN")).toEqual(await old("TESS"));
  expect((await as("LENA", "select social_tidy() as r")).rows[0].r).toBe(0);
  expect((await as("TRAIN", "select social_tidy() as r")).rows[0].r).toBe(1); // the message; the video is still there, so its post waits
  await as("TESS", "delete from storage.objects where name = any($1)", [[mine.video, mine.poster]]); expect((await as("TESS", "select social_tidy() as r")).rows[0].r).toBe(1); expect(await left()).toBe(n0 - 2); expect(await old("HEAD")).toEqual([]);
  // sent, but never shared: after a day it can go, not before
  await file("LENA", `${id.get("LENA")}/lost.mp4`); expect(await old("LENA")).toEqual([]); await db.query("update storage.objects set created_at = now() - interval '2 days' where name like '%lost.mp4'"); expect(await old("LENA")).toEqual([`${id.get("LENA")}/lost.mp4`]);
  await refused(old(null));
});
