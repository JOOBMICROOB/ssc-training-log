-- 0029_nutritionist_leads.sql
-- ---------------------------------------------------------------------------
-- Who changes an athlete's nutrition. A strength coach with the Nutrition right does it for
-- their own and shared athletes. As soon as an athlete is given to the nutritionist
-- (app_profiles.nutrition, 0018), only the nutritionist changes targets, templates,
-- guidelines and check-ins; the coaches keep seeing everything and can still write notes.
-- Until now both could, so one could overwrite the other.
--
-- The head coach can now also give any athlete to the nutritionist, or take them back; before,
-- only the athlete's own coach could.
--
-- SAFE + ADDITIVE: no data is touched, no table or column changes. Safe to run twice.
-- ---------------------------------------------------------------------------

begin;

-- Reading along stays nutri_can_coach; changing asks for this one.
create or replace function nutri_can_change(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select nutri_can_coach(target)
     and (app_is_nutritionist() or not exists (select 1 from app_profiles a where a.user_id = target and a.nutrition));
$$;

drop policy if exists nutri_plans_ins on nutri_plans;
create policy nutri_plans_ins on nutri_plans for insert with check (nutri_can_change(user_id));
drop policy if exists nutri_plans_upd on nutri_plans;
create policy nutri_plans_upd on nutri_plans for update using (nutri_can_change(user_id)) with check (nutri_can_change(user_id));

drop policy if exists nutri_meal_plans_ins on nutri_meal_plans;
create policy nutri_meal_plans_ins on nutri_meal_plans for insert with check (nutri_can_change(user_id));
drop policy if exists nutri_meal_plans_upd on nutri_meal_plans;
create policy nutri_meal_plans_upd on nutri_meal_plans for update using (nutri_can_change(user_id)) with check (nutri_can_change(user_id));

create or replace function nutri_set_checkin(target uuid, val boolean) returns void
language plpgsql security definer set search_path = public as $$
declare at_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not nutri_can_change(target) then raise exception 'not allowed to change this athlete'; end if;
  insert into nutri_settings (user_id, checkin_on, client_at) values (target, val, at_ms)
  on conflict (user_id) do update set checkin_on = excluded.checkin_on, client_at = greatest(nutri_settings.client_at + 1, excluded.client_at);
end;
$$;

create or replace function nutri_set_coach(target uuid, val jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare at_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not nutri_can_change(target) then raise exception 'not allowed to change this athlete'; end if;
  if jsonb_typeof(val) is distinct from 'object' or exists (select 1 from jsonb_object_keys(val) k where k not in ('rpe', 'hydration', 'food', 'supplements', 'checkin')) then
    raise exception 'unknown guideline';
  end if;
  insert into nutri_settings (user_id, coach, client_at) values (target, val, at_ms)
  on conflict (user_id) do update set coach = nutri_settings.coach || excluded.coach, client_at = greatest(nutri_settings.client_at + 1, excluded.client_at);
end;
$$;

create or replace function app_set_nutrition(athlete uuid, val boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (app_can_edit(athlete) or app_is_admin()) then
    raise exception 'not allowed to change this athlete';
  end if;
  update app_profiles set nutrition = val where user_id = athlete and role = 'athlete';
end;
$$;

commit;

notify pgrst, 'reload schema';
