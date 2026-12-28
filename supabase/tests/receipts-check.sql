-- Receipts check (issue #96): add_receipt adds everything or nothing, finds the products it
-- already knows, remembers receipt lines, and stays inside its household.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('c1c1c1c1-0000-0000-0000-0000000000c1'),
  ('c2c2c2c2-0000-0000-0000-0000000000c2');
insert into products (name, category, household_id) values ('Olive oil', 'condiments', null);

create or replace function pg_temp.stock()
returns text language sql as $$
  select coalesce(string_agg(p.name || ' ' || b.quantity::float8 || ' ' || b.unit || ' ' || b.location
                             || ' ' || coalesce(b.expiry_date::text, '-'), ', '
                             order by p.name, b.quantity), 'none')
  from batches b join products p on p.id = b.product_id;
$$;
create or replace function pg_temp.item(name text, category text, receipt_keys text[] default '{}')
returns jsonb language sql as $$
  select jsonb_build_object('name', name, 'category', category, 'quantity', 2, 'unit', 'L',
    'location', 'fridge', 'expiry_date', '2030-01-01', 'receipt_keys', receipt_keys);
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role anon;
select pg_temp.expect_error($q$select add_receipt('[]')$q$, 'permission denied');

set role authenticated;
set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
select pg_temp.expect_error($q$select add_receipt('[]')$q$, 'not in a household');
select create_household('C1 home');
insert into products (name, category) values ('Whole milk', 'other');
insert into shopping_list_items (name) values ('milk'), ('Eggs');

-- A known product in any case, a new one listed twice, and a shared one.
select add_receipt(
  jsonb_build_array(
    pg_temp.item(' whole MILK ', 'dairy', array['  WHL  MLK 2L ', 'whl mlk 2l', ' ']),
    pg_temp.item('Kefir', 'dairy', array['kfr']),
    pg_temp.item('kefir', 'dairy') || '{"quantity": 1, "expiry_date": null}',
    pg_temp.item('Olive oil', 'dairy', array['olv oil'])),
  array(select id from shopping_list_items where name = 'milk') || gen_random_uuid());
do $$ begin
  assert pg_temp.stock() = 'Kefir 1 L fridge -, Kefir 2 L fridge 2030-01-01, '
    'Olive oil 2 L fridge 2030-01-01, Whole milk 2 L fridge 2030-01-01',
    format('one batch per item, got %s', pg_temp.stock());
  assert (select count(*) from products where household_id is not null) = 2, 'one Kefir, no copies';
  assert (select category from products where name = 'Whole milk') = 'dairy', 'takes the category';
  assert (select category from products where name = 'Olive oil') = 'condiments', 'shared stays';
  assert (select array_agg(m.receipt_key || '=' || p.name order by m.receipt_key)
          from receipt_matches m join products p on p.id = m.product_id)
    = array['kfr=Kefir', 'olv oil=Olive oil', 'whl mlk 2l=Whole milk'], 'lines are remembered';
  assert (select array_agg(name) from shopping_list_items) = array['Eggs'], 'milk is off the list';
end $$;

-- A line fixed on a later receipt points at the new product.
select add_receipt(jsonb_build_array(pg_temp.item('Yoghurt', 'dairy', array['kfr'])));
do $$ begin
  assert (select p.name from receipt_matches m join products p on p.id = m.product_id
          where m.receipt_key = 'kfr') = 'Yoghurt', 'the fix wins';
end $$;

-- One bad item undoes the good one before it, its product and the shopping list too.
select pg_temp.expect_error(
  format($q$select add_receipt(%L, array(select id from shopping_list_items))$q$,
    jsonb_build_array(pg_temp.item('Jam', 'condiments', array['jam']), change)), expected)
from (values
  (pg_temp.item('  ', 'dairy'), 'Enter a name'),
  (pg_temp.item('Ham', 'dairy') || '{"quantity": 0}', 'above 0 for Ham'),
  (pg_temp.item('Ham', 'nonsense'), 'foreign key'),
  (pg_temp.item('Ham', null), 'Choose a category for Ham'),
  (pg_temp.item('Ham', 'dairy') || '{"unit": "tbsp"}', 'not an inventory unit')
) as bad (change, expected);
select pg_temp.expect_error($q$select add_receipt('[]')$q$, 'Nothing to add');
select pg_temp.expect_error(
  format('select add_receipt(%L)', jsonb_agg(pg_temp.item('Jam', 'condiments'))), 'at most 200')
from generate_series(1, 201);
do $$ begin
  assert not exists (select 1 from products where name in ('Jam', 'Ham')), 'nothing half added';
  assert not exists (select 1 from receipt_matches where receipt_key = 'jam'), 'nothing remembered';
  assert (select count(*) from shopping_list_items) = 1, 'the list is as it was';
end $$;

select id as c1_home from households \gset
select id as c1_eggs from shopping_list_items \gset
select id as c1_milk from products where name = 'Whole milk' \gset

-- Another household sees none of it and can't reach in.
set request.jwt.claim.sub = 'c2c2c2c2-0000-0000-0000-0000000000c2';
select create_household('C2 home');
do $$ begin assert (select count(*) from receipt_matches) = 0, 'C2 sees no matches'; end $$;
select pg_temp.expect_no_rows('delete from receipt_matches');
select pg_temp.expect_error(
  format($q$insert into receipt_matches (receipt_key, product_id) values ('x', %L)$q$, :'c1_milk'),
  'not available');
select pg_temp.expect_error(
  format($q$insert into receipt_matches (household_id, receipt_key, product_id)
            select %L, 'x', id from products where name = 'Olive oil'$q$, :'c1_home'),
  'row-level security');
select add_receipt(jsonb_build_array(pg_temp.item('Whole milk', 'dairy')), array[:'c1_eggs'::uuid]);
do $$ begin assert (select count(*) from products where household_id is not null) = 1, 'its own milk'; end $$;

set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
do $$ begin
  assert (select array_agg(name) from shopping_list_items) = array['Eggs'], 'C1 keeps its list';
  assert (select count(*) from receipt_matches) = 3, 'C1 keeps its matches';
end $$;

reset role;
rollback;
\echo receipts-check passed
