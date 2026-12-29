-- 0027_recovery_summary.sql
-- ---------------------------------------------------------------------------
-- A strength coach without Nutrition rights may know how their own athlete sleeps and recovers.
-- This gives the AVERAGE of sleep, stress and recovery over seven days from the daily
-- check-in, for an athlete the coach owns or shares, and nothing else: no food, no weight,
-- no notes, no separate days. The table itself stays closed (RLS of 0021 is untouched).
--
-- SAFE + ADDITIVE: one new read-only function. Safe to run twice.
-- Without it the console works as before, this one line is simply not shown.
-- ---------------------------------------------------------------------------

begin;

create or replace function nutri_recovery(p_user uuid, p_from date)
returns table (days integer, sleep_hours numeric, sleep numeric, stress numeric, recovery numeric)
language sql stable security definer set search_path = public as $$
  with d as (
    select case when jsonb_typeof(checkin -> 'sleep_hours') = 'number' then (checkin ->> 'sleep_hours')::numeric end as h,
           case when jsonb_typeof(checkin -> 'sleep')       = 'number' then (checkin ->> 'sleep')::numeric end       as s,
           case when jsonb_typeof(checkin -> 'stress')      = 'number' then (checkin ->> 'stress')::numeric end      as t,
           case when jsonb_typeof(checkin -> 'recovery')    = 'number' then (checkin ->> 'recovery')::numeric end    as r
      from nutri_days
     where user_id = p_user and date between p_from and p_from + 6
       and app_can_edit(p_user)
       and exists (select 1 from app_profiles a where a.user_id = p_user and a.role = 'athlete' and a.tracking)
  )
  select (count(*) filter (where coalesce(h, s, t, r) is not null))::integer,
         round(avg(h), 1), round(avg(s), 1), round(avg(t), 1), round(avg(r), 1)
    from d;
$$;

revoke all on function nutri_recovery(uuid, date) from public, anon;
grant execute on function nutri_recovery(uuid, date) to authenticated;

commit;
