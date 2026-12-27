-- Last location check: a product remembers where it was last kept, including
-- after its batches are gone. Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values ('c1c1c1c1-0000-0000-0000-0000000000c1');
insert into products (id, household_id, name, category) values
  ('c1000000-0000-0000-0000-000000000001', null, 'Shared soup', 'canned');

set role authenticated;
set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
select create_household('C1 home');
insert into products (id, name, category) values
  ('c1000000-0000-0000-0000-000000000002', 'Milk', 'dairy');

create function pg_temp.milk_location() returns text language sql as
  $$ select last_location from products where id = 'c1000000-0000-0000-0000-000000000002' $$;

do $$ begin
  assert pg_temp.milk_location() is null, 'nothing to remember yet';
end $$;

insert into batches (id, product_id, quantity, unit, location) values
  ('c2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 1, 'L', 'freezer'),
  ('c2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002', 1, 'L', 'fridge');
do $$ begin
  assert pg_temp.milk_location() = 'fridge', 'the last one added counts';
end $$;

-- An edit that leaves the location alone says nothing about where milk is kept.
update batches set quantity = 2, location = 'freezer'
where id = 'c2000000-0000-0000-0000-000000000001';
do $$ begin
  assert pg_temp.milk_location() = 'fridge', 'not moved';
end $$;

update batches set location = 'pantry' where id = 'c2000000-0000-0000-0000-000000000001';
do $$ begin
  assert pg_temp.milk_location() = 'pantry', 'moved';
end $$;

delete from batches;
do $$ begin
  assert pg_temp.milk_location() = 'pantry', 'still known once used up';
end $$;

-- A shared product can be stocked, but one household's habits stay off it.
insert into batches (product_id, quantity, unit, location) values
  ('c1000000-0000-0000-0000-000000000001', 1, 'cans', 'fridge');
do $$ begin
  assert (select last_location from products where id = 'c1000000-0000-0000-0000-000000000001')
    is null, 'shared product unchanged';
end $$;

rollback;
\echo last-location-check passed
