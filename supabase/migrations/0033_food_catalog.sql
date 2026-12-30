-- 0033_food_catalog.sql
-- ---------------------------------------------------------------------------
-- The big product list (about 100,000 products, one row per product with all its barcodes).
-- It never goes to a phone as a whole: a phone asks for one barcode, or for the 25 best hits of
-- a search. Our own products (nutri_foods) stay what they are and always win: a product that is
-- in there too is not shown from this list. Only a nutrition coach fills it, from the sheet.
--
-- SAFE + ADDITIVE: one new table and a few functions. No existing table, function, policy or row
-- changes when this runs. Safe to run twice. Run after 0032.
-- ---------------------------------------------------------------------------

begin;

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions; -- searching inside words ("kwark" in "roomkwark")

create table if not exists nutri_catalog (
  id            uuid primary key,             -- made from the main barcode, so the same product keeps its id
  name          text not null check (length(name) between 1 and 160),
  brand         text not null default '' check (length(brand) <= 120),
  codes         text[] not null check (cardinality(codes) between 1 and 1000),
  category      text not null default '' check (length(category) <= 60),
  unit          text not null default 'g' check (unit in ('g', 'ml')),
  serving_size  real check (serving_size is null or serving_size between 0.1 and 10000),
  serving_label text not null default '' check (length(serving_label) <= 40),
  kcal          real not null check (kcal between 0 and 950),
  protein       real not null check (protein between 0 and 100),
  carbs         real not null check (carbs between 0 and 100),
  fat           real not null check (fat between 0 and 100),
  sat_fat       real check (sat_fat between 0 and 100),
  sugars        real check (sugars between 0 and 100),
  fiber         real check (fiber between 0 and 100),
  salt          real check (salt between 0 and 100),
  verified      boolean not null default false, -- held next to the label, as the sheet says
  gone          boolean not null default false, -- no longer in the sheet: not found any more, but a favourite still opens
  hash          text not null,                -- what the row looked like: only what changed is sent again
  search        text not null,                -- name and brand, lower case, without accents
  updated_at    timestamptz not null default now()
);
do $$
declare s text;
begin
  select n.nspname into s from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm';
  execute format('create index if not exists nutri_catalog_search on nutri_catalog using gin (search %I.gin_trgm_ops) where not gone', s);
end $$;
create index if not exists nutri_catalog_codes on nutri_catalog using gin (codes) where not gone;

-- Nobody reads or writes the table itself, only through the functions below.
alter table nutri_catalog enable row level security;
revoke all on nutri_catalog from anon, authenticated;

create or replace function nutri_catalog_may() returns boolean
language sql stable security definer set search_path = public as $$ select nutri_enabled() or app_is_nutrition_coach() $$;

-- Our own database has it already (any of its barcodes): then ours counts.
create or replace function nutri_catalog_ours(c text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from nutri_foods f where f.owner is null and not f.archived and (f.barcode = any(c) or f.other_barcodes && c));
$$;

-- words = [["kwark","quark"],["mager"]]: every part has to be there, in one of its spellings.
create or replace function nutri_catalog_find(words jsonb) returns setof nutri_catalog
language plpgsql stable security definer set search_path = public as $$
declare cond text := ''; part jsonb; w text; alt text; first text; n int := 0;
begin
  if not nutri_catalog_may() then raise exception 'not allowed'; end if;
  if jsonb_typeof(words) is distinct from 'array' then return; end if;
  for part in select x from jsonb_array_elements(words) x limit 6 loop
    if jsonb_typeof(part) <> 'array' then continue; end if;
    alt := '';
    for w in select y from jsonb_array_elements_text(part) y limit 8 loop
      w := regexp_replace(lower(w), '[^a-z0-9 ]', '', 'g');
      if length(w) < 2 then continue; end if;
      first := coalesce(first, w);
      alt := alt || case when alt = '' then '' else ' or ' end || format('c.search like %L', '%' || w || '%');
      n := greatest(n, length(w));
    end loop;
    if alt <> '' then cond := cond || ' and (' || alt || ')'; end if;
  end loop;
  if n < 3 then return; end if; -- too short to say anything
  return query execute format(
    'select t.* from (select c.* from nutri_catalog c where not c.gone%s
       order by (case when c.search = %L then 60 when c.search like %L then 40 when c.search like %L then 20 else 0 end)
                + (case when c.verified then 12 else 0 end) + least(cardinality(c.codes), 30) - length(c.search) / 8.0 desc, c.name, c.id limit 40) t
     where not nutri_catalog_ours(t.codes) limit 25', cond, first, first || ' %', '% ' || first || ' %');
