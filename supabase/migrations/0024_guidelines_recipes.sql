-- 0024_guidelines_recipes.sql
-- ---------------------------------------------------------------------------
-- The coach's guidelines per athlete (extra carbs per RPE, hydration, nutrition,
-- supplements, which check-in questions are asked) and a recipe library for everyone
-- with Nutrition.
--
-- SAFE + ADDITIVE: one new column with a default, one new table, and newer versions of
-- functions that only the Nutrition module uses. Safe to run twice. Run after 0023.
-- ---------------------------------------------------------------------------

begin;

-- 1) Guidelines --------------------------------------------------------------
-- They sit on the athlete's settings row, which the phone already reads: no extra request.
-- {"rpe": {…}, "hydration": {…}, "food": {…}, "supplements": […], "checkin": {…}}
alter table nutri_settings add column if not exists coach jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nutri_settings_coach_ok') then
    alter table nutri_settings add constraint nutri_settings_coach_ok check (jsonb_typeof(coach) = 'object' and length(coach::text) < 60000);
  end if;
end $$;

-- The athlete reads the coach's part and can't change it: whatever a phone sends, what the
-- coach chose stays.
create or replace function nutri_settings_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() = new.user_id then
    new.checkin_on := case when tg_op = 'UPDATE' then old.checkin_on else false end;
    new.coach      := case when tg_op = 'UPDATE' then old.coach else '{}'::jsonb end;
  end if;
  return new;
end;
$$;

-- Only the parts in `val` are replaced, so two coaches working on different parts don't
-- undo each other.
create or replace function nutri_set_coach(target uuid, val jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare at_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not nutri_can_coach(target) then raise exception 'not allowed to change this athlete'; end if;
  if jsonb_typeof(val) is distinct from 'object' or exists (select 1 from jsonb_object_keys(val) k where k not in ('rpe', 'hydration', 'food', 'supplements', 'checkin')) then
    raise exception 'unknown guideline';
  end if;
  insert into nutri_settings (user_id, coach, client_at) values (target, val, at_ms)
  on conflict (user_id) do update set coach = nutri_settings.coach || excluded.coach, client_at = greatest(nutri_settings.client_at + 1, excluded.client_at);
end;
$$;
revoke execute on function nutri_set_coach(uuid, jsonb) from public;
grant execute on function nutri_set_coach(uuid, jsonb) to authenticated;

-- 2) Recipe library ----------------------------------------------------------
-- Made by nutrition coaches, read by every athlete with Nutrition. An athlete's own
-- recipes stay in nutri_recipes.
create table if not exists nutri_library (
  id         uuid primary key,
  name       text not null check (length(btrim(name)) between 1 and 120),
  category   text not null default '' check (length(category) <= 40),
  servings   numeric not null default 1 check (servings > 0 and servings <= 100),
  minutes    integer check (minutes between 1 and 1440),
  items      jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and length(items::text) < 100000),
  steps      text not null default '' check (length(steps) <= 8000),
  image      text check (image is null or length(image) < 200000),
  archived   boolean not null default false,
  created_by uuid default auth.uid(),
  client_at  bigint not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists nutri_library_sync on nutri_library (updated_at);
drop trigger if exists nutri_library_z_touch on nutri_library;
create trigger nutri_library_z_touch before insert or update on nutri_library for each row execute function nutri_touch();
alter table nutri_library enable row level security;
drop policy if exists nutri_library_read on nutri_library;
create policy nutri_library_read on nutri_library for select using (nutri_enabled() or app_is_nutrition_coach());
drop policy if exists nutri_library_ins on nutri_library;
create policy nutri_library_ins on nutri_library for insert with check (app_is_nutrition_coach());
drop policy if exists nutri_library_upd on nutri_library;
create policy nutri_library_upd on nutri_library for update using (app_is_nutrition_coach()) with check (app_is_nutrition_coach());

commit;

notify pgrst, 'reload schema';
