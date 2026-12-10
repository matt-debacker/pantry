-- Ingredient matches check (issue #12): remembered matches stay inside their
-- household, and cook_recipe logs the cook, remembers matches and takes the
-- ingredients out of stock soonest expiring first.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

-- Runs in a transaction that is rolled back, so later checks start from empty tables.
begin;

insert into auth.users values
  ('aaaaaaaa-0000-0000-0000-0000000000a1'),
  ('bbbbbbbb-0000-0000-0000-0000000000b2');

create or replace function pg_temp.stock(product text)
returns text language sql as $$
  select coalesce(string_agg(b.quantity::float8 || ' ' || b.unit, ', '
                             order by b.expiry_date nulls last, b.unit), 'none')
  from batches b join products p on p.id = b.product_id where p.name = product;
$$;
create or replace function pg_temp.pid(product text)
returns uuid language sql as $$ select id from products where name = product $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- A has a household with flour, tea (a box holds 20 bags), eggs and a recipe ---
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000000a1';
select id as a_household from create_household('Alphas') \gset
insert into products (name, category, pack_unit, pack_contents_amount, pack_contents_unit)
  values ('Flour', 'dry_goods', null, null, null), ('Tea', 'beverages', 'boxes', 20, 'bags'),
         ('Eggs', 'dairy', null, null, null);
insert into batches (product_id, quantity, unit, location, expiry_date)
  select pg_temp.pid(b.product), b.quantity, b.unit, 'pantry', b.expiry_date::date
  from (values ('Flour', 1, 'kg', '2030-06-01'), ('Flour', 500, 'g', '2030-01-01'),
               ('Flour', 2, 'cans', '2029-01-01'), ('Flour', 1, 'kg', null),
               ('Tea', 5, 'bags', '2030-01-01'), ('Tea', 2, 'boxes', '2030-02-01'),
               ('Eggs', 6, 'count', '2030-01-01'))
       as b (product, quantity, unit, expiry_date);
select save_recipe(null, 'Cake', '{"Bake"}', '[{"name": "flour", "amount": 600, "unit": "g"}]') as cake \gset

-- Remembered matches: row-level security ----------------------------------------
insert into ingredient_matches (ingredient_key, product_id) values ('plain flour', pg_temp.pid('Flour'));
do $$ begin
  assert (select household_id from ingredient_matches) = current_household_id(), 'a match takes the household';
end $$;
select pg_temp.expect_error(
  $q$insert into ingredient_matches (ingredient_key, product_id) values ('', pg_temp.pid('Flour'))$q$,
  'check constraint');
select pg_temp.expect_error(
  $q$insert into ingredient_matches (ingredient_key, product_id) values ('plain flour', pg_temp.pid('Eggs'))$q$,
  'duplicate key');

select pg_temp.pid('Flour') as a_flour \gset

set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-0000000000b2';
select id as b_household from create_household('Betas') \gset
insert into products (name, category) values ('Beans', 'dry_goods');
insert into batches (product_id, quantity, unit, location) values (pg_temp.pid('Beans'), 3, 'cans', 'pantry');
select pg_temp.pid('Beans') as b_beans \gset

do $$ begin assert (select count(*) from ingredient_matches) = 0, 'B sees none of A''s matches'; end $$;
select pg_temp.expect_no_rows(format($q$update ingredient_matches set product_id = %L$q$, pg_temp.pid('Beans')));
select pg_temp.expect_no_rows('delete from ingredient_matches');
-- B can't add a match to A's household, even for a shared product.
reset role;
insert into products (name, category, household_id) values ('Salt', 'dry_goods', null);
set role authenticated;
select pg_temp.expect_error(
  format($q$insert into ingredient_matches (household_id, ingredient_key, product_id) values (%L, 'x', %L)$q$,
         :'a_household', pg_temp.pid('Salt')),
  'row-level security');
insert into ingredient_matches (ingredient_key, product_id) values ('salt', pg_temp.pid('Salt'));
do $$ begin assert (select count(*) from ingredient_matches) = 1, 'shared products can be matched'; end $$;
delete from ingredient_matches;
-- A match can't point at another household's product.
select pg_temp.expect_error(
  format($q$insert into ingredient_matches (ingredient_key, product_id) values ('flour', %L)$q$, :'a_flour'),
  'not available');

-- B can't cook or use A's things.
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, '2026-12-01', null, null, '[]')$q$, :'cake'), 'Recipe not found');

set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-0000000000a1';
do $$ begin assert (select count(*) from ingredient_matches) = 1, 'A still has just their match'; end $$;

-- Cooking --------------------------------------------------------------------------
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, '2026-12-01', 6, null, '[]')$q$, :'cake'), 'rating from 1 to 5');
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, null, null, null, '[]')$q$, :'cake'), 'Pick the date');
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, '2026-12-01', null, null, '[{"product_id": null, "ingredient_key": "x"}]')$q$, :'cake'),
  'Each use needs');
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, '2026-12-01', null, null, '[{"ingredient_key": "beans", "product_id": "%s"}]')$q$,
         :'cake', :'b_beans'),
  'not available');
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, '2026-12-01', null, null,
    '[{"ingredient_key": "flour", "product_id": "%s", "amount": 1, "unit": "bogus"}]')$q$, :'cake', pg_temp.pid('Flour')),
  'Unknown unit');
