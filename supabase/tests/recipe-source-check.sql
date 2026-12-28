-- Recipe source check: the AI mark survives an edit, and only known values are accepted.
\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values ('aaaaaaaa-0000-0000-0000-000000000243');

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000243';
select create_household('Sources');

select save_recipe(null, 'Idea', '{"Stir"}', '[]') as idea \gset
update recipes set source = 'ai' where id = :'idea';
select save_recipe(:'idea', 'Idea, edited', '{"Stir well"}', '[]');

do $$ begin
  assert (select source from recipes) = 'ai', 'editing keeps the mark';
end $$;

select pg_temp.expect_error($q$update recipes set source = 'guess'$q$, 'check constraint');
reset role;
rollback;
\echo recipe-source-check passed
