-- 0021_nutrition.sql
-- ---------------------------------------------------------------------------
-- The Nutrition module: food diary, plans (targets), water, daily check-in,
-- recipes, coach notes and our own food database.
--
-- SAFE + ADDITIVE. Nothing is dropped, no existing row of training data is
-- touched. It adds three columns to app_profiles (with defaults that keep
-- everything as it is today), new nutri_* tables, and new policies. Until this
-- file has been run the app simply doesn't show Nutrition.
--
-- WHO CAN DO WHAT
--   app_profiles.training         athlete: has the Training module (default yes)
--                                 coach:   may change training data (default yes)
--   app_profiles.nutrition        athlete: has the Nutrition module (0018; the
--                                 "Nutrition" tick the coach already has)
--   app_profiles.nutrition_coach  staff:   may coach nutrition
--   app_profiles.admin            staff:   may change other coaches' rights
--
-- A nutrition coach reaches an athlete's food data only when the athlete has the
-- Nutrition module AND the coach owns the athlete, was shared the athlete (0016),
-- or is the nutritionist (0018). A training coach without nutrition_coach sees
-- none of it.
--
-- WEIGHT is not here on purpose: weigh-ins stay in the athlete's app_state, so
-- Training and Nutrition always show the same number.
--
-- Run the whole file in the Supabase SQL editor. It ends with a list of who may
-- do what: check it.
-- ---------------------------------------------------------------------------

begin;

-- 1) Module access -----------------------------------------------------------
alter table app_profiles add column if not exists training        boolean not null default true;
alter table app_profiles add column if not exists nutrition_coach boolean not null default false;
alter table app_profiles add column if not exists admin           boolean not null default false;

update app_profiles set nutrition_coach = true where role = 'nutritionist';
update app_profiles set nutrition_coach = true, admin = true where role = 'coach' and lower(name) like 'noa%';

create or replace function app_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_profiles p where p.user_id = auth.uid() and p.role = 'coach' and p.admin);
$$;

create or replace function app_is_nutrition_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_profiles p
                 where p.user_id = auth.uid() and p.role in ('coach', 'nutritionist') and p.nutrition_coach);
$$;

-- May I coach the nutrition of <target>?
create or replace function nutri_can_coach(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app_is_nutrition_coach()
     and exists (select 1 from app_profiles a where a.user_id = target and a.role = 'athlete' and a.nutrition)
     and (app_can_edit(target) or app_is_nutritionist());
$$;

-- Do I have the Nutrition module myself?
create or replace function nutri_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_profiles p where p.user_id = auth.uid() and p.role = 'athlete' and p.nutrition);
$$;

