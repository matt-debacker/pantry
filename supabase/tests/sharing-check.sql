-- Household sharing check: profiles, invites, joining and leaving.
-- C invites D; D leaves their own household to join; E tries used, cancelled
-- and expired links. Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

insert into auth.users (id, email, raw_user_meta_data) values
  ('cccccccc-0000-0000-0000-000000000003', 'casey@example.com', '{"full_name": "Casey Cook"}'),
  ('dddddddd-0000-0000-0000-000000000004', 'dana@example.com', '{}'),
  ('eeeeeeee-0000-0000-0000-000000000005', 'eli@example.com', '{}');

do $$ begin
  assert (select display_name from profiles where id = 'cccccccc-0000-0000-0000-000000000003') = 'Casey Cook',
    'profile uses the Google name';
  assert (select display_name from profiles where id = 'dddddddd-0000-0000-0000-000000000004') = 'dana',
    'profile falls back to the email name';
  assert (select count(*) from profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 1,
    'people who signed up earlier have a profile';
end $$;

-- C creates a household with stock and an invite -----------------------------
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';

select id as c_household from create_household('Cooks') \gset
insert into products (name, category) values ('Oats', 'dry_goods');
insert into batches (product_id, quantity, unit, location)
  select id, 1, 'kg', 'pantry' from products where name = 'Oats';
select code as invite_code from create_invite(:'c_household') \gset

do $$ begin
  assert (select count(*) from profiles) = 1, 'C sees only their own profile before anyone joins';
  assert (select count(*) from household_invites) = 1, 'C sees their household''s invite';
end $$;

-- D, with a household of their own, previews and accepts ---------------------
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';

select id as d_household from create_household('Dana place') \gset
insert into products (name, category) values ('Tea', 'beverages');
insert into batches (product_id, quantity, unit, location)
  select id, 1, 'count', 'pantry' from products where name = 'Tea';

do $$ begin
  assert (select count(*) from household_invites) = 0, 'non-members can''t list invites';
  assert (select count(*) from profiles) = 1, 'D can''t see C''s profile yet';
end $$;

reset role;
select id as invite_id from household_invites where code = :'invite_code' \gset
set role authenticated;

select pg_temp.expect_no_rows('update household_invites set expires_at = now() + interval ''1 year''');
select pg_temp.expect_error(format('select create_invite(%L)', :'c_household'), 'not a member');
select pg_temp.expect_error(format('select cancel_invite(%L)', :'invite_id'), 'can''t be cancelled');

select (row(household_name, invited_by, status, already_member, current_household_name)::text
        = '(Cooks,"Casey Cook",valid,f,"Dana place")') as preview_ok
  from invite_preview(:'invite_code') \gset
\if :preview_ok
\else
  \echo 'Unexpected invite preview'
  select 1 / 0;
\endif

select name from accept_invite(:'invite_code');

do $$ begin
  assert (select string_agg(name, ',') from households) = 'Cooks', 'D now sees only Cooks';
  assert (select count(*) from batches) = 1, 'D sees the Cooks'' stock';
  assert (select string_agg(display_name, ',' order by display_name) from profiles) = 'Casey Cook,dana',
    'D sees fellow members'' names';
end $$;

-- D can rename the household, but not change anything else about it.
update households set name = 'The Cooks' where id = :'c_household';
select pg_temp.expect_error(format(
  $q$update households set created_by = 'dddddddd-0000-0000-0000-000000000004' where id = %L$q$,
  :'c_household'), 'permission denied');
select pg_temp.expect_error(format(
  $q$update households set created_at = now() where id = %L$q$, :'c_household'), 'permission denied');
do $$ begin
  assert (select name from households) = 'The Cooks', 'members can rename';
end $$;
update households set name = 'Cooks' where id = :'c_household';

-- D can't remove C, only themselves.
select pg_temp.expect_no_rows('delete from household_members');
select pg_temp.expect_error(format('select leave_household(%L)', :'d_household'), 'not a member');

do $$ begin
  assert (select already_member from invite_preview((select code from household_invites limit 1))),
    'preview says D is already a member';
end $$;

-- Accepting again as a member is a no-op that leaves the invite unused.
select code as spare_code from create_invite(:'c_household') \gset
select name from accept_invite(:'spare_code');
do $$ begin
  assert (select count(*) from household_invites where accepted_at is null) = 1,
    'a member re-opening a link doesn''t use it up';
end $$;

-- C cancels the spare and makes one that will expire.
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
select cancel_invite(id) from household_invites where code = :'spare_code';
select pg_temp.expect_error(format(
  'select cancel_invite(id) from household_invites where code = %L', :'spare_code'), 'can''t be cancelled');
select code as old_code from create_invite(:'c_household') \gset

reset role;
do $$ begin
  assert (select count(*) from households where name = 'Dana place') = 0,
    'D''s old household was deleted when its last member left';
  assert (select count(*) from products where name = 'Tea') = 0, 'and its products went with it';
end $$;
update household_invites set expires_at = now() - interval '1 minute' where code = :'old_code';

-- E tries used, cancelled, expired and made-up links ---------------------------
set role authenticated;
set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000005';

select pg_temp.expect_error(format('select accept_invite(%L)', :'invite_code'), 'already been used');
select pg_temp.expect_error(format('select accept_invite(%L)', :'spare_code'), 'was cancelled');
select pg_temp.expect_error(format('select accept_invite(%L)', :'old_code'), 'has expired');
select pg_temp.expect_error($q$select accept_invite('nope')$q$, 'isn''t valid');
do $$ begin
  assert (select count(*) from invite_preview('nope')) = 0, 'unknown codes preview as nothing';
  assert (select count(*) from households) = 0, 'E joined nothing';
end $$;

-- Leaving ------------------------------------------------------------------------
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
select leave_household(:'c_household');
do $$ begin
  assert (select count(*) from households) = 0, 'D is out';
end $$;

set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000003';
do $$ begin
  assert (select count(*) from batches) = 1, 'C keeps the stock after D leaves';
end $$;
select leave_household(:'c_household');

reset role;
do $$ begin
  assert (select count(*) from households where name = 'Cooks') = 0, 'the last one out deletes the household';
  assert (select count(*) from household_invites) = 0, 'and its invites';
  assert (select count(*) from products where name = 'Oats') = 0, 'and its products';
end $$;

-- Someone in two households (the schema allows it) leaves both when joining.
insert into households (name, created_by) values
  ('Two', 'eeeeeeee-0000-0000-0000-000000000005'),
  ('Three', 'eeeeeeee-0000-0000-0000-000000000005'),
  ('Target', 'cccccccc-0000-0000-0000-000000000003');
insert into household_invites (household_id, code)
  select id, 'multi' from households where name = 'Target';
set role authenticated;
set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000005';
select from accept_invite('multi');
reset role;
do $$ begin
  assert (select count(*) from households where name in ('Two', 'Three')) = 0,
    'both of E''s old households are gone';
  assert (select count(*) from household_members m join households h on h.id = m.household_id
          where m.user_id = 'eeeeeeee-0000-0000-0000-000000000005' and h.name = 'Target') = 1,
    'E is in Target';
end $$;

-- Signed out ---------------------------------------------------------------------
reset request.jwt.claim.sub;
set role anon;
select pg_temp.expect_error($q$select invite_preview('x')$q$, 'permission denied');
select pg_temp.expect_error($q$select accept_invite('x')$q$, 'permission denied');
do $$ begin
  assert (select count(*) from profiles) = 0, 'signed-out requests see no profiles';
end $$;

\echo All household sharing checks passed.
