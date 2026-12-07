-- Row-level security check for households, products and batches.
-- Two people, two households. Run after local-stub.sql and the migrations with
-- psql -v ON_ERROR_STOP=1: any failed assertion stops the run with an error.

\set ON_ERROR_STOP on

-- Expects `statement` to fail with an error containing `expected`.
create or replace function pg_temp.expect_error(statement text, expected text)
returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected "%" to fail with "%", but it succeeded', statement, expected;
exception
  when others then
    if sqlerrm like 'Expected "%' then raise; end if;
    if position(expected in sqlerrm) = 0 then
      raise exception 'Expected "%" to fail with "%", got "%"', statement, expected, sqlerrm;
    end if;
end;
$$;

-- Expects `statement` (an update or delete) to touch no rows.
create or replace function pg_temp.expect_no_rows(statement text)
returns void language plpgsql as $$
declare
  touched int;
begin
  execute statement;
  get diagnostics touched = row_count;
  assert touched = 0, format('Expected "%s" to touch no rows, touched %s', statement, touched);
end;
$$;

create or replace function pg_temp.counts()
returns table (households bigint, members bigint, products bigint, batches bigint)
language sql as $$
  select (select count(*) from households), (select count(*) from household_members),
         (select count(*) from products), (select count(*) from batches);
$$;

grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users values
  ('aaaaaaaa-0000-0000-0000-000000000001'),
  ('bbbbbbbb-0000-0000-0000-000000000002');

-- Person A ------------------------------------------------------------------
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

do $$ begin assert (select households from pg_temp.counts()) = 0, 'A starts with no household'; end $$;

select pg_temp.expect_error(
  $q$insert into households (name) values ('Direct')$q$, 'row-level security');

select pg_temp.expect_error($q$select create_household('   ')$q$, 'Enter a name');

select name from create_household('  The Smiths ');
do $$ begin
  assert (select name from households) = 'The Smiths', 'name is trimmed';
end $$;

select pg_temp.expect_error($q$select create_household('Another')$q$, 'already belong');

insert into products (name, category) values ('Rice', 'dry_goods');
insert into batches (product_id, quantity, unit, location)
  select id, 2, 'kg', 'pantry' from products where name = 'Rice';

do $$ begin
  assert (select row(households, members, products, batches)::text from pg_temp.counts()) = '(1,1,1,1)',
    'A sees their own household, membership, product and batch';
end $$;

reset role;
select id as a_household from households \gset
select id as a_product from products \gset

-- Person B ------------------------------------------------------------------
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';

do $$ begin
  assert (select row(households, members, products, batches)::text from pg_temp.counts()) = '(0,0,0,0)',
    'B sees none of A''s rows';
end $$;

select pg_temp.expect_no_rows('update batches set quantity = 99');
select pg_temp.expect_no_rows('delete from batches');
select pg_temp.expect_no_rows($q$update households set name = 'Hacked'$q$);
select pg_temp.expect_no_rows($q$update products set name = 'x'$q$);
select pg_temp.expect_no_rows('delete from household_members');

select pg_temp.expect_error(format(
  $q$insert into batches (household_id, product_id, quantity, unit, location)
     values (%L, %L, 1, 'kg', 'pantry')$q$, :'a_household', :'a_product'), 'row-level security');
select pg_temp.expect_error(format(
  $q$insert into products (household_id, name, category) values (%L, 'Sneaky', 'other')$q$,
  :'a_household'), 'row-level security');
select pg_temp.expect_error(format(
  $q$insert into household_members (household_id, user_id)
     values (%L, 'bbbbbbbb-0000-0000-0000-000000000002')$q$, :'a_household'), 'row-level security');

select name from create_household('B home');
do $$ begin
  assert (select string_agg(name, ',') from households) = 'B home', 'B sees only their own household';
end $$;

-- Signed out ----------------------------------------------------------------
reset request.jwt.claim.sub;
set role anon;

do $$ begin
  assert (select row(households, members, products, batches)::text from pg_temp.counts()) = '(0,0,0,0)',
    'signed-out requests see nothing';
  assert (select count(*) from units) = 0, 'signed-out requests see no reference data';
end $$;
select pg_temp.expect_error($q$select create_household('anon')$q$, 'permission denied');

-- Nothing B did changed A's data --------------------------------------------
reset role;
do $$ begin
  assert (select quantity from batches) = 2, 'A''s batch is unchanged';
  assert (select name from households where id = (select household_id from household_members
          where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')) = 'The Smiths', 'A''s household is unchanged';
end $$;

\echo All row-level security checks passed.
