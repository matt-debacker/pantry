-- "Used some" check: use_some takes an amount off a batch and spills into the
-- product's other batches, soonest expiring first, converting units.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

insert into auth.users values
  ('ffffffff-0000-0000-0000-000000000006'),
  ('99999999-0000-0000-0000-000000000009');

create or replace function pg_temp.flour()
returns text language sql as $$
  select string_agg(b.quantity::float8 || ' ' || b.unit, ', '
                    order by b.expiry_date nulls last, b.unit)
  from batches b join products p on p.id = b.product_id where p.name = 'Flour';
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- F stocks flour in four batches ----------------------------------------------
set role authenticated;
set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';

select id as f_household from create_household('Fields') \gset
insert into products (name, category) values ('Flour', 'dry_goods'), ('Sugar', 'dry_goods');
insert into batches (product_id, quantity, unit, location, expiry_date)
  select p.id, b.quantity, b.unit, 'pantry', b.expiry_date::date
  from products p,
    (values (1, 'kg', '2030-06-01'), (500, 'g', '2030-01-01'), (2, 'cans', '2029-01-01'),
            (1, 'kg', null)) as b (quantity, unit, expiry_date)
  where p.name = 'Flour';
insert into batches (product_id, quantity, unit, location)
  select id, 1, 'kg', 'pantry' from products where name = 'Sugar';


select b.id as june from batches b where b.expiry_date = '2030-06-01' \gset

-- Enough in the chosen batch: only it changes.
select use_some(:'june', 0.25);
do $$ begin
  assert pg_temp.flour() = '2 cans, 500 g, 0.75 kg, 1 kg', format('takes from the chosen batch, got %s', pg_temp.flour());
end $$;

-- Spill-over: the June batch empties, then the 500 g (soonest) batch, then the
-- undated batch. The cans don't convert and are left alone.
select use_some(:'june', 1.5);
do $$ begin
  assert pg_temp.flour() = '2 cans, 0.75 kg', format('spills soonest first, got %s', pg_temp.flour());
  assert (select quantity from batches b join products p on p.id = b.product_id where p.name = 'Sugar') = 1,
    'other products are untouched';
end $$;

select pg_temp.expect_error(format('select use_some(%L, 0)', :'june'), 'above 0');
select pg_temp.expect_error(format('select use_some(%L, 1)', :'june'), 'no longer in the inventory');

-- More than is in stock empties everything it can reach.
select b.id as undated from batches b join products p on p.id = b.product_id
  where p.name = 'Flour' and b.unit = 'kg' and b.expiry_date is null \gset
select use_some(:'undated', 10);
do $$ begin
  assert pg_temp.flour() = '2 cans', format('empties what converts, got %s', pg_temp.flour());
end $$;

-- Cups to ml to L: the exact leftover carries across inexact conversions.
set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';
insert into products (name, category) values ('Milk', 'dairy');
insert into batches (product_id, quantity, unit, location, expiry_date)
  select p.id, b.quantity, b.unit, 'fridge', b.expiry_date::date
  from products p,
    (values (1, 'cups', '2030-01-01'), (100, 'ml', '2030-01-02'), (1, 'L', '2030-01-03'))
      as b (quantity, unit, expiry_date)
  where p.name = 'Milk';
select b.id as cup from batches b where b.unit = 'cups' \gset
select use_some(:'cup', 2);
do $$ begin
  assert (select string_agg(quantity::float8 || ' ' || unit, ', ') from batches b
          join products p on p.id = b.product_id where p.name = 'Milk') = '0.863 L',
    '2 cups takes 236.588 ml, then 100 ml, then 136.588 ml';
end $$;

-- Someone outside the household can't touch F's batches ----------------------
reset role;
select b.id as cans from batches b join products p on p.id = b.product_id
  where p.name = 'Flour' and b.unit = 'cans' \gset
set role authenticated;
set request.jwt.claim.sub = '99999999-0000-0000-0000-000000000009';
select id as elsewhere from create_household('Elsewhere') \gset
select pg_temp.expect_error(format('select use_some(%L, 1)', :'cans'), 'no longer in the inventory');

set request.jwt.claim.sub = 'ffffffff-0000-0000-0000-000000000006';
do $$ begin
  assert pg_temp.flour() = '2 cans', 'other households cannot use F''s stock';
end $$;

set role anon;
select pg_temp.expect_error(format('select use_some(%L, 1)', :'cans'), 'permission denied');
reset role;

\echo All "Used some" checks passed.
