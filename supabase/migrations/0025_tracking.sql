-- 0025_tracking.sql
-- ---------------------------------------------------------------------------
-- Who has the Nutrition module gets its own switch: app_profiles.tracking.
--
-- app_profiles.nutrition (0018) already means "the nutritionist follows this athlete" and
-- is on for real athletes. It keeps meaning exactly that and gives nobody the module.
-- tracking is off for everybody until the head coach turns it on, per athlete.
--
-- SAFE + ADDITIVE: one new column with a default, and newer versions of functions that only
-- the Nutrition module uses. Safe to run twice. Run right after 0024.
-- ---------------------------------------------------------------------------

begin;

alter table app_profiles add column if not exists tracking boolean not null default false;

-- Do I have the Nutrition module myself?
create or replace function nutri_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_profiles p where p.user_id = auth.uid() and p.role = 'athlete' and p.tracking);
$$;

-- May I coach the nutrition of <target>? A coach: their own and shared athletes. The
-- nutritionist: the athletes they follow. Both only when the athlete has the module.
create or replace function nutri_can_coach(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app_is_nutrition_coach()
     and exists (select 1 from app_profiles a where a.user_id = target and a.role = 'athlete' and a.tracking
                   and (app_can_edit(target) or (a.nutrition and app_is_nutritionist())));
$$;

-- Turn a module or a right on or off. The module itself: only the head coach.
create or replace function app_set_access(target uuid, what text, val boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t app_profiles%rowtype;
begin
  select * into t from app_profiles where user_id = target;
  if not found then raise exception 'unknown account'; end if;
  if t.role = 'athlete' then
    if what not in ('training', 'tracking') then raise exception 'unknown module'; end if;
    if what = 'tracking' and not app_is_admin() then raise exception 'only the head coach can change this'; end if;
    if not ((app_is_coach() and app_can_edit(target)) or app_is_admin()) then
      raise exception 'not allowed to change this athlete';
    end if;
    if not val and ((what = 'training' and not t.tracking) or (what = 'tracking' and not t.training)) then
      raise exception 'an athlete needs at least one module';
    end if;
  else
    if not app_is_admin() then raise exception 'only the head coach can change this'; end if;
    if what not in ('training', 'nutrition_coach') then raise exception 'unknown right'; end if;
  end if;
  update app_profiles set
    training        = case when what = 'training' then val else training end,
    tracking        = case when what = 'tracking' then val else tracking end,
    nutrition_coach = case when what = 'nutrition_coach' then val else nutrition_coach end
  where user_id = target;
end;
$$;

create or replace function nutri_day_totals(p_from date, p_to date, p_user uuid default null)
returns table (user_id uuid, date date, items integer, kcal numeric, protein numeric, carbs numeric, fat numeric, fiber numeric)
language sql stable security definer set search_path = public as $$
  with mine as materialized (
    select a.user_id from app_profiles a
    where a.role = 'athlete' and (p_user is null or a.user_id = p_user)
      and (a.user_id = auth.uid() or (a.tracking and nutri_can_coach(a.user_id)))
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

commit;

notify pgrst, 'reload schema';
