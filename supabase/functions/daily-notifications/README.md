# daily-notifications

Scheduled push notifications for athletes who turned notifications on. Times are UTC in the
schedule; Brussels is one hour later in winter, two in summer.

| slot | when (UTC) | what |
|---|---|---|
| `morning` | 07:00 | check-in reminder on the last day of the training week, meet countdowns (3 / 2 / 1 weeks, tomorrow) |
| `evening` | 16:00 | a training day with nothing logged yet; the third in a row says goodbye, after that it is quiet |
| `streak` | 19:00 | the last evening a forgotten session can still be logged for the streak (from 3 days on) |
| `session-reminder` | every 15 min | a session that was started an hour ago and isn't complete |

The texts and the rules are in `pushes.ts`, tested by `src/lib/push/pushes.test.ts` (also that the
streak is the same as in the app). The function only reads, it never writes `app_state`.

It is a system call (pg_cron), protected by a shared `CRON_SECRET` header instead of a login.
**Never write that secret in this repository: it is public.**

## Set up, or replace the secret

```bash
bash supabase/functions/daily-notifications/setup.sh
```

It deploys the function (without JWT check: the schedule has no login, the secret protects it), stores
a new secret in Supabase and puts the SQL for the four jobs on the clipboard. Paste that in the
Supabase **SQL Editor** and run it; jobs that exist already are replaced.

The 15 minutes of the session reminder must stay the same as the window in `index.ts`, so each
reminder goes out once.

## Check

`select jobname, schedule, active from cron.job;` shows the four jobs. The answers of the last runs:
`select created, status_code, content from net._http_response order by created desc limit 10;`
(`{"ok":true,"slot":"…","sent":N}`).

To stop one: `select cron.unschedule('ssc-streak');`
