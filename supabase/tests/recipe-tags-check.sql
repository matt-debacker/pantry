-- Recipe tags check: saved tidied, kept by a save that doesn't send them, and limited.
\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values ('aaaaaaaa-0000-0000-0000-000000000305');

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000305';
select create_household('Tags');

select save_recipe(null, 'Curry', '{"Stir"}', '[]', array[' Thai ', 'thai', '', 'Very   quick']) as curry \gset
do $$ begin
  assert (select tags from recipes) = array['Thai', 'Very quick'], 'tags are tidied';
end $$;

-- An app from before tags.
select save_recipe(:'curry', 'Curry, edited', '{"Stir"}', '[]');
do $$ begin
  assert (select tags from recipes) = array['Thai', 'Very quick'], 'a save without tags keeps them';
end $$;

select save_recipe(:'curry', 'Curry', '{"Stir"}', '[]', '{}');
do $$ begin
  assert (select tags from recipes) = '{}', 'an empty list removes them';
end $$;

select pg_temp.expect_error(
  $q$select save_recipe(null, 'Long', '{}', '[]', array[repeat('x', 41)])$q$, 'check constraint');
select pg_temp.expect_error(
  $q$select save_recipe(null, 'Many', '{}', '[]', array(select n::text from generate_series(1, 11) n))$q$,
  'check constraint');
reset role;
rollback;
\echo recipe-tags-check passed
