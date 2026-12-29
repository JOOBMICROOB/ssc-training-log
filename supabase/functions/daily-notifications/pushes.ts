// What the daily notifications say, and when. No imports and no sending: `index.ts` sends, the
// app's tests check this file (src/lib/push/pushes.test.ts), also that the streak here is the
// same one as in the app (src/lib/calc/streak.ts).
//
// The tone: playful, never guilt. A reminder never pushes someone to train through pain, and
// whoever stops logging gets left alone after three.

type SetLog = { weightKg?: number | null; prefill?: boolean; failed?: boolean; done?: boolean; repsDone?: number | null };
type Exercise = { name: string; sets?: unknown[] };
type Day = { rest: boolean; exercises: Exercise[]; alt?: Exercise[]; pain?: Exercise[] };
type DayLog = { sets?: Record<string, SetLog>; skipped?: Record<string, { off?: boolean }>; finished?: boolean; remindAt?: number };
export type AState = {
  athlete?: { firstName?: string };
  weekStartsOn?: number;
  checkin?: { submitted?: boolean; weekStart?: string | null };
  pushSub?: unknown;
  publishedWeeks?: Record<string, { week: Day[]; pain?: { exercises?: Exercise[] } }>;
  programWeek?: Day[];
  programLogs?: Record<string, DayLog>;
  loggedDays?: Record<string, Day>;
  sessionChoice?: Record<string, "A" | "B" | "P">;
  streakStart?: string;
  streakFreezes?: Record<string, { on: boolean }>;
  optedInComps?: string[];
  competitions?: { id: string; name: string; date: string }[];
};
export type Push = { title: string; body: string };

export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const nameOf = (iso: string) => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][weekdayOf(iso)];
/** A set marked "not done" (0 reps, no load): settled, but never logged. As setNotDone in src/lib/program/program.ts. */
const notDone = (x: SetLog) => x.repsDone === 0 && x.weightKg == null && !x.failed && !x.done;
const isLogged = (x: SetLog) => (x.weightKg != null && !x.prefill) || x.failed === true || x.done === true || (x.repsDone != null && !notDone(x));

/** A different text every day, the same one when the job runs twice. */
function pick(options: Push[], date: string, who: string): Push {
  let h = 0;
  for (const c of who) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return options[(h + Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000)) % options.length];
}

// --- the streak, as in src/lib/calc/streak.ts ---------------------------------------------

type Kind = "done" | "started" | "rest" | "missed";
function kindOf(s: AState, d: string, today: string): Kind {
  if (s.streakFreezes?.[d]?.on) return "rest";
  const weeks = s.publishedWeeks ?? {}, starts = Object.keys(weeks).sort();
  const start = starts.filter((k) => k <= d && d <= addDays(k, 6)).at(-1); // a week is 7 days, after it there is no program
  const day = (d < today ? s.loggedDays?.[d] : undefined) ?? (start ? weeks[start].week : starts.length ? undefined : s.programWeek)?.[weekdayOf(d)];
  if (!day || day.rest) return "rest";
  const choice = s.sessionChoice?.[d] ?? "A", pain = day.pain ?? (start ? weeks[start].pain?.exercises : undefined);
  const [exercises, prefix] = choice === "P" && pain?.length ? [pain, "P"] : choice === "B" && day.alt?.length ? [day.alt, "B"] : [day.exercises, ""];
  if (!exercises?.length) return "rest";
  const log = s.programLogs?.[d] ?? {};
  let all = 0, allLogged = 0, todo = 0, logged = 0;
  exercises.forEach((ex, ei) => {
    const n = ex.sets?.length ?? 0, sk = log.skipped?.[`${prefix}${ei}`];
    let done = 0, not = 0;
    for (let i = 0; i < n; i++) { const x = log.sets?.[`${prefix}${ei}_${i}`] ?? {}; if (isLogged(x)) done++; else if (notDone(x)) not++; }
    all += n; allLogged += done;
    if (!sk || sk.off) { todo += n - not; logged += done; }
  });
  if (log.finished ?? (all > 0 && allLogged >= Math.ceil(all * 0.7))) return "done";
  if (todo > 0 && logged / todo >= 0.5) return "done";
  if (todo === 0 || Object.values(log.sets ?? {}).some((x) => isLogged(x) || notDone(x))) return "started";
  const last = starts.at(-1);
  return last && d > addDays(last, 6) ? "rest" : "missed"; // past the written program: nothing was missed
}