end;
$$;

create or replace function nutri_catalog_scan(code text) returns setof nutri_catalog
language plpgsql stable security definer set search_path = public as $$
begin
  if not nutri_catalog_may() then raise exception 'not allowed'; end if;
  return query select c.* from nutri_catalog c where not c.gone and c.codes @> array[code] order by cardinality(c.codes) desc limit 1;
end;
$$;

-- Favourites picked on another phone.
create or replace function nutri_catalog_get(ids jsonb) returns setof nutri_catalog
language plpgsql stable security definer set search_path = public as $$
begin
  if not nutri_catalog_may() then raise exception 'not allowed'; end if;
  return query select c.* from nutri_catalog c where c.id in (select x::uuid from jsonb_array_elements_text(ids) x limit 100);
end;
$$;

-- What is there now, small enough for one answer: { id: hash }.
create or replace function nutri_catalog_index() returns jsonb
language plpgsql stable security definer set search_path = public set statement_timeout = '60s' as $$
begin
  if not app_is_nutrition_coach() then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_object_agg(id, hash) from nutri_catalog where not gone), '{}'::jsonb);
end;
$$;

create or replace function nutri_catalog_put(rows jsonb) returns integer
language plpgsql security definer set search_path = public set statement_timeout = '60s' as $$
declare n int;
begin
  if not app_is_nutrition_coach() then raise exception 'not allowed'; end if;
  if jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows) > 1000 then raise exception 'too many products at once'; end if;
  insert into nutri_catalog (id, name, brand, codes, category, unit, serving_size, serving_label, kcal, protein, carbs, fat, sat_fat, sugars, fiber, salt, verified, hash, search)
  select r.id, r.name, coalesce(r.brand, ''), r.codes, coalesce(r.category, ''), coalesce(r.unit, 'g'), r.serving_size, coalesce(r.serving_label, ''),
         r.kcal, r.protein, r.carbs, r.fat, r.sat_fat, r.sugars, r.fiber, r.salt, coalesce(r.verified, false), r.hash, r.search
  from jsonb_populate_recordset(null::nutri_catalog, rows) r
  on conflict (id) do update set name = excluded.name, brand = excluded.brand, codes = excluded.codes, category = excluded.category, unit = excluded.unit,
    serving_size = excluded.serving_size, serving_label = excluded.serving_label, kcal = excluded.kcal, protein = excluded.protein, carbs = excluded.carbs, fat = excluded.fat,
    sat_fat = excluded.sat_fat, sugars = excluded.sugars, fiber = excluded.fiber, salt = excluded.salt, verified = excluded.verified, gone = false, hash = excluded.hash,
    search = excluded.search, updated_at = now();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- No longer in the sheet. Never deleted: what is in a diary or a favourite stays right.
create or replace function nutri_catalog_drop(ids jsonb) returns integer
language plpgsql security definer set search_path = public set statement_timeout = '60s' as $$
declare n int;
begin
  if not app_is_nutrition_coach() then raise exception 'not allowed'; end if;
  update nutri_catalog set gone = true, updated_at = now() where not gone and id in (select x::uuid from jsonb_array_elements_text(ids) x);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function nutri_catalog_may(), nutri_catalog_ours(text[]), nutri_catalog_find(jsonb), nutri_catalog_scan(text), nutri_catalog_get(jsonb), nutri_catalog_index(), nutri_catalog_put(jsonb), nutri_catalog_drop(jsonb) from public, anon;
grant execute on function nutri_catalog_find(jsonb), nutri_catalog_scan(text), nutri_catalog_get(jsonb), nutri_catalog_index(), nutri_catalog_put(jsonb), nutri_catalog_drop(jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';

select 'nutri_catalog' as made, count(*) as products from nutri_catalog;
