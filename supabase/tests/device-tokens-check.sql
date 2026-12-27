-- Device tokens check: an iPhone's push token stays private to its member, only
-- looks like a token, and moves to whoever signs in on the phone next.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('e1e1e1e1-0000-0000-0000-0000000000e1'),
  ('e2e2e2e2-0000-0000-0000-0000000000e2');

set role authenticated;

set request.jwt.claim.sub = 'e1e1e1e1-0000-0000-0000-0000000000e1';
select save_device_token(repeat('ab', 32));
select pg_temp.expect_error($q$select save_device_token('not a token')$q$, 'device_tokens_token_check');
select pg_temp.expect_error(
  $q$insert into device_tokens (token) values (repeat('cd', 32))$q$,
  'row-level security');
do $$ begin
  assert (select count(*) from device_tokens) = 1, 'E1 sees their phone';
end $$;

-- E2 sees nothing of E1's, and can't remove it.
set request.jwt.claim.sub = 'e2e2e2e2-0000-0000-0000-0000000000e2';
do $$ begin
  assert not exists (select 1 from device_tokens), 'E2 sees no one else''s phone';
end $$;
select pg_temp.expect_no_rows($q$delete from device_tokens where token = repeat('ab', 32)$q$);

-- E2 signs in on E1's phone: the token moves to E2.
select save_device_token(repeat('ab', 32));
do $$ begin
  assert (select user_id from device_tokens) = 'e2e2e2e2-0000-0000-0000-0000000000e2', 'E2 now owns the phone';
end $$;
set request.jwt.claim.sub = 'e1e1e1e1-0000-0000-0000-0000000000e1';
do $$ begin
  assert not exists (select 1 from device_tokens), 'E1 no longer does';
end $$;

-- Signing out on one phone removes that one and leaves the member's others.
select save_device_token(repeat('cd', 32));
select save_device_token(repeat('ef', 32));
delete from device_tokens where token = repeat('cd', 32);
do $$ begin
  assert (select array_agg(token) from device_tokens) = array[repeat('ef', 32)], 'only the other phone is left';
end $$;

-- Signed-out callers can't save one.
reset request.jwt.claim.sub;
reset role;
set role anon;
select pg_temp.expect_error($q$select save_device_token(repeat('ab', 32))$q$, 'permission denied');

rollback;
\echo device-tokens-check passed
