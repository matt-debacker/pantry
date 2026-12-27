-- Invite notifications check: inviting by email notifies an existing account and
-- gives nothing away about others, and members hear when someone joins.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('f1f1f1f1-0000-0000-0000-0000000000f1', 'fay@example.com', '{"full_name": "Fay"}'),
  ('f2f2f2f2-0000-0000-0000-0000000000f2', 'Gus@Example.com', '{"full_name": "Gus"}'),
  ('f3f3f3f3-0000-0000-0000-0000000000f3', 'hal@example.com', '{"full_name": "Hal"}');

set role authenticated;
set request.jwt.claim.sub = 'f1f1f1f1-0000-0000-0000-0000000000f1';
select id as home from create_household('Fay place') \gset

-- Inviting ------------------------------------------------------------------------
select id as gus_invite, code as gus_code from invite_by_email(:'home', ' gus@example.com ') \gset
select id as nobody_invite from invite_by_email(:'home', 'nobody@example.com') \gset
do $$ begin
  assert (select count(*) from household_invites
          where invited_email in ('gus@example.com', 'nobody@example.com')
            and accepted_at is null and cancelled_at is null) = 2,
    'an invite looks the same with and without an account';
  assert not exists (select 1 from notifications), 'and Fay sees no notification for either';
end $$;
select pg_temp.expect_error(format('select invite_by_email(%L, %L)', :'home', 'not an email'), 'Enter an email');
select pg_temp.expect_error(format('select invite_by_email(%L, null)', :'home'), 'Enter an email');
select pg_temp.expect_error(format('select invite_by_email(%L, %L)', :'home', 'FAY@example.com'), 'already in your household');
select pg_temp.expect_error('select claim_unsent_notifications()', 'permission denied');

set request.jwt.claim.sub = 'f3f3f3f3-0000-0000-0000-0000000000f3';
select pg_temp.expect_error(format('select invite_by_email(%L, %L)', :'home', 'x@example.com'), 'not a member');

-- Gus is told, whatever the letter case, once -------------------------------------
set request.jwt.claim.sub = 'f1f1f1f1-0000-0000-0000-0000000000f1';
select (id = :'gus_invite') as same from invite_by_email(:'home', 'gus@example.com') \gset
\if :same
\else
  \echo 'Expected the open invite back'
  select 1 / 0;
\endif
set request.jwt.claim.sub = 'f2f2f2f2-0000-0000-0000-0000000000f2';
do $$
declare
  told record;
begin
  select * into strict told from notifications;
  assert told.kind = 'household_invite', 'Gus has the invite';
  assert told.data ->> 'household_name' = 'Fay place' and told.data ->> 'invited_by' = 'Fay', 'from Fay';
  assert (select status from invite_preview(told.data ->> 'code')) = 'valid', 'with a working code';
end $$;

-- Each push is handed over once ---------------------------------------------------
reset role;
set role service_role;
do $$ begin
  assert (select count(*) from claim_unsent_notifications()) = 1, 'one push for Gus';
  assert (select count(*) from claim_unsent_notifications()) = 0, 'only once';
end $$;

-- Declining removes only the notification ------------------------------------------
reset role;
set role authenticated;
savepoint before_decline;
delete from notifications;
reset role;
do $$ begin
  assert not exists (select 1 from notifications), 'declined';
  assert (select cancelled_at is null from household_invites where invited_email = 'gus@example.com'),
    'and the inviter can''t tell';
end $$;
rollback to before_decline;

-- Gus joins: his invite is answered, and Fay hears about it ------------------------
select from accept_invite(:'gus_code');
do $$ begin
  assert not exists (select 1 from notifications), 'nothing left for Gus to answer';
end $$;
select pg_temp.expect_no_rows('delete from notifications');
set request.jwt.claim.sub = 'f1f1f1f1-0000-0000-0000-0000000000f1';
do $$ begin
  assert (select kind || ' ' || (data ->> 'name') from notifications) = 'member_joined Gus', 'Fay is told';
end $$;

-- A plain code tells both members --------------------------------------------------
select code as hal_code from create_invite(:'home') \gset
set request.jwt.claim.sub = 'f3f3f3f3-0000-0000-0000-0000000000f3';
select from accept_invite(:'hal_code');
reset role;
do $$ begin
  assert (select count(*) from notifications where data ->> 'name' = 'Hal') = 2, 'Fay and Gus, not Hal';
end $$;

-- Joins are pushed too, but not once read or a day old -------------------------------
do $$ begin
  assert (select count(*) from notifications where push_claimed_at is null) = 3, 'three joins to push';
end $$;
update notifications set read_at = now() where data ->> 'name' = 'Gus';
update notifications set created_at = now() - interval '25 hours'
  where data ->> 'name' = 'Hal' and user_id = 'f2f2f2f2-0000-0000-0000-0000000000f2';
do $$
declare
  pushed record;
begin
  select * into strict pushed from claim_unsent_notifications();
  assert pushed.kind = 'member_joined' and pushed.data ->> 'name' = 'Hal'
    and pushed.user_id = 'f1f1f1f1-0000-0000-0000-0000000000f1', 'only the new, unread one';
end $$;

-- Cancelling takes the invite back ---------------------------------------------------
set role authenticated;
select leave_household(:'home');
set request.jwt.claim.sub = 'f1f1f1f1-0000-0000-0000-0000000000f1';
select id as hal_invite from invite_by_email(:'home', 'hal@example.com') \gset
reset role;
do $$ begin
  assert (select count(*) from notifications where kind = 'household_invite') = 1, 'Hal is invited back';
end $$;
set role authenticated;
select cancel_invite(:'hal_invite');
reset role;
do $$ begin
  assert not exists (select 1 from notifications where kind = 'household_invite'), 'taken back';
end $$;

-- Someone who never confirmed the address isn't told -----------------------------------
update auth.users set email_confirmed_at = null where email = 'hal@example.com';
set role authenticated;
select from invite_by_email(:'home', 'hal@example.com');
reset role;
do $$ begin
  assert not exists (select 1 from notifications where kind = 'household_invite'), 'not proven to be Hal';
end $$;

-- At most 10 a day: four so far -----------------------------------------------------
set role authenticated;
select from generate_series(1, 6) n, lateral invite_by_email(:'home', 'p' || n || '@example.com');
select pg_temp.expect_error(format('select invite_by_email(%L, %L)', :'home', 'p7@example.com'), 'a lot of invites');

-- Leaving drops who joined ------------------------------------------------------------
select leave_household(:'home');
do $$ begin
  assert not exists (select 1 from notifications), 'nothing left about the household';
end $$;

reset role;
rollback;

\echo All invite notifications checks passed.
