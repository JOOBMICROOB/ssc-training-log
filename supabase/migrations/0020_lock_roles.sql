-- 0020_lock_roles.sql
-- ---------------------------------------------------------------------------
-- Closes two holes through which any signed-in user could make themself a coach
-- (and so read every athlete's data, see 0017):
--
--   1. profiles_write_self (0014) let a user change their OWN app_profiles row,
--      including `role` and `coach_user_id`. The app never writes that table
--      itself: only the new-user trigger and app_set_nutrition() do, and both
--      are security definer, so they keep working without the policy.
--   2. The new-user trigger (0018) copied `role` from the sign-up metadata, which
--      the person signing up fills in. From now on it only makes athletes.
--
-- SAFE: no table, column or row is changed or removed. Run the whole file in the
-- Supabase SQL editor. It ends with a list of everyone who can see more than
-- their own data: check that you know every name on it.
--
-- ADDING A COACH OR NUTRITIONIST LATER: Authentication → Users → "Add user" as
-- before, then give the role here in the SQL editor (the metadata alone no
-- longer does it):
--
--   insert into app_profiles (user_id, role, code, name)
--   select id, 'coach', 'CODE', 'Full Name' from auth.users where email = 'their@email'
--   on conflict (user_id) do update
--     set role = excluded.role, code = excluded.code, name = excluded.name;
-- ---------------------------------------------------------------------------

begin;

drop policy if exists profiles_write_self on app_profiles;

create or replace function app_handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.raw_user_meta_data ->> 'role') = 'athlete' then
    insert into app_profiles (user_id, role, code, name, coach_user_id)
    values (
      new.id,
      'athlete',
      new.raw_user_meta_data ->> 'code',
      new.raw_user_meta_data ->> 'name',
      nullif(new.raw_user_meta_data ->> 'coach_user_id', '')::uuid
    )
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

commit;

select role, name, code, created_at from app_profiles where role <> 'athlete' order by role, name;