-- Turn a module or a right on or off. Athletes: by a coach who may edit them, or
-- an admin. Coaches and nutritionists: only by an admin. Roles themselves still
-- only change in the SQL editor (0020).
create or replace function app_set_access(target uuid, what text, val boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t app_profiles%rowtype;
begin
  select * into t from app_profiles where user_id = target;
  if not found then raise exception 'unknown account'; end if;
  if t.role = 'athlete' then
    if not ((app_is_coach() and app_can_edit(target)) or app_is_admin()) then
      raise exception 'not allowed to change this athlete';
    end if;
    if what not in ('training', 'nutrition') then raise exception 'unknown module'; end if;
    if not val and ((what = 'training' and not t.nutrition) or (what = 'nutrition' and not t.training)) then
      raise exception 'an athlete needs at least one module';
    end if;
  else
    if not app_is_admin() then raise exception 'only the head coach can change this'; end if;
    if what not in ('training', 'nutrition_coach') then raise exception 'unknown right'; end if;
  end if;
  update app_profiles set
    training        = case when what = 'training' then val else training end,
    nutrition       = case when what = 'nutrition' then val else nutrition end,
    nutrition_coach = case when what = 'nutrition_coach' then val else nutrition_coach end
  where user_id = target;
end;
$$;
revoke execute on function app_set_access(uuid, text, boolean) from public;
grant execute on function app_set_access(uuid, text, boolean) to authenticated;

-- A coach whose training right is off can still read what they could read, but no
-- longer change an athlete's training. RESTRICTIVE = on top of the existing
-- policies, which stay exactly as they are.
create or replace function app_training_write_ok(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select target = auth.uid()
      or coalesce((select p.training from app_profiles p where p.user_id = auth.uid()), true);
$$;
drop policy if exists state_training_right_ins on app_state;
create policy state_training_right_ins on app_state as restrictive for insert with check (app_training_write_ok(user_id));
drop policy if exists state_training_right_upd on app_state;
create policy state_training_right_upd on app_state as restrictive for update using (app_training_write_ok(user_id)) with check (app_training_write_ok(user_id));
drop policy if exists state_training_right_del on app_state;
create policy state_training_right_del on app_state as restrictive for delete using (app_training_write_ok(user_id));

-- 2) Shared helpers ----------------------------------------------------------
-- Every row carries the moment it was changed on the device (client_at, ms). A
-- phone that was offline and sends an old version later can't undo a newer one.
create or replace function nutri_touch() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.client_at < old.client_at then return null; end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

-- Energy and nutrients as {"kcal": 370, "protein": 13, "carbs": 59, "fat": 7, …}:
-- the four main ones are required, everything is a number and never negative.
create or replace function nutri_valid_nutrients(j jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(j) = 'object'
     and j ?& array['kcal', 'protein', 'carbs', 'fat']
     and not exists (
       select 1 from jsonb_each(j) e
       where case when jsonb_typeof(e.value) = 'number'
                  then (e.value #>> '{}')::numeric not between 0 and 20000
                  else true end);
$$;

-- EAN-8 / EAN-13 including the check digit.
create or replace function nutri_valid_ean(code text) returns boolean
language sql immutable as $$
  select code ~ '^([0-9]{8}|[0-9]{13})$'
     and (select sum(substr(code, i, 1)::int * case when (length(code) - i) % 2 = 1 then 3 else 1 end) % 10
          from generate_series(1, length(code)) i) = 0;
$$;

-- 3) Foods -------------------------------------------------------------------
-- owner null = our own database, for everyone. owner set = a food an athlete made.
create table if not exists nutri_foods (
  id            uuid primary key default gen_random_uuid(),
  owner         uuid references auth.users on delete cascade,
  name          text not null check (length(btrim(name)) between 1 and 160),
  brand         text not null default '' check (length(brand) <= 120),
  barcode       text check (barcode is null or nutri_valid_ean(barcode)),
  category      text not null default '' check (length(category) <= 60),
  image         text check (image is null or length(image) < 200000),
  unit          text not null default 'g' check (unit in ('g', 'ml')),
  package_size  numeric check (package_size is null or package_size between 0.1 and 100000),
  package_label text not null default '' check (length(package_label) <= 40),
  serving_size  numeric check (serving_size is null or serving_size between 0.1 and 10000),
  serving_label text not null default '' check (length(serving_label) <= 40),
  -- per 100 g or 100 ml, as printed on the label
  kcal          numeric not null check (kcal between 0 and 950),
  protein       numeric not null check (protein between 0 and 100),
  carbs         numeric not null check (carbs between 0 and 100),
  fat           numeric not null check (fat between 0 and 100),
  sat_fat       numeric check (sat_fat between 0 and 100),
  sugars        numeric check (sugars between 0 and 100),
  fiber         numeric check (fiber between 0 and 100),
  salt          numeric check (salt between 0 and 100),
  micros        jsonb not null default '{}'::jsonb check (jsonb_typeof(micros) = 'object'),
  source        text not null default '' check (length(source) <= 120),
  is_test       boolean not null default false,
  archived      boolean not null default false,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  client_at     bigint not null default 0,
  updated_at    timestamptz not null default now(),
  search        text generated always as (lower(name || ' ' || brand)) stored,
  check (protein + carbs + fat <= 105)
);
-- One barcode = at most one active product (archived ones let go of it).
create unique index if not exists nutri_foods_barcode_shared on nutri_foods (barcode) where owner is null and not archived and barcode is not null;
create unique index if not exists nutri_foods_barcode_own    on nutri_foods (owner, barcode) where owner is not null and not archived and barcode is not null;
create index if not exists nutri_foods_owner on nutri_foods (owner, updated_at);
create index if not exists nutri_foods_name  on nutri_foods (name) where owner is null and not archived;

-- 4) What the athlete records ------------------------------------------------
create table if not exists nutri_settings (
  user_id    uuid primary key references auth.users on delete cascade,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) < 60000),
  client_at  bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- A diary line keeps its OWN copy of the name and nutrients: changing a product