export function streakOf(s: AState, today: string): { streak: number; open: string[] } {
  let streak = 0, lastMiss: string | null = null;
  const open: string[] = [];
  for (let i = 0, d = today; i < 400 && d >= (s.streakStart ?? ""); i++, d = addDays(d, -1)) {
    const kind = kindOf(s, d, today);
    if (kind === "done") streak++;
    if (kind !== "missed" || d === today) continue;
    if (i <= 2) { open.push(d); continue; }
    if (lastMiss && addDays(d, 14) > lastMiss) break;
    lastMiss = d;
  }
  return { streak, open };
}

// --- the texts -----------------------------------------------------------------------------

/** In the evening, on the last day a forgotten session can still be logged. */
export function streakPush(s: AState, today: string, who = ""): Push | null {
  const { streak, open } = streakOf(s, today), day = addDays(today, -2);
  if (streak < 3 || !open.includes(day)) return null;
  const on = nameOf(day), left = streakOf(s, addDays(today, 1)).streak; // what is left of it when that day stays empty
  const falls = left ? `drops to ${left}` : "is gone";
  return pick(left < streak ? [
    { title: `Your ${streak}-day streak is holding its breath 🫣`, body: `${on} is still empty. Log it before midnight, or it ${falls}.` },
    { title: `${streak} days. One empty session.`, body: `Log ${on} before midnight, or your streak ${falls}. You know what to do.` },
    { title: "Your streak would like a word 🔥", body: `It says ${on} isn't logged, and that at midnight it ${falls}. It sounds nervous.` },
  ] : [
    { title: `${on} is still blank 👀`, body: `Trained but forgot to log? You have until midnight. If you missed it, your ${streak}-day streak forgives you. Once.` },
    { title: "Your streak is being very patient", body: `Log ${on} before midnight and you keep your one free miss for a rainy day.` },
  ], today, who);
}

/** On a training day with nothing logged yet. The third in a row says goodbye, after that it is quiet. */
export function sessionPush(s: AState, today: string, who = ""): Push | null {
  if (kindOf(s, today, today) !== "missed" || streakPush(s, today, who)) return null; // one push an evening
  let missed = 0;
  for (let i = 1, d = addDays(today, -1); i < 60 && missed < 3; i++, d = addDays(d, -1)) {
    const kind = kindOf(s, d, today);
    if (kind === "missed") missed++;
    else if (kind !== "rest") break;
  }
  if (missed >= 3) return null;
  if (missed === 2) return { title: "We'll stop bugging you 🤐", body: "Sick, hurt or just busy? Tell your coach. These reminders take a break until you log again." };
  if (missed === 1) return { title: "Round two?", body: "The last session slipped by. It happens. Today's is ready when you are." };
  const { streak } = streakOf(s, today);
  return pick([
    { title: "The bar is asking about you", body: "You've got a session today. Go say hi, and log it." },
    { title: "Already trained? Prove it 😏", body: "Today's session is still blank. Your coach loves numbers." },
    streak >= 3 ? { title: `Day ${streak + 1} is up for grabs 🔥`, body: "Log today's session and your streak grows." }
      : { title: "Today's session feels a bit ignored", body: "Give it some attention, and don't forget to log it." },
  ], today, who);
}

/** An hour after the second set, when the session isn't complete. */
export const unfinishedPush = (today: string, who = "") => pick([
  { title: "So close", body: "You started strong, but a few sets are still blank. Fill them in while you remember." },
  { title: "Your last sets feel left out 🥲", body: "They were heavy too. Finish logging and your coach sees the full picture." },
  { title: "Did the gym close early?", body: "Your session is only half logged. Finish it, it takes a minute." },
], today, who);

/** In the morning: the check-in on the last day of the training week, and the meets. */
export function morningPushes(s: AState, today: string, who = ""): Push[] {
  const out: Push[] = [], startsOn = s.weekStartsOn ?? 1;
  if (weekdayOf(today) === (startsOn + 6) % 7 && !(s.checkin?.submitted && s.checkin.weekStart === addDays(today, -6))) {
    out.push(pick([
      { title: "Your coach is curious 👀", body: "How was your week? Last day to check in, and it only takes a minute." },
      { title: "Week done. How did it go?", body: "The good, the bad and the heavy: tell your coach in today's check-in." },
    ], today, who));
  }
  for (const id of s.optedInComps ?? []) {
    const c = (s.competitions ?? []).find((x) => x.id === id);
    const text = c && {
      21: { title: "3 weeks out", body: `${c.name} is getting real. Trust the plan.` },
      14: { title: "2 weeks out", body: `${c.name}. The hard work is almost in the bank.` },
      7: { title: "1 week out 👀", body: `${c.name} is next week. Sleep well and stay calm.` },
      1: { title: "Tomorrow is yours 💪", body: `${c.name}. Pack your singlet and set two alarms.` },
    }[dayDiff(today, c.date)];
    if (text) out.push(text);
  }
  return out;
}
