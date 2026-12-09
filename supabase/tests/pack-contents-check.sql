-- Pack contents check (issue #38): a product's pack ("1 box = 20 bags") lets
-- use_some convert between boxes and bags, for that product only.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

-- Runs in a transaction that is rolled back, so later checks start from empty tables.
begin;

do $$ begin
  assert unit_factor('kg', 'g') = 1000, 'plain units convert';
  assert unit_factor('boxes', 'bags') is null, 'no pack, no conversion';
  assert unit_factor('boxes', 'bags', 'boxes', 20, 'bags') = 20, 'a box is 20 bags';
  assert unit_factor('bags', 'boxes', 'boxes', 20, 'bags') = 0.05, 'a bag is 1/20 box';
  assert unit_factor('bags', 'kg', 'bags', 500, 'g') = 0.5, 'a 500 g bag is 0.5 kg';
  assert unit_factor('boxes', 'cans', 'boxes', 20, 'bags') is null, 'other units still do not convert';
end $$;

insert into auth.users values ('ffffffff-0000-0000-0000-000000000008');

set role authenticated;
set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000008';
select id as household from create_household('Packs') \gset

select pg_temp.expect_error(
  $$insert into products (name, category, pack_unit, pack_contents_amount, pack_contents_unit)
    values ('Half', 'other', 'boxes', 20, null)$$,
  'products_pack_contents_check');
select pg_temp.expect_error(
  $$insert into products (name, category, pack_unit, pack_contents_amount, pack_contents_unit)
    values ('Same', 'other', 'boxes', 20, 'boxes')$$,
  'products_pack_contents_check');

insert into products (name, category, pack_unit, pack_contents_amount, pack_contents_unit)
  values ('Tea', 'beverages', 'boxes', 20, 'bags'), ('Coffee', 'beverages', null, null, null);
insert into batches (product_id, quantity, unit, location, expiry_date)
  select p.id, b.quantity, b.unit, 'pantry', b.expiry_date::date
  from products p,
    (values (5, 'bags', '2030-01-01'), (2, 'boxes', '2030-02-01')) as b (quantity, unit, expiry_date)
  where p.name in ('Tea', 'Coffee');

create or replace function pg_temp.stock(product text)
returns text language sql as $$
  select string_agg(b.quantity::float8 || ' ' || b.unit, ', ' order by b.unit)
  from batches b join products p on p.id = b.product_id where p.name = product;
$$;

-- 8 bags of tea: the 5 loose bags, then 3 bags (0.15 box) from the boxes.
select b.id as tea_bags from batches b join products p on p.id = b.product_id
  where p.name = 'Tea' and b.unit = 'bags' \gset
select use_some(:'tea_bags', 8);
do $$ begin
  assert pg_temp.stock('Tea') = '1.85 boxes', format('bags spill into boxes, got %s', pg_temp.stock('Tea'));
end $$;

-- Coffee has no pack, so its boxes are left alone.
select b.id as coffee_bags from batches b join products p on p.id = b.product_id
  where p.name = 'Coffee' and b.unit = 'bags' \gset
select use_some(:'coffee_bags', 8);
do $$ begin
  assert pg_temp.stock('Coffee') = '2 boxes', format('no pack, no spill, got %s', pg_temp.stock('Coffee'));
end $$;

reset role;
rollback;

\echo All pack contents checks passed.
