-- 0032_nutrition_drafts.sql
-- ---------------------------------------------------------------------------
-- Nutrition is published like a training program: what a coach changes for an athlete (daily
-- targets, templates, guidelines, check-ins) waits here until Publish. One row per changed
-- thing, so two devices never undo each other. The athlete can't read this table; who may change
-- the athlete's nutrition (nutri_can_change, 0029) can.
--
-- SAFE + ADDITIVE: one new table. No existing table, function, policy or row changes when this
-- runs. Safe to run twice. Run after 0031.
-- ---------------------------------------------------------------------------

begin;

create table if not exists nutri_drafts (
  user_id    uuid not null references auth.users on delete cascade,
  item       text not null check (item ~ '^(plan:[0-9a-f-]{36}|meal:[0-9a-f-]{36}|guide:(rpe|hydration|food|supplements|checkin)|checkin_on)$'),
  data       jsonb not null check (length(data::text) < 400000),
  author     uuid not null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (user_id, item)
);

alter table nutri_drafts enable row level security;
drop policy if exists nutri_drafts_read on nutri_drafts;
create policy nutri_drafts_read on nutri_drafts for select using (nutri_can_change(user_id));
drop policy if exists nutri_drafts_ins on nutri_drafts;
create policy nutri_drafts_ins on nutri_drafts for insert with check (nutri_can_change(user_id));
drop policy if exists nutri_drafts_upd on nutri_drafts;
create policy nutri_drafts_upd on nutri_drafts for update using (nutri_can_change(user_id)) with check (nutri_can_change(user_id));
-- Published or thrown away: only ever a draft, never what the athlete has.
drop policy if exists nutri_drafts_del on nutri_drafts;
create policy nutri_drafts_del on nutri_drafts for delete using (nutri_can_change(user_id));

revoke all on nutri_drafts from anon;
grant select, insert, update, delete on nutri_drafts to authenticated;

commit;

notify pgrst, 'reload schema';

select 'nutri_drafts' as made, count(*) as drafts from nutri_drafts;
