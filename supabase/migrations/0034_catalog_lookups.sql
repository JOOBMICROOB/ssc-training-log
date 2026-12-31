-- 0034_catalog_lookups.sql
-- ---------------------------------------------------------------------------
-- A scanned barcode that isn't in the big product list is looked up at Open Food Facts by the app.
-- What it finds is saved in the list by itself, so the next one who scans it has it at once.
--
-- An athlete can only ADD a product with a barcode that nobody has yet: never change, hide or tick one that is there.
-- It is marked (hash = 'looked-up', never verified), so the app says that nobody checked it. At most 60 a day per person.
--
-- SAFE + ADDITIVE: one new table (who added what, readable by nobody) and two new functions. No existing table, function,
-- policy or row changes when this runs. Safe to run twice. Run after 0033.
-- ---------------------------------------------------------------------------

begin;

create table if not exists nutri_catalog_added (
  id  uuid primary key references nutri_catalog(id) on delete cascade,
  by  uuid references auth.users(id) on delete set null,
  at  timestamptz not null default now()
);
create index if not exists nutri_catalog_added_by on nutri_catalog_added (by, at desc);
create index if not exists nutri_catalog_added_at on nutri_catalog_added (at desc);
alter table nutri_catalog_added enable row level security;
revoke all on nutri_catalog_added from anon, authenticated;

-- True when the product is in the list now because of this call.
create or replace function nutri_catalog_learn(code text, product jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare s int := 0; i int; pid uuid; r nutri_catalog; n int;
begin
  if not nutri_catalog_may() then raise exception 'not allowed'; end if;
  if code is null or code !~ '^([0-9]{8}|[0-9]{13})$' then raise exception 'not a barcode'; end if;
  for i in 1 .. length(code) - 1 loop s := s + substr(code, length(code) - i, 1)::int * (case when i % 2 = 1 then 3 else 1 end); end loop;
  if (10 - s % 10) % 10 <> right(code, 1)::int then raise exception 'not a barcode'; end if;
  if jsonb_typeof(product) is distinct from 'object' then raise exception 'no product'; end if;
  if nutri_catalog_ours(array[code]) or exists (select 1 from nutri_catalog c where not c.gone and c.codes @> array[code]) then return false; end if;
  if (select count(*) from nutri_catalog_added a where a.by = auth.uid() and a.at > now() - interval '1 day') >= 60 then return false; end if;

  r := jsonb_populate_record(null::nutri_catalog, product);
  if coalesce(r.protein, -1) + coalesce(r.carbs, -1) + coalesce(r.fat, -1) not between 0 and 105 then raise exception 'values can''t be right'; end if;
  pid := ('ca7a1090-0000-4000-8000-' || lpad(to_hex(code::bigint), 12, '0'))::uuid; -- the same id as the sheet gives it
  -- Everything that says something about trust is filled in here, never taken from the phone.
  insert into nutri_catalog (id, name, brand, codes, category, unit, serving_size, serving_label, kcal, protein, carbs, fat, sat_fat, sugars, fiber, salt, verified, gone, hash, search)
  values (pid, btrim(r.name), coalesce(r.brand, ''), array[code], coalesce(r.category, ''), coalesce(r.unit, 'g'), r.serving_size, coalesce(r.serving_label, ''),
          r.kcal, r.protein, r.carbs, r.fat, r.sat_fat, r.sugars, r.fiber, r.salt, false, false, 'looked-up',
          left(btrim(regexp_replace(lower(coalesce(r.search, r.name)), '[^a-z0-9]+', ' ', 'g')), 300))
  on conflict (id) do nothing; -- it was in the sheet once and was taken out: it stays out
  get diagnostics n = row_count;
  if n = 0 then return false; end if;
  insert into nutri_catalog_added (id, by) values (pid, auth.uid()) on conflict (id) do nothing;
  return true;
end;
$$;

-- What came in by scanning, the newest first, for the nutrition coaches. Not who scanned it.
create or replace function nutri_catalog_recent() returns setof nutri_catalog
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is_nutrition_coach() then raise exception 'not allowed'; end if;
  return query select c.* from nutri_catalog_added a join nutri_catalog c on c.id = a.id
    where not c.gone and c.hash = 'looked-up' and not nutri_catalog_ours(c.codes) order by a.at desc limit 100;
end;
$$;

revoke execute on function nutri_catalog_learn(text, jsonb), nutri_catalog_recent() from public, anon;
grant execute on function nutri_catalog_learn(text, jsonb), nutri_catalog_recent() to authenticated;

commit;

notify pgrst, 'reload schema';

select 'nutri_catalog_added' as made, count(*) as products from nutri_catalog_added;
