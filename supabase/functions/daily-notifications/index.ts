// Supabase Edge Function: daily-notifications
//
// Runs on a schedule (pg_cron) and sends athletes push notifications:
//   morning           weekly check-in reminder (last day of their training week) + meet countdowns
//   evening           a training day with nothing logged yet
//   streak            the last evening a forgotten session can still be logged for the streak
//   session-reminder  every 15 minutes: a session that was started an hour ago and isn't complete
// The texts and the rules are in pushes.ts (tested with the app). It only reads, never writes.
//
// Protected by a shared CRON_SECRET header (no user auth: it's a system call).
// Times are evaluated in Europe/Brussels. See README.md for setup.

import webpush from "npm:web-push@3.6.7";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type AState, morningPushes, type Push, sessionPush, streakPush, unfinishedPush } from "./pushes.ts";

const VAPID_PUBLIC = "BCCh2N1DPGs3l19tgml7PFSRFL4xocaJwRBPYgNuY__ShSs5Ov4O2U8nw-Q6ha9Irzt9QR8oiNykc5mCX7XyC9c";
const TZ = "Europe/Brussels";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-cron-secret" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

/** Today in Brussels, as YYYY-MM-DD. */
const brusselsToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ ok: false, error: "bad secret" }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!vapidPrivate) return json({ ok: false, error: "VAPID_PRIVATE_KEY not set" }, 500);
  webpush.setVapidDetails("mailto:coach@ssc.app", VAPID_PUBLIC, vapidPrivate);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const slot = new URL(req.url).searchParams.get("slot") ?? "morning", today = brusselsToday();

  // Only athletes with notifications on: the others' data stays in the database.
  // The reminder runs 96 times a day, so it reads nothing but the logs.
  const what = slot === "session-reminder" ? "user_id, pushSub:data->pushSub, programLogs:data->programLogs" : "user_id, data";
  const { data: rows, error } = await admin.from("app_state").select(what).not("data->>pushSub", "is", null);
  if (error) return json({ ok: false, error: error.message }, 500);

  let sent = 0;
  for (const row of (rows ?? []) as unknown as ({ user_id: string; data?: AState } & AState)[]) {
    const s = row.data ?? row, who = row.user_id;
    let pushes: (Push | null)[] = [];
    try {
      if (slot === "morning") pushes = morningPushes(s, today, who);
      else if (slot === "evening") pushes = [sessionPush(s, today, who)];
      else if (slot === "streak") pushes = [streakPush(s, today, who)];
      else if (slot === "session-reminder") {
        // The app stamps `remindAt` and clears it when the session is complete. The window is one
        // cron interval, so each reminder goes out once without keeping track of anything.
        const due = Object.values(s.programLogs ?? {}).some((l) => typeof l?.remindAt === "number" && l.remindAt <= Date.now() && Date.now() - l.remindAt < 15 * 60 * 1000);
        if (due) pushes = [unfinishedPush(today, who)];
      }
    } catch { continue; } // one odd row never stops the others
    for (const p of pushes) {
      if (!p) continue;
      try { await webpush.sendNotification(s.pushSub as webpush.PushSubscription, JSON.stringify({ ...p, url: "/", tag: `ssc-${slot}` })); sent++; }
      catch { /* dead subscription or a hiccup: ignore */ }
    }
  }
  return json({ ok: true, slot, sent });
});
