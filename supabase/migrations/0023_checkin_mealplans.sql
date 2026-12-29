-- 0023_checkin_mealplans.sql
-- ---------------------------------------------------------------------------
-- The coach decides who gets the daily check-in; endurance sessions, sweat tests,
-- notes for the coming week, and meal plans in several versions.
--
-- SAFE + ADDITIVE: new columns with a default, two new tables, and newer versions of
-- functions that only the Nutrition module uses. Safe to run twice. Run after 0022.
-- ---------------------------------------------------------------------------

begin;

-- 1) The check-in switch -----------------------------------------------------
-- Off until the coach turns it on. It sits on the athlete's settings row, but only the
-- function below can change it: an athlete who tries simply keeps what the coach chose.
alter table nutri_settings add column if not exists checkin_on boolean not null default false;

create or replace function nutri_settings_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() = new.user_id then
    new.checkin_on := case when tg_op = 'UPDATE' then old.checkin_on else false end;
  end if;
  return new;
end;
$$;
drop trigger if exists nutri_settings_b_guard on nutri_settings;
create trigger nutri_settings_b_guard before insert or update on nutri_settings for each row execute function nutri_settings_guard();

create or replace function nutri_set_checkin(target uuid, val boolean) returns void
language plpgsql security definer set search_path = public as $$
declare at_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not nutri_can_coach(target) then raise exception 'not allowed to change this athlete'; end if;
  insert into nutri_settings (user_id, checkin_on, client_at) values (target, val, at_ms)
  on conflict (user_id) do update set checkin_on = excluded.checkin_on, client_at = greatest(nutri_settings.client_at + 1, excluded.client_at);
end;
$$;
revoke execute on function nutri_set_checkin(uuid, boolean) from public;
grant execute on function nutri_set_checkin(uuid, boolean) to authenticated;

create or replace function nutri_checkin_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.checkin_on from nutri_settings s where s.user_id = auth.uid()), false);
$$;

-- With check-ins off a day still saves its water and kind of day; only the answers stay
-- as they were. What was filled in before is never lost.
create or replace function nutri_day_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and not nutri_checkin_on() then
    new.checkin := case when tg_op = 'UPDATE' then old.checkin else '{}'::jsonb end;
  end if;
  return new;
end;
$$;
drop trigger if exists nutri_days_b_guard on nutri_days;
create trigger nutri_days_b_guard before insert or update on nutri_days for each row execute function nutri_day_guard();

-- 2) Endurance sessions and sweat tests --------------------------------------
-- One row each, several a day. Only what was measured is kept: weight change, sweat loss
-- and percentage are worked out when shown (src/lib/nutrition/sweat.ts).
create table if not exists nutri_sessions (
  id         uuid primary key,
  user_id    uuid not null references auth.users on delete cascade,
  date       date not null,
  kind       text not null check (kind in ('endurance', 'sweat')),
  sort       bigint not null default 0,
  -- endurance
  activity   text check (activity in ('running', 'cycling', 'swimming', 'walking', 'rowing', 'other')),
  minutes    numeric check (minutes > 0 and minutes <= 1440),
  speed_kmh  numeric check (speed_kmh > 0 and speed_kmh <= 120),
  heart_rate numeric check (heart_rate between 25 and 250),
  kcal       numeric check (kcal between 0 and 20000),
  -- sweat test
  training   text check (training in ('strength', 'endurance')),
  kg_before  numeric check (kg_before between 25 and 350),
  kg_after   numeric check (kg_after between 25 and 350),
  fluid_ml   numeric check (fluid_ml between 0 and 20000),
  deleted    boolean not null default false,
  client_at  bigint not null default 0,
  updated_at timestamptz not null default now(),
  check (case kind when 'endurance' then activity is not null and minutes is not null
                   else training is not null and kg_before is not null and kg_after is not null and fluid_ml is not null end)
);
create index if not exists nutri_sessions_sync on nutri_sessions (user_id, updated_at);