-- later never changes what was eaten. Total = nutrients * amount / basis.
create table if not exists nutri_entries (
  id            uuid primary key,
  user_id       uuid not null references auth.users on delete cascade,
  date          date not null,
  meal          text not null check (length(meal) between 1 and 40),
  sort          bigint not null default 0,
  food_id       uuid,   -- where it came from; no foreign key on purpose
  recipe_id     uuid,
  name          text not null check (length(btrim(name)) between 1 and 160),
  brand         text not null default '' check (length(brand) <= 120),
  amount        numeric not null check (amount > 0 and amount <= 20000),
  unit          text not null check (unit in ('g', 'ml', 'serving')),
  basis         numeric not null default 100 check (basis > 0),
  nutrients     jsonb not null check (nutri_valid_nutrients(nutrients)),
  serving_size  numeric,
  serving_label text not null default '' check (length(serving_label) <= 40),
  deleted       boolean not null default false,
  client_at     bigint not null default 0,
  updated_at    timestamptz not null default now()
);
create index if not exists nutri_entries_day  on nutri_entries (user_id, date);
create index if not exists nutri_entries_sync on nutri_entries (user_id, updated_at);

create table if not exists nutri_days (
  user_id    uuid not null references auth.users on delete cascade,
  date       date not null,
  water_ml   integer not null default 0 check (water_ml between 0 and 20000),
  day_type   text check (day_type in ('training', 'heavy', 'rest', 'meet')), -- null = follow the plan
  checkin    jsonb not null default '{}'::jsonb check (jsonb_typeof(checkin) = 'object' and length(checkin::text) < 4000),
  client_at  bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
create index if not exists nutri_days_sync on nutri_days (user_id, updated_at);

-- Recipes and saved meals ("my usual breakfast"). Ingredients are snapshots too.
create table if not exists nutri_recipes (
  id         uuid primary key,
  user_id    uuid not null references auth.users on delete cascade,
  kind       text not null check (kind in ('recipe', 'meal')),
  name       text not null check (length(btrim(name)) between 1 and 120),
  servings   numeric not null default 1 check (servings > 0 and servings <= 100),
  items      jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and length(items::text) < 100000),
  steps      text not null default '' check (length(steps) <= 8000),
  image      text check (image is null or length(image) < 200000),
  deleted    boolean not null default false,
  client_at  bigint not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists nutri_recipes_sync on nutri_recipes (user_id, updated_at);

-- 5) What the coach sets -----------------------------------------------------
-- One row = one plan, valid from a date until the next one starts.
create table if not exists nutri_plans (
  id         uuid primary key,
  user_id    uuid not null references auth.users on delete cascade,
  valid_from date not null,
  phase      text not null check (phase in ('maintain', 'gain', 'lose', 'recomp', 'prep', 'offseason')),
  label      text not null default '' check (length(label) <= 80),
  targets    jsonb not null check (jsonb_typeof(targets) = 'object' and targets ? 'base'),
  schedule   jsonb not null default '{}'::jsonb check (jsonb_typeof(schedule) = 'object'),
  goal       jsonb not null default '{}'::jsonb check (jsonb_typeof(goal) = 'object'),
  message    text not null default '' check (length(message) <= 2000), -- the athlete reads this
  created_by uuid default auth.uid(),
  deleted    boolean not null default false,
  client_at  bigint not null default 0,
  updated_at timestamptz not null default now()
);
create unique index if not exists nutri_plans_start on nutri_plans (user_id, valid_from) where not deleted;
create index if not exists nutri_plans_sync on nutri_plans (user_id, updated_at);

-- History stays history: a plan that is already running can't be changed or
-- removed, only followed by a new one. (One day of slack for time zones; the SQL
-- editor, without a signed-in user, may still repair things.)
create or replace function nutri_plan_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and old.valid_from < current_date - 1 then
    raise exception 'this plan already ran: start a new one instead';
  end if;
  if new.valid_from < current_date - 1 then
    raise exception 'a plan starts today or later';
  end if;
  return new;
end;
$$;

