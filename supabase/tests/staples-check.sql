-- Staples check: members keep one list per household, a name goes on it once,
-- and nobody else can see or change it. Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('b1b1b1b1-0000-0000-0000-0000000000b1'),
  ('b2b2b2b2-0000-0000-0000-0000000000b2');

set role authenticated;
set request.jwt.claim.sub = 'b1b1b1b1-0000-0000-0000-0000000000b1';
select create_household('B1 home');
insert into staples (name) values ('Salt');
-- As the app adds one: a name already there in another case is left alone.
insert into staples (name) values ('salt') on conflict (household_id, name_key) do nothing;
do $$ begin
  assert (select array_agg(name) from staples) = array['Salt'], 'one Salt';
end $$;
select pg_temp.expect_error($q$insert into staples (name) values (' ')$q$, 'check constraint');

-- Another household has its own list and can't touch the first one's.
set request.jwt.claim.sub = 'b2b2b2b2-0000-0000-0000-0000000000b2';
select create_household('B2 home');
insert into staples (name) values ('Salt'), ('Olive oil');
do $$ begin
  assert (select count(*) from staples) = 2, 'B2 sees only its own';
end $$;
delete from staples;

set role postgres;
select household_id as b1_home from staples \gset
set role authenticated;
select pg_temp.expect_error(
  format($q$insert into staples (household_id, name) values (%L, 'Pepper')$q$, :'b1_home'),
  'row-level security');

-- B1's is still there, and comes off when it runs out.
set request.jwt.claim.sub = 'b1b1b1b1-0000-0000-0000-0000000000b1';
delete from staples where name = 'Salt';
do $$ begin
  assert not exists (select 1 from staples), 'Salt is off the list';
end $$;

rollback;
\echo staples-check passed
