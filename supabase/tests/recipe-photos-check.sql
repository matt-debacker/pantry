-- Recipe photos check: only the household sees its photos, a recipe can't point at another
-- household's, and the photos nobody uses any more are the ones listed for deletion.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('c1c1c1c1-0000-0000-0000-0000000000c1'),
  ('c2c2c2c2-0000-0000-0000-0000000000c2'),
  ('c3c3c3c3-0000-0000-0000-0000000000c3');

do $$ begin
  assert (select not public from storage.buckets where id = 'recipe-photos'), 'the bucket is private';
end $$;

set role authenticated;
set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
select id as c1_home from create_household('C1 home') \gset
insert into storage.objects (bucket_id, name) values
  ('recipe-photos', :'c1_home' || '/kept.jpg'),
  ('recipe-photos', :'c1_home' || '/deleted.jpg'),
  ('recipe-photos', :'c1_home' || '/never-saved.jpg');
select save_recipe(null, 'Kept', array['Stir'], '[]') as kept \gset
select save_recipe(null, 'Deleted', array['Stir'], '[]') as deleted \gset
update recipes set photo_path = :'c1_home' || '/kept.jpg' where id = :'kept';
update recipes set photo_path = :'c1_home' || '/deleted.jpg' where id = :'deleted';

-- Members can't replace or delete a stored photo.
select pg_temp.expect_no_rows($q$update storage.objects set name = 'x'$q$);
select pg_temp.expect_no_rows($q$delete from storage.objects$q$);

-- A photo sits right in the household's folder and is a .jpg, both stored and on the recipe.
select pg_temp.expect_error(
  format($q$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$q$, :'c1_home' || bad),
  'row-level security') from unnest(array['/deep/x.jpg', '/x.png', '/.jpg/']) bad;
select pg_temp.expect_error(
  format('update recipes set photo_path = %L where id = %L', :'c1_home' || '/../x.jpg', :'kept'),
  'recipes_photo_path_check');

-- C2 is in another household: no reading, adding to, or pointing at C1's photos.
set request.jwt.claim.sub = 'c2c2c2c2-0000-0000-0000-0000000000c2';
select id as c2_home from create_household('C2 home') \gset
do $$ begin
  assert not exists (select 1 from storage.objects), 'C2 sees no photos of C1''s';
end $$;
select pg_temp.expect_error(
  format($q$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$q$, :'c1_home' || '/x.jpg'),
  'row-level security');
select pg_temp.expect_error(
  $q$insert into storage.objects (bucket_id, name) values ('recipe-photos', 'loose.jpg')$q$,
  'row-level security');
select save_recipe(null, 'Copy', array['Stir'], '[]') as copy \gset
select pg_temp.expect_error(
  format('update recipes set photo_path = %L where id = %L', :'c1_home' || '/kept.jpg', :'copy'),
  'recipes_photo_path_check');
insert into storage.objects (bucket_id, name) values ('recipe-photos', :'c2_home' || '/copy.jpg');
update recipes set photo_path = :'c2_home' || '/copy.jpg' where id = :'copy';

-- Someone without a household, or not signed in, sees and adds nothing.
set request.jwt.claim.sub = 'c3c3c3c3-0000-0000-0000-0000000000c3';
do $$ begin
  assert not exists (select 1 from storage.objects), 'no household, no photos';
end $$;
set role anon;
set request.jwt.claim.sub = '';
do $$ begin
  assert not exists (select 1 from storage.objects), 'signed out, no photos';
end $$;

-- Only the cleanup function may list what's unused.
set role authenticated;
select pg_temp.expect_error('select unused_recipe_photos()', 'permission denied');

-- Nothing is unused in its first hour, even with no recipe pointing at it.
set request.jwt.claim.sub = 'c1c1c1c1-0000-0000-0000-0000000000c1';
delete from recipes where id = :'deleted';
set role service_role;
do $$ begin
  assert not exists (select unused_recipe_photos()), 'new photos are left alone';
end $$;
reset role;
update storage.objects set created_at = now() - interval '2 hours';
select set_config('test.c1', :'c1_home', true), set_config('test.c2', :'c2_home', true);
set role service_role;
do $$
declare
  c1 text := current_setting('test.c1');
begin
  assert (select array_agg(p order by p) from unused_recipe_photos() p)
    = array[c1 || '/deleted.jpg', c1 || '/never-saved.jpg'], 'only unused photos are listed';
end $$;

-- Deleting an account takes its household's recipes, so their photos are unused too.
select delete_account('c2c2c2c2-0000-0000-0000-0000000000c2', false);
do $$ begin
  assert current_setting('test.c2') || '/copy.jpg' in (select unused_recipe_photos()),
    'a deleted household''s photos go';
end $$;

rollback;
\echo recipe-photos-check passed
