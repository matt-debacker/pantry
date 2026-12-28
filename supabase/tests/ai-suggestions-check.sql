-- AI suggestions check: off by default, members turn it on for their own
-- household only, the daily cap holds, and the call log stays private.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('a1a1a1a1-0000-0000-0000-0000000000a1'),
  ('a2a2a2a2-0000-0000-0000-0000000000a2'),
  ('a3a3a3a3-0000-0000-0000-0000000000a3');

set role authenticated;
set request.jwt.claim.sub = 'a1a1a1a1-0000-0000-0000-0000000000a1';
select create_household('A1 home');
set request.jwt.claim.sub = 'a2a2a2a2-0000-0000-0000-0000000000a2';
select create_household('A2 home');

-- Off by default, and someone without a household is refused.
set role service_role;
do $$ begin
  assert (select refused from start_ai_call('a1a1a1a1-0000-0000-0000-0000000000a1', 2)) = 'ai_off',
    'AI starts off';
  assert (select refused from start_ai_call('a3a3a3a3-0000-0000-0000-0000000000a3', 2)) = 'no_household',
    'no household, no call';
  assert not exists (select 1 from ai_calls), 'refused calls are not logged';
end $$;

-- A1 turns it on for their own household; A2's stays off.
set role authenticated;
set request.jwt.claim.sub = 'a1a1a1a1-0000-0000-0000-0000000000a1';
update households set ai_suggestions = true;
select pg_temp.expect_no_rows($q$update households set ai_suggestions = true where name = 'A2 home'$q$);
select pg_temp.expect_error(
  $q$update households set created_at = now()$q$, 'permission denied');

-- Two calls fit under a cap of two; the third is refused, and A2 is not affected.
set role service_role;
do $$
declare
  first_call uuid;
begin
  select call_id into first_call from start_ai_call('a1a1a1a1-0000-0000-0000-0000000000a1', 2);
  assert first_call is not null, 'the first call starts';
  update ai_calls set outcome = 'passed', tool_calls = '[{"name": "list_pantry"}]'
    where id = first_call;
  assert (select refused from start_ai_call('a1a1a1a1-0000-0000-0000-0000000000a1', 2)) is null,
    'the second call starts';
  assert (select refused from start_ai_call('a1a1a1a1-0000-0000-0000-0000000000a1', 2)) = 'daily_cap',
    'the third call is over the cap';
  assert (select count(*) from ai_calls) = 2, 'only started calls are logged';
  assert (select refused from start_ai_call('a2a2a2a2-0000-0000-0000-0000000000a2', 2)) = 'ai_off',
    'A2 is still off';
  -- A call from more than a day ago no longer counts.
  update ai_calls set started_at = now() - interval '25 hours' where id = first_call;
  assert (select refused from start_ai_call('a1a1a1a1-0000-0000-0000-0000000000a1', 2)) is null,
    'the cap covers the last 24 hours';
end $$;

-- A missing cap is an error, not unlimited calls.
select pg_temp.expect_error(
  $q$select start_ai_call('a1a1a1a1-0000-0000-0000-0000000000a1', null)$q$, 'daily_cap is required');

-- Members can't see the log, write to it, or start calls themselves.
set role authenticated;
select pg_temp.expect_error('select 1 from ai_calls', 'permission denied');
select pg_temp.expect_error(
  $q$insert into ai_calls (household_id) select id from households$q$, 'permission denied');
select pg_temp.expect_error(
  $q$select start_ai_call('a1a1a1a1-0000-0000-0000-0000000000a1', 1000)$q$, 'permission denied');

rollback;
\echo ai-suggestions-check passed
