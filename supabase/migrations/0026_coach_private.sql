-- 0026_coach_private.sql
-- ---------------------------------------------------------------------------
-- What a coach keeps for themselves (private notes, to-dos per athlete, archived
-- athletes) on every device they use. Until now it stayed in the browser it was typed in.
--
-- Its own table, not the coach's app_state row: other coaches can read app_state (0017),
-- and these notes promise "only you see this". Here the database itself keeps them apart.
--
-- SAFE + ADDITIVE: one new table, nothing existing is touched. Safe to run twice.
-- Without this table the console works as before (notes stay on the device).
-- ---------------------------------------------------------------------------

begin;

create table if not exists coach_private (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) < 500000),
  updated_at timestamptz not null default now()
);
alter table coach_private enable row level security;

drop policy if exists coach_private_self on coach_private;
create policy coach_private_self on coach_private for all
  using (user_id = auth.uid() and app_is_coach())
  with check (user_id = auth.uid() and app_is_coach());

revoke all on coach_private from anon;
grant select, insert, update on coach_private to authenticated;

commit;
