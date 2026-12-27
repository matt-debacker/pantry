-- Undo check: a member can put a removed batch and shopping line back under its own id and date,
-- and nobody can put one into another household. Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('c1c1c1c1-0000-0000-0000-0000000000c1'),
  ('c2c2c2c2-0000-0000-0000-0000000000c2');

set role authenticated;
set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
select create_household('C1 home');
select id as c1_home from households \gset
insert into products (household_id, name, category) values (:'c1_home', 'Rice', 'dry_goods');
select id as rice from products where name = 'Rice' \gset

insert into batches (product_id, quantity, unit, location) values (:'rice', 2, 'kg', 'pantry');
delete from batches;
insert into batches (id, product_id, quantity, unit, location, created_at)
values ('d1d1d1d1-0000-0000-0000-0000000000d1', :'rice', 2, 'kg', 'pantry', '2026-01-01');
insert into shopping_list_items (id, name, checked_at, created_at)
values ('e1e1e1e1-0000-0000-0000-0000000000e1', 'Milk', '2026-01-02', '2026-01-01');
do $$ begin
  assert (select created_at::date from batches) = '2026-01-01', 'batch keeps its date';
  assert (select checked_at::date from shopping_list_items) = '2026-01-02', 'line stays bought';
end $$;

set request.jwt.claim.sub = 'c2c2c2c2-0000-0000-0000-0000000000c2';
select create_household('C2 home');
select pg_temp.expect_error(
  format($q$insert into batches (household_id, product_id, quantity, unit, location)
    values (%L, %L, 1, 'kg', 'pantry')$q$, :'c1_home', :'rice'),
  'row-level security');
select pg_temp.expect_error(
  format($q$insert into shopping_list_items (household_id, name) values (%L, 'Eggs')$q$,
    :'c1_home'),
  'row-level security');

rollback;
\echo undo-check passed