-- message = both sides read it. private = only nutrition coaches.
create table if not exists nutri_notes (
  id           uuid primary key,
  user_id      uuid not null references auth.users on delete cascade, -- the athlete it is about
  author       uuid not null references auth.users on delete cascade,
  author_name  text not null default '' check (length(author_name) <= 80),
  from_athlete boolean not null default false,
  kind         text not null check (kind in ('message', 'private')),
  text         text not null check (length(btrim(text)) between 1 and 4000),
  created_at   timestamptz not null default now(),
  seen_at      timestamptz,  -- when the other side opened it
  deleted      boolean not null default false,
  client_at    bigint not null default 0,
  updated_at   timestamptz not null default now()
);
create index if not exists nutri_notes_sync on nutri_notes (user_id, updated_at);

-- Only the author can change the words; the other side can only mark it as seen.
create or replace function nutri_note_guard() returns trigger
language plpgsql as $$
begin
  if auth.uid() is null then return new; end if;
  if auth.uid() <> old.author and (new.text, new.kind, new.deleted, new.author, new.author_name, new.from_athlete, new.created_at)
     is distinct from (old.text, old.kind, old.deleted, old.author, old.author_name, old.from_athlete, old.created_at) then
    raise exception 'only the author can change a note';
  end if;
  if new.author <> old.author or new.kind <> old.kind or new.from_athlete <> old.from_athlete then
    raise exception 'a note keeps its author and kind';
  end if;
  return new;
end;
$$;

-- 6) Triggers ----------------------------------------------------------------
-- A row never moves to another person.
create or replace function nutri_same_user() returns trigger
language plpgsql as $$
begin
  if new.user_id <> old.user_id then raise exception 'a row keeps its owner'; end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['nutri_foods', 'nutri_settings', 'nutri_entries', 'nutri_days', 'nutri_recipes', 'nutri_plans', 'nutri_notes'] loop
    execute format('drop trigger if exists %I on %I', t || '_z_touch', t);
    execute format('create trigger %I before insert or update on %I for each row execute function nutri_touch()', t || '_z_touch', t);
    execute format('alter table %I enable row level security', t);
    if t <> 'nutri_foods' then
      execute format('drop trigger if exists %I on %I', t || '_a_user', t);
      execute format('create trigger %I before update on %I for each row execute function nutri_same_user()', t || '_a_user', t);
    end if;
  end loop;
end $$;
drop trigger if exists nutri_plans_b_guard on nutri_plans;
create trigger nutri_plans_b_guard before insert or update on nutri_plans for each row execute function nutri_plan_guard();
drop trigger if exists nutri_notes_b_guard on nutri_notes;
create trigger nutri_notes_b_guard before update on nutri_notes for each row execute function nutri_note_guard();

-- 7) Row-level security ------------------------------------------------------
-- What the athlete records: they always read their own; they write while they have
-- the module; their nutrition coach reads along and can't change it.
do $$
declare t text;
begin
  foreach t in array array['nutri_settings', 'nutri_entries', 'nutri_days', 'nutri_recipes'] loop
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select using (user_id = auth.uid() or nutri_can_coach(user_id))', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_ins', t);
    execute format('create policy %I on %I for insert with check (user_id = auth.uid() and nutri_enabled())', t || '_ins', t);
    execute format('drop policy if exists %I on %I', t || '_upd', t);
    execute format('create policy %I on %I for update using (user_id = auth.uid() and nutri_enabled()) with check (user_id = auth.uid() and nutri_enabled())', t || '_upd', t);
  end loop;
end $$;

-- Plans: the coach writes, the athlete reads.
drop policy if exists nutri_plans_read on nutri_plans;
create policy nutri_plans_read on nutri_plans for select using (user_id = auth.uid() or nutri_can_coach(user_id));
drop policy if exists nutri_plans_ins on nutri_plans;
create policy nutri_plans_ins on nutri_plans for insert with check (nutri_can_coach(user_id));
drop policy if exists nutri_plans_upd on nutri_plans;
create policy nutri_plans_upd on nutri_plans for update using (nutri_can_coach(user_id)) with check (nutri_can_coach(user_id));

