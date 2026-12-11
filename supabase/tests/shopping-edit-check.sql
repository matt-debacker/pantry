-- Shopping list edit check: edit_shopping_items changes several rows together,
-- all or nothing, and only in the caller's household.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('eeeeeeee-0000-0000-0000-00000000000e'),
  ('abababab-0000-0000-0000-0000000000ab');

set role authenticated;

-- B has one list item ---------------------------------------------------------------
set request.jwt.claim.sub = 'abababab-0000-0000-0000-0000000000ab';
select id as b_household from create_household('Bakers') \gset
insert into shopping_list_items (name) values ('jam') returning id as b_jam \gset

-- E has flour for two recipes ---------------------------------------------------
set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-00000000000e';
select id as e_household from create_household('Evans') \gset
insert into shopping_list_items (name, amount, unit) values ('flour', 2, 'cups')
  returning id as first \gset
insert into shopping_list_items (name, amount, unit) values ('flour', 1, 'cups')
  returning id as second \gset

select edit_shopping_items(jsonb_build_array(
  jsonb_build_object('id', :'first', 'name', ' rye flour ', 'amount', 0.5, 'unit', 'kg'),
  jsonb_build_object('id', :'second', 'name', 'rye flour', 'amount', 1, 'unit', 'kg')
));
do $$ begin
  assert (select string_agg(name || ' ' || amount::float8 || ' ' || unit, ', ' order by amount)
          from shopping_list_items) = 'rye flour 0.5 kg, rye flour 1 kg',
    'both rows edited, names trimmed';
end $$;

-- A bad second row (a unit without an amount) leaves the first unchanged too.
select pg_temp.expect_error(format($q$select edit_shopping_items(jsonb_build_array(
  jsonb_build_object('id', %L, 'name', 'oat flour', 'amount', 3, 'unit', 'kg'),
  jsonb_build_object('id', %L, 'name', 'oat flour', 'amount', null, 'unit', 'kg')))$q$,
  :'first', :'second'), 'check constraint');
do $$ begin
  assert (select count(*) from shopping_list_items where name = 'rye flour') = 2,
    'a failed edit changes nothing';
end $$;

select pg_temp.expect_error(format($q$select edit_shopping_items(jsonb_build_array(
  jsonb_build_object('id', %L, 'name', '  ')))$q$, :'first'), 'Enter what to buy');

-- Another household's row is out of reach: skipped, not changed.
select edit_shopping_items(jsonb_build_array(
  jsonb_build_object('id', :'b_jam', 'name', 'stolen', 'amount', null, 'unit', null)));
reset role;
do $$ begin
  assert (select count(*) from shopping_list_items where name = 'jam') = 1
         and not exists (select 1 from shopping_list_items where name = 'stolen'),
    'B''s item is untouched';
end $$;

rollback;

\echo All shopping list edit checks passed.
