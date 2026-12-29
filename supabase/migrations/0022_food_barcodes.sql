-- One product, many barcodes: a can, a large bottle and a Christmas edition of the same
-- drink are one product. `barcode` stays the main one, `other_barcodes` holds the rest.
-- Only adds; safe to run twice. Run after 0021.
create or replace function nutri_valid_eans(codes text[]) returns boolean
language sql immutable as $$
  select coalesce(bool_and(coalesce(nutri_valid_ean(c), false)), true) from unnest(codes) c;
$$;
alter table nutri_foods add column if not exists other_barcodes text[] not null default '{}'
  check (cardinality(other_barcodes) <= 500 and nutri_valid_eans(other_barcodes));
