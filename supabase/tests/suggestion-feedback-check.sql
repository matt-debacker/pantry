-- Suggestion feedback check: members give and take back feedback on their own
-- household's recipes and ideas, and nobody else can see or change it. Run after
-- the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('c1c1c1c1-0000-0000-0000-0000000000c1'),
  ('c2c2c2c2-0000-0000-0000-0000000000c2');

set role authenticated;
set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
select create_household('C1 home');
select save_recipe(null, 'Rice', '{}', '[]') as c1_recipe \gset

set role postgres;
select household_id as c1_home from recipes where id = :'c1_recipe' \gset
insert into ai_calls (household_id) values (:'c1_home') returning id as c1_call \gset
set role authenticated;

insert into suggestion_feedback (recipe_id, title, kind) values (:'c1_recipe', 'Rice', 'up');
-- The author is the signed-in member, whatever the app says.
insert into suggestion_feedback (title, kind, reason, suggestion_log_id, member_id)
values ('Thai soup', 'down', 'too_long', :'c1_call', 'c2c2c2c2-0000-0000-0000-0000000000c2');
do $$ begin
  assert (select count(*) from suggestion_feedback
          where member_id = 'c1c1c1c1-0000-0000-0000-0000000000c1') = 2, 'both are C1''s';
end $$;
select pg_temp.expect_error(
  $q$insert into suggestion_feedback (title, kind) values ('Soup', 'cooked')$q$, 'check constraint');
select pg_temp.expect_error(
  $q$insert into suggestion_feedback (title, kind, reason) values ('Soup', 'up', 'too_long')$q$,
  'check constraint');
select pg_temp.expect_no_rows($q$update suggestion_feedback set kind = 'up'$q$);

-- Another household sees none of it, and can't point at this one's recipe or call.
set request.jwt.claim.sub = 'c2c2c2c2-0000-0000-0000-0000000000c2';
select create_household('C2 home');
do $$ begin
  assert not exists (select 1 from suggestion_feedback), 'C2 sees nothing';
end $$;
select pg_temp.expect_no_rows($q$delete from suggestion_feedback$q$);
select pg_temp.expect_error(
  format($q$insert into suggestion_feedback (household_id, title, kind) values (%L, 'x', 'up')$q$,
    :'c1_home'),
  'row-level security');
select pg_temp.expect_error(
  format($q$insert into suggestion_feedback (recipe_id, title, kind) values (%L, 'x', 'up')$q$,
    :'c1_recipe'),
  'row-level security');
select pg_temp.expect_error(
  format($q$insert into suggestion_feedback (title, kind, suggestion_log_id) values ('x', 'up', %L)$q$,
    :'c1_call'),
  'foreign key');

-- A deleted recipe takes its feedback along; an idea's stays.
set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
delete from recipes where id = :'c1_recipe';
do $$ begin
  assert (select array_agg(title) from suggestion_feedback) = array['Thai soup'], 'idea stays';
end $$;

rollback;
\echo suggestion-feedback-check passed
