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

Run these from the project folder.

1. Make a new secret, store it in Supabase and copy it to the clipboard:

   ```bash
   K=$(openssl rand -hex 24) && npx supabase secrets set CRON_SECRET=$K --project-ref skdjpydjkqjqwrdgqpco && printf %s "$K" | pbcopy
   ```

2. Deploy the function (the schedule has no login, so without JWT check; the secret protects it):

   ```bash
   npx supabase functions deploy daily-notifications --no-verify-jwt --project-ref skdjpydjkqjqwrdgqpco
   ```

3. In the Supabase **SQL Editor**, paste the secret on the first line and run this. A job that
   exists already is replaced. (First time only: enable **pg_cron** and **pg_net** under
   Database → Extensions.)

   ```sql
   do $do$
   declare
     k text := 'PASTE THE SECRET HERE';
     j record;
   begin
     for j in select * from (values
       ('ssc-morning', '0 7 * * *', 'morning'),
       ('ssc-evening', '0 16 * * *', 'evening'),
       ('ssc-streak', '0 19 * * *', 'streak'),
       ('ssc-session-reminder', '*/15 * * * *', 'session-reminder')
     ) as t(name, at, slot) loop
       perform cron.schedule(j.name, j.at, format(
         $c$select net.http_post(url := %L, headers := jsonb_build_object('x-cron-secret', %L, 'Content-Type', 'application/json'), body := '{}'::jsonb)$c$,
         'https://skdjpydjkqjqwrdgqpco.supabase.co/functions/v1/daily-notifications?slot=' || j.slot, k));
     end loop;
   end $do$;
   ```

   The 15 minutes of the session reminder must stay the same as the window in `index.ts`, so each
   reminder goes out once.

## Check

`select jobname, schedule, active from cron.job;` shows the four jobs. The answers of the last runs:
`select created, status_code, content from net._http_response order by created desc limit 10;`
(`{"ok":true,"slot":"…","sent":N}`).

To stop one: `select cron.unschedule('ssc-streak');`
