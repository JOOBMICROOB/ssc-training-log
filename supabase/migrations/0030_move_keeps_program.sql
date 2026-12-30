-- 0030_move_keeps_program.sql
-- ---------------------------------------------------------------------------
-- Moving an athlete whose new coach already writes a program for them (they were shared, or
-- have been there for a while). 0028 took the copy with the latest change, but the old coach's
-- copy is also changed by the console itself, so it could count as the latest and take the
-- place of the program that is really in use. Now the coach sees both and chooses.
--
--   app_move_look(athlete, coach)         which programs there are: only number of weeks and dates
--   app_move_athlete_to(athlete, coach, keep)
--       keep = true   the new coach goes on with the program they have
--       keep = false  the old coach's program goes along; what the new coach had is put aside
--                     under coachProgramsConflicts, never dropped
-- In both cases the old coach's copy stays where it is and nothing of the athlete is touched.
--
-- SAFE + ADDITIVE: three new functions, no table, column or row changes by running this file.
-- Safe to run twice.
-- ---------------------------------------------------------------------------

begin;

create or replace function app_program_sum(e jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('at', e ->> 'updatedAt', 'weeks', count(*), 'last', max(w ->> 'startDate'))
  from jsonb_path_query(e, 'lax $.program.mesocycles[*].weeks[*]') w
  where jsonb_path_exists(w, 'lax $.days[*] ? (@.exercises.size() > 0 || @.cardio.size() > 0)');
$$;
revoke all on function app_program_sum(jsonb) from public, anon, authenticated;

create or replace function app_move_look(p_athlete uuid, p_coach uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a app_profiles%rowtype;
begin
  select * into a from app_profiles where user_id = p_athlete and role = 'athlete';
  if not coalesce(app_is_admin() or (app_is_coach() and a.coach_user_id = auth.uid()), false) then
    raise exception 'not allowed to move this athlete';
  end if;
  return jsonb_build_object(
    'old', app_program_sum((select s.data -> 'coachPrograms' -> a.code from app_state s where s.user_id = a.coach_user_id)),
    'new', app_program_sum((select s.data -> 'coachPrograms' -> a.code from app_state s where s.user_id = p_coach)));
end;
$$;
revoke all on function app_move_look(uuid, uuid) from public, anon;
grant execute on function app_move_look(uuid, uuid) to authenticated;

create or replace function app_move_athlete_to(p_athlete uuid, p_coach uuid, p_keep boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  a     app_profiles%rowtype;
  given jsonb; -- the program as the old coach has it
  had   jsonb; -- what the new coach already had
begin
  if p_keep is null then raise exception 'say which program stays'; end if;
  select * into a from app_profiles where user_id = p_athlete and role = 'athlete' for update;
  if not found then raise exception 'unknown athlete'; end if;
  if not coalesce(app_is_admin() or (app_is_coach() and a.coach_user_id = auth.uid()), false) then
    raise exception 'not allowed to move this athlete';
  end if;
  if not exists (select 1 from app_profiles c where c.user_id = p_coach and c.role = 'coach') then
    raise exception 'unknown coach';
  end if;
  if a.coach_user_id is not distinct from p_coach then return; end if;

  select s.data -> 'coachPrograms' -> a.code into given from app_state s where s.user_id = a.coach_user_id;
  if jsonb_typeof(given -> 'program') = 'object' then
    insert into app_state (user_id, data) values (p_coach, '{}'::jsonb) on conflict (user_id) do nothing;
    select s.data -> 'coachPrograms' -> a.code into had from app_state s where s.user_id = p_coach for update;
    if not p_keep or jsonb_typeof(had -> 'program') is distinct from 'object' then
      update app_state s set data = s.data
        || jsonb_build_object('coachPrograms', coalesce(s.data -> 'coachPrograms', '{}'::jsonb) || jsonb_build_object(a.code, given))
        || case when jsonb_typeof(had -> 'program') = 'object' then
             jsonb_build_object('coachProgramsConflicts', coalesce(s.data -> 'coachProgramsConflicts', '{}'::jsonb)
               || jsonb_build_object(a.code, coalesce(s.data -> 'coachProgramsConflicts' -> a.code, '[]'::jsonb) || jsonb_build_array(had)))
           else '{}'::jsonb end
      where s.user_id = p_coach;
    end if;
  end if;

  update app_profiles set coach_user_id = p_coach where user_id = p_athlete;
  delete from app_shared_athletes where athlete_user_id = p_athlete and coach_user_id = p_coach; -- their own now
end;
$$;
revoke all on function app_move_athlete_to(uuid, uuid, boolean) from public, anon;
grant execute on function app_move_athlete_to(uuid, uuid, boolean) to authenticated;

commit;
