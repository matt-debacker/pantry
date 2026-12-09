-- Units check (issue #38): the added units can stock a batch, recipe-only
-- units still can't, and dozen converts to count in use_some.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

do $$ begin
  assert (select count(*) from units where label_one is null) = 0, 'every unit has a singular label';
  assert (select for_inventory from units where code = 'oz'), 'oz is an inventory unit';
  assert (select for_inventory from units where code = 'lb'), 'lb is an inventory unit';
  assert not (select for_inventory from units where code = 'tbsp'), 'tbsp stays recipe-only';
  assert (select label_one from units where code = 'cans') = 'can', 'cans has a singular label';
end $$;

insert into auth.users values ('ffffffff-0000-0000-0000-000000000007');

set role authenticated;
set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000007';
select id as household from create_household('Units') \gset

insert into products (name, category) values ('Tea', 'beverages'), ('Eggs', 'dairy');
insert into batches (product_id, quantity, unit, location)
  select id, 20, 'bags', 'pantry' from products where name = 'Tea';
select id as tea from products where name = 'Tea' \gset
select pg_temp.expect_error(
  format('insert into batches (product_id, quantity, unit, location) values (%L, 1, %L, %L)',
         :'tea', 'tsp', 'pantry'),
  'not an inventory unit');

-- 1 dozen and 6 loose: using 9 empties the loose batch, then takes 3 from the dozen.
insert into batches (product_id, quantity, unit, location, expiry_date)
  select p.id, b.quantity, b.unit, 'fridge', b.expiry_date::date
  from products p,
    (values (1, 'dozen', '2030-01-01'), (6, 'count', '2030-01-02')) as b (quantity, unit, expiry_date)
  where p.name = 'Eggs';
select b.id as loose from batches b where b.unit = 'count' \gset
select use_some(:'loose', 9);
do $$ begin
  assert (select string_agg(quantity::float8 || ' ' || unit, ', ') from batches b
          join products p on p.id = b.product_id where p.name = 'Eggs') = '0.75 dozen',
    'count spills into dozen at 12 a dozen';
end $$;

reset role;

\echo All units checks passed.
