-- 0028_move_athlete.sql
-- ---------------------------------------------------------------------------
-- Give an athlete to another coach. Until now that needed the SQL editor: choosing another
-- coach in the console only changed the list of the coach who chose it.
--
--   app_move_athlete(athlete, coach)   by the athlete's own coach, or the head coach
--
-- The athlete keeps their account, logs, PRs and published weeks: nothing of theirs is touched.
-- The program as it was built (also weeks that are not published yet) goes along to the new
-- coach. If they already had a newer one for this athlete, theirs stays; an older one is put
-- aside under coachProgramsConflicts, never dropped. The old coach's copy stays where it is.
--
-- SAFE + ADDITIVE: one new function, no table, column or row changes by running this file.
-- Safe to run twice.
-- ---------------------------------------------------------------------------

begin;

create or replace function app_move_athlete(p_athlete uuid, p_coach uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  a     app_profiles%rowtype;
  given jsonb; -- the program as the old coach has it
  had   jsonb; -- what the new coach already had
begin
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
    if jsonb_typeof(had -> 'program') is distinct from 'object'
       or coalesce(had ->> 'updatedAt', '') collate "C" < coalesce(given ->> 'updatedAt', '') collate "C" then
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
revoke all on function app_move_athlete(uuid, uuid) from public, anon;
grant execute on function app_move_athlete(uuid, uuid) to authenticated;

commit;
