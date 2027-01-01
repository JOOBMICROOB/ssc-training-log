-- 0035_food_reports.sql
-- ---------------------------------------------------------------------------
-- "Values not right?": an athlete reports a product and says what the label says.
-- A report changes nothing by itself. A nutrition coach sees it under Food database,
-- Reported, and decides. One open report per person per product: sending again
-- replaces their own. Who sent it is only told to a coach who may see that athlete.
--
-- SAFE + ADDITIVE: one new table and three functions. No existing table, column,
-- policy or row changes when this runs. Safe to run twice. Run after 0034.
-- ---------------------------------------------------------------------------

begin;

create table if not exists nutri_reports (
  id       uuid primary key default gen_random_uuid(),
  food_id  uuid not null,                     -- a product of ours or of the big list
  user_id  uuid not null references auth.users(id) on delete cascade,
  name     text not null, brand text not null default '', unit text not null,
  was      jsonb not null,                    -- what the product had at that moment
  val      jsonb not null,                    -- what it should be: only what differs
  note     text not null default '' check (length(note) <= 500),
  at       timestamptz not null default now(),
  done_at  timestamptz, done_by uuid references auth.users(id) on delete set null,
  outcome  text check (outcome in ('changed', 'right'))
);
create unique index if not exists nutri_reports_one on nutri_reports (food_id, user_id) where done_at is null;
create index if not exists nutri_reports_by on nutri_reports (user_id, at desc);
alter table nutri_reports enable row level security;
revoke all on nutri_reports from anon, authenticated; -- only through the functions below

create or replace function nutri_report_food(food uuid, val jsonb, note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare p jsonb; c nutri_catalog%rowtype; own nutri_foods%rowtype; k text; v jsonb; clean jsonb := '{}'; was jsonb := '{}'; words text := left(btrim(coalesce(note, '')), 500);
begin
  if not nutri_catalog_may() then raise exception 'not allowed'; end if;
  if jsonb_typeof(val) is distinct from 'object' then raise exception 'no values'; end if;
  if (select count(*) from nutri_reports r where r.user_id = auth.uid() and r.at > now() - interval '1 day') >= 30 then raise exception 'too many reports today'; end if;

  select * into own from nutri_foods f where f.id = food and f.owner is null;
  if not found then
    select * into c from nutri_catalog x where x.id = food and not x.gone;
    if not found then raise exception 'unknown product'; end if;
    -- A coach made it ours since: then the report is about that one.
    select * into own from nutri_foods f where f.owner is null and not f.archived and (f.barcode = any(c.codes) or f.other_barcodes && c.codes) limit 1;
  end if;
  p := case when own.id is not null then to_jsonb(own) else to_jsonb(c) end;

  foreach k in array array['kcal','protein','carbs','fat','sat_fat','sugars','fiber','salt'] loop
    was := was || jsonb_build_object(k, p -> k);
    v := val -> k;
    if v is null or jsonb_typeof(v) = 'null' then continue; end if;
    if jsonb_typeof(v) <> 'number' then raise exception 'not a number'; end if;
    if (v #>> '{}')::numeric not between 0 and (case when k = 'kcal' then 950 else 100 end) then raise exception 'values can''t be right'; end if;
    if (p ->> k) is null or abs((p ->> k)::numeric - (v #>> '{}')::numeric) >= 0.005 then clean := clean || jsonb_build_object(k, v); end if;
  end loop;
  if clean = '{}'::jsonb and words = '' then raise exception 'nothing to report'; end if;
  if coalesce((clean ->> 'protein')::numeric, (p ->> 'protein')::numeric) + coalesce((clean ->> 'carbs')::numeric, (p ->> 'carbs')::numeric) + coalesce((clean ->> 'fat')::numeric, (p ->> 'fat')::numeric) > 105 then raise exception 'values can''t be right'; end if;

  insert into nutri_reports (food_id, user_id, name, brand, unit, was, val, note)
  values ((p ->> 'id')::uuid, auth.uid(), p ->> 'name', coalesce(p ->> 'brand', ''), p ->> 'unit', was, clean, words)
  on conflict (food_id, user_id) where done_at is null
  do update set was = excluded.was, val = excluded.val, note = excluded.note, name = excluded.name, brand = excluded.brand, at = now();
end;
$$;

-- What waits for a coach, the oldest first.
create or replace function nutri_reports_open() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is_nutrition_coach() then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_agg(x.r order by x.at) from (
    select r.at, jsonb_build_object('id', r.id, 'food_id', r.food_id, 'who', case when nutri_can_coach(r.user_id) then r.user_id end,
      'name', r.name, 'brand', r.brand, 'unit', r.unit, 'was', r.was, 'val', r.val, 'note', r.note, 'at', r.at,
      'big', (select to_jsonb(c) - 'search' from nutri_catalog c where c.id = r.food_id)) as r
    from nutri_reports r where r.done_at is null order by r.at limit 200) x), '[]'::jsonb);
end;
$$;

-- Every open report of one product is settled at once.
create or replace function nutri_report_done(food uuid, how text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not app_is_nutrition_coach() then raise exception 'not allowed'; end if;
  if how is null or how not in ('changed', 'right') then raise exception 'unknown answer'; end if;
  update nutri_reports set done_at = now(), done_by = auth.uid(), outcome = how where food_id = food and done_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function nutri_report_food(uuid, jsonb, text), nutri_reports_open(), nutri_report_done(uuid, text) from public, anon;
grant execute on function nutri_report_food(uuid, jsonb, text), nutri_reports_open(), nutri_report_done(uuid, text) to authenticated;

commit;

notify pgrst, 'reload schema';

select 'nutri_reports' as made, count(*) as reports from nutri_reports;