-- 3) Meal plans --------------------------------------------------------------
-- One row = one version (Standard, Training Day, Rest Day). Meals with their foods and
-- amounts sit inside. The diary points at a meal instead of copying the plan, so a change
-- by the coach is there at once; only what was really eaten is copied, like any diary line.
-- (nutri_plans keeps doing what it did: the daily targets.)
create table if not exists nutri_meal_plans (
  id         uuid primary key,
  user_id    uuid not null references auth.users on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 60),
  note       text not null default '' check (length(note) <= 2000),
  sort       integer not null default 0,
  meals      jsonb not null default '[]'::jsonb check (jsonb_typeof(meals) = 'array' and length(meals::text) < 200000),
  created_by uuid default auth.uid(),
  deleted    boolean not null default false,
  client_at  bigint not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists nutri_meal_plans_sync on nutri_meal_plans (user_id, updated_at);
-- Which meal of a plan a diary line came from.
alter table nutri_entries add column if not exists plan_meal text check (length(plan_meal) <= 40);

-- 4) Notes for the coming week -----------------------------------------------
-- A message from the athlete that belongs to a week (its first day). The athlete can
-- change it later; the coach sees and marks it like any other message.
alter table nutri_notes add column if not exists week date check (week is null or (from_athlete and kind = 'message'));

create or replace function nutri_note_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is null then return new; end if;
  if auth.uid() <> old.author and (new.text, new.kind, new.deleted, new.author, new.author_name, new.from_athlete, new.created_at, new.week)
     is distinct from (old.text, old.kind, old.deleted, old.author, old.author_name, old.from_athlete, old.created_at, old.week) then
    raise exception 'only the author can change a note';
  end if;
  if new.author <> old.author or new.kind <> old.kind or new.from_athlete <> old.from_athlete then
    raise exception 'a note keeps its author and kind';
  end if;
  return new;
end;
$$;

-- 5) Triggers and rights -----------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['nutri_sessions', 'nutri_meal_plans'] loop
    execute format('drop trigger if exists %I on %I', t || '_z_touch', t);
    execute format('create trigger %I before insert or update on %I for each row execute function nutri_touch()', t || '_z_touch', t);
    execute format('drop trigger if exists %I on %I', t || '_a_user', t);
    execute format('create trigger %I before update on %I for each row execute function nutri_same_user()', t || '_a_user', t);
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select using (user_id = auth.uid() or nutri_can_coach(user_id))', t || '_read', t);
  end loop;
end $$;

-- Sessions: the athlete writes, while check-ins are on.
drop policy if exists nutri_sessions_ins on nutri_sessions;
create policy nutri_sessions_ins on nutri_sessions for insert with check (user_id = auth.uid() and nutri_enabled() and nutri_checkin_on());
drop policy if exists nutri_sessions_upd on nutri_sessions;
create policy nutri_sessions_upd on nutri_sessions for update
  using (user_id = auth.uid() and nutri_enabled() and nutri_checkin_on()) with check (user_id = auth.uid() and nutri_enabled() and nutri_checkin_on());

-- Meal plans: the coach writes, the athlete reads.
drop policy if exists nutri_meal_plans_ins on nutri_meal_plans;
create policy nutri_meal_plans_ins on nutri_meal_plans for insert with check (nutri_can_coach(user_id));
drop policy if exists nutri_meal_plans_upd on nutri_meal_plans;
create policy nutri_meal_plans_upd on nutri_meal_plans for update using (nutri_can_coach(user_id)) with check (nutri_can_coach(user_id));

-- The right to be forgotten also covers the new tables.
create or replace function nutri_delete_my_data() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from nutri_entries    where user_id = me;
  delete from nutri_days       where user_id = me;
  delete from nutri_sessions   where user_id = me;
  delete from nutri_recipes    where user_id = me;
  delete from nutri_plans      where user_id = me;
  delete from nutri_meal_plans where user_id = me;
  delete from nutri_notes      where user_id = me;
  delete from nutri_settings   where user_id = me;
  delete from nutri_foods      where owner = me;
end;
$$;

commit;

notify pgrst, 'reload schema';