-- Notes: an athlete never gets to see that a private note exists.
drop policy if exists nutri_notes_read on nutri_notes;
create policy nutri_notes_read on nutri_notes for select using ((user_id = auth.uid() and kind = 'message') or nutri_can_coach(user_id));
drop policy if exists nutri_notes_ins on nutri_notes;
create policy nutri_notes_ins on nutri_notes for insert with check (
  author = auth.uid() and (
    (user_id = auth.uid() and kind = 'message' and from_athlete and nutri_enabled())
    or (nutri_can_coach(user_id) and not from_athlete)));
drop policy if exists nutri_notes_upd on nutri_notes;
create policy nutri_notes_upd on nutri_notes for update
  using ((user_id = auth.uid() and kind = 'message') or nutri_can_coach(user_id))
  with check ((user_id = auth.uid() and kind = 'message') or nutri_can_coach(user_id));

-- Foods: everyone signed in reads our database, nutrition coaches keep it. An
-- athlete's own foods are theirs; their nutrition coach can read them (and copy a
-- good one into the database). Nobody deletes from the app: archive instead.
drop policy if exists nutri_foods_read on nutri_foods;
create policy nutri_foods_read on nutri_foods for select using (
  (owner is null and auth.uid() is not null) or owner = auth.uid() or nutri_can_coach(owner));
drop policy if exists nutri_foods_ins on nutri_foods;
create policy nutri_foods_ins on nutri_foods for insert with check (
  (owner = auth.uid() and nutri_enabled()) or (owner is null and app_is_nutrition_coach()));
drop policy if exists nutri_foods_upd on nutri_foods;
create policy nutri_foods_upd on nutri_foods for update
  using ((owner = auth.uid() and nutri_enabled()) or (owner is null and app_is_nutrition_coach()))
  with check ((owner = auth.uid() and nutri_enabled()) or (owner is null and app_is_nutrition_coach()));

-- 8) Functions the app calls -------------------------------------------------
-- Totals per athlete per day, so a coach's overview reads one small row per day
-- instead of every diary line. Security definer with the same access rule as the
-- table itself, checked once per ATHLETE instead of once per diary line: with a few
-- weeks of diaries that is the difference between a handful and tens of thousands
-- of checks on a small database.
create or replace function nutri_day_totals(p_from date, p_to date, p_user uuid default null)
returns table (user_id uuid, date date, items integer, kcal numeric, protein numeric, carbs numeric, fat numeric, fiber numeric)
language sql stable security definer set search_path = public as $$
  with mine as materialized (
    select a.user_id from app_profiles a
    where a.role = 'athlete' and (p_user is null or a.user_id = p_user)
      and (a.user_id = auth.uid() or (a.nutrition and nutri_can_coach(a.user_id)))
  )
  select e.user_id, e.date, count(*)::int,
         round(sum((e.nutrients ->> 'kcal')::numeric    * e.amount / e.basis), 2),
         round(sum((e.nutrients ->> 'protein')::numeric * e.amount / e.basis), 2),
         round(sum((e.nutrients ->> 'carbs')::numeric   * e.amount / e.basis), 2),
         round(sum((e.nutrients ->> 'fat')::numeric     * e.amount / e.basis), 2),
         round(sum(coalesce((e.nutrients ->> 'fiber')::numeric, 0) * e.amount / e.basis), 2)
  from nutri_entries e join mine m on m.user_id = e.user_id
  where not e.deleted and e.date between p_from and p_to
  group by e.user_id, e.date;
$$;
revoke execute on function nutri_day_totals(date, date, uuid) from public;
grant execute on function nutri_day_totals(date, date, uuid) to authenticated;

-- The right to be forgotten: an athlete wipes their own nutrition data for good.
-- Weigh-ins belong to Training and stay.
create or replace function nutri_delete_my_data() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from nutri_entries  where user_id = me;
  delete from nutri_days     where user_id = me;
  delete from nutri_recipes  where user_id = me;
  delete from nutri_plans    where user_id = me;
  delete from nutri_notes    where user_id = me;
  delete from nutri_settings where user_id = me;
  delete from nutri_foods    where owner = me;
end;
$$;
revoke execute on function nutri_delete_my_data() from public;
grant execute on function nutri_delete_my_data() to authenticated;

commit;

notify pgrst, 'reload schema';

select role, name, code, training, nutrition, nutrition_coach, admin
from app_profiles where role <> 'athlete' or nutrition or not training
order by role, name;
