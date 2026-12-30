-- 0031_verify_food.sql
-- ---------------------------------------------------------------------------
-- "Save and Verify": a product an athlete typed in becomes a product of our own database.
-- It stays the same row with the same id, so it is never there twice and the diary lines
-- that point at it keep pointing at it. Only a nutrition coach who can see this athlete's
-- nutrition may do it. What was already logged keeps its own copy of the values.
--
-- SAFE + ADDITIVE: one new function. No table, column, policy or row changes when this runs.
-- Safe to run twice. Run after 0030.
-- ---------------------------------------------------------------------------

begin;

create or replace function nutri_verify_food(target uuid, val jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare f nutri_foods%rowtype; n nutri_foods%rowtype;
begin
  select * into f from nutri_foods where id = target for update;
  if not found then raise exception 'unknown product'; end if;
  if not app_is_nutrition_coach() then raise exception 'not allowed to change this product'; end if;
  if f.owner is null then raise exception 'this product is already in the database'; end if;
  if not nutri_can_coach(f.owner) then raise exception 'not allowed to change this product'; end if;
  if jsonb_typeof(val) is distinct from 'object' then raise exception 'unknown product'; end if;
  n := jsonb_populate_record(f, val - 'id' - 'owner' - 'created_by' - 'created_at' - 'updated_at' - 'search');
  update nutri_foods set
    owner = null, archived = false, is_test = false,
    name = n.name, brand = n.brand, barcode = n.barcode, other_barcodes = n.other_barcodes, category = n.category, image = n.image,
    unit = n.unit, package_size = n.package_size, package_label = n.package_label, serving_size = n.serving_size, serving_label = n.serving_label,
    kcal = n.kcal, protein = n.protein, carbs = n.carbs, fat = n.fat, sat_fat = n.sat_fat, sugars = n.sugars, fiber = n.fiber, salt = n.salt,
    micros = n.micros, source = n.source,
    client_at = greatest(f.client_at + 1, (extract(epoch from clock_timestamp()) * 1000)::bigint)
  where id = target;
end;
$$;
revoke execute on function nutri_verify_food(uuid, jsonb) from public;
grant execute on function nutri_verify_food(uuid, jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';