-- A valid use first, then one that fails: the first use's cook, match and stock
-- change are all undone, not just the failing use's.
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, '2026-12-01', null, null,
    '[{"ingredient_key": "sugar", "product_id": "%s", "amount": 100, "unit": "g"},
      {"ingredient_key": "flour", "product_id": "%s", "amount": 1, "unit": "bogus"}]')$q$,
    :'cake', pg_temp.pid('Flour'), pg_temp.pid('Flour')),
  'Unknown unit');
select pg_temp.expect_error(
  format($q$select cook_recipe(%L, '2026-12-01', null, null,
    '[{"ingredient_key": "sugar", "product_id": "%s", "amount": 100, "unit": "g"},
      {"ingredient_key": "beans", "product_id": "%s", "amount": 1, "unit": "g"}]')$q$,
    :'cake', pg_temp.pid('Flour'), :'b_beans'),
  'not available');
do $$ begin
  assert (select count(*) from cook_log) = 0, 'failed cooks log nothing';
  assert pg_temp.stock('Flour') = '2 cans, 500 g, 1 kg, 1 kg', 'failed cooks change no stock';
  assert (select count(*) from ingredient_matches) = 1, 'failed cooks remember no matches';
  assert not exists (select 1 from ingredient_matches where ingredient_key = 'sugar'),
    'a use before the failing one is not remembered';
end $$;

-- 600 g of flour: the 500 g batch (soonest) empties, then 100 g (0.1 kg) comes
-- off the June batch. The cans don't convert; the undated batch is untouched.
select cook_recipe(:'cake', '2026-12-01', 4, ' Lovely ',
  format('[{"ingredient_key": "  Plain  FLOUR ", "product_id": "%s", "amount": 600, "unit": "g"}]',
         pg_temp.pid('Flour'))::jsonb) as cook \gset
select set_config('check.cook', :'cook', false), set_config('check.cake', :'cake', false);
do $$ begin
  assert pg_temp.stock('Flour') = '2 cans, 0.9 kg, 1 kg', format('soonest first, got %s', pg_temp.stock('Flour'));
  assert (select count(*) from cook_log where id = current_setting('check.cook')::uuid
          and recipe_id = current_setting('check.cake')::uuid
          and cooked_on = '2026-12-01' and rating = 4 and notes = 'Lovely'
          and cooked_by = auth.uid() and household_id = current_household_id()) = 1,
    'the cook is logged like logCook does';
  assert (select count(*) from ingredient_matches where ingredient_key = 'plain flour'
          and product_id = pg_temp.pid('Flour')) = 1, 'the match is remembered, normalized';
end $$;

-- Tea in bags and boxes: 8 bags are the 5 loose bags, then 3 bags (0.15 box).
-- Eggs with no unit are counted; the second match overwrites the first.
select cook_recipe(:'cake', '2026-12-02', null, null,
  format('[{"ingredient_key": "plain flour", "product_id": "%s", "amount": 1.5, "unit": "kg"},
           {"ingredient_key": "tea", "product_id": "%s", "amount": 8, "unit": "bags"},
           {"ingredient_key": "egg", "product_id": "%s", "amount": 2}]',
         pg_temp.pid('Flour'), pg_temp.pid('Tea'), pg_temp.pid('Eggs'))::jsonb) \gset
do $$ begin
  assert pg_temp.stock('Flour') = '2 cans, 0.4 kg', format('kg off the soonest batches, got %s', pg_temp.stock('Flour'));
  assert pg_temp.stock('Tea') = '1.85 boxes', format('bags spill into boxes, got %s', pg_temp.stock('Tea'));
  assert pg_temp.stock('Eggs') = '4 count', 'no unit means count';
  assert (select count(*) from cook_log) = 2, 'two cooks logged';
end $$;

-- Using more than is in stock takes what is there, and an unconvertible unit
-- (a pinch of eggs in g) takes nothing.
select cook_recipe(:'cake', '2026-12-03', null, null,
  format('[{"ingredient_key": "egg", "product_id": "%s", "amount": 10, "unit": "count"},
           {"ingredient_key": "tea", "product_id": "%s", "amount": 5, "unit": "g"}]',
         pg_temp.pid('Eggs'), pg_temp.pid('Tea'))::jsonb) \gset
do $$ begin
  assert pg_temp.stock('Eggs') = 'none', 'running out stops quietly, emptied batches are deleted';
  assert pg_temp.stock('Tea') = '1.85 boxes', 'units that do not convert leave stock alone';
end $$;

-- A match changes to another product; a null or zero amount only remembers it.
select cook_recipe(:'cake', '2026-12-04', null, null,
  format('[{"ingredient_key": "plain flour", "product_id": "%s"},
           {"ingredient_key": "egg", "product_id": "%s", "amount": null, "unit": "count"},
           {"ingredient_key": "tea", "product_id": "%s", "amount": 0, "unit": "bags"}]',
         pg_temp.pid('Tea'), pg_temp.pid('Tea'), pg_temp.pid('Tea'))::jsonb) \gset
do $$ begin
  assert (select product_id from ingredient_matches where ingredient_key = 'plain flour') = pg_temp.pid('Tea'),
    'a second cook overwrites the match';
  assert (select count(*) from ingredient_matches where household_id = current_household_id()) = 3,
    'one match per ingredient';
  assert pg_temp.stock('Flour') = '2 cans, 0.4 kg' and pg_temp.stock('Tea') = '1.85 boxes',
    'no amount, nothing taken';
end $$;

-- Cooking without uses just logs the cook.
select cook_recipe(:'cake', '2026-12-05', null, null, null);
do $$ begin assert (select count(*) from cook_log) = 5, 'five cooks logged'; end $$;

reset role;
rollback;

\echo All ingredient matches checks passed.
