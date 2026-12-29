#!/bin/bash
# Makes a new CRON_SECRET, deploys the function and puts the SQL for the schedule on the
# clipboard, to paste in the Supabase SQL Editor. The secret is never shown or stored here.
set -euo pipefail
cd "$(dirname "$0")/../../.."
ref=skdjpydjkqjqwrdgqpco
key=$(openssl rand -hex 24)

# Deploy first: if that fails, nothing has changed yet.
npx supabase functions deploy daily-notifications --no-verify-jwt --project-ref "$ref"
npx supabase secrets set CRON_SECRET="$key" --project-ref "$ref"

pbcopy <<SQL
create extension if not exists pg_cron;
create extension if not exists pg_net;
do \$do\$
declare j record;
begin
  for j in select * from (values
    ('ssc-morning', '0 7 * * *', 'morning'),
    ('ssc-evening', '0 16 * * *', 'evening'),
    ('ssc-streak', '0 19 * * *', 'streak'),
    ('ssc-session-reminder', '*/15 * * * *', 'session-reminder')
  ) as t(name, moment, slot) loop
    perform cron.schedule(j.name, j.moment, format(
      \$c\$select net.http_post(url := %L, headers := jsonb_build_object('x-cron-secret', %L, 'Content-Type', 'application/json'), body := '{}'::jsonb)\$c\$,
      'https://$ref.supabase.co/functions/v1/daily-notifications?slot=' || j.slot, '$key'));
  end loop;
end \$do\$;
select jobname, schedule, active from cron.job order by jobname;
SQL
echo
echo "Klaar. Plak nu in de Supabase SQL Editor (cmd+V) en klik op Run. Je ziet dan vier ssc-regels."
