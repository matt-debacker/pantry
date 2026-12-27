-- Deleting an account: what goes, what stays with a shared household, and who may do it.
-- F and G share a household, H lives alone. Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users (id, email) values
  ('f1f1f1f1-0000-0000-0000-0000000000f1', 'fran@example.com'),
  ('f2f2f2f2-0000-0000-0000-0000000000f2', 'gus@example.com'),
  ('f3f3f3f3-0000-0000-0000-0000000000f3', 'hana@example.com');

set role authenticated;

-- F: stock, a recipe they cooked, a shopping item, a phone and an invite that G accepts.
set request.jwt.claim.sub = 'f1f1f1f1-0000-0000-0000-0000000000f1';
select id as shared from create_household('Shared') \gset
insert into products (name, category) values ('Oats', 'dry_goods');
insert into batches (product_id, quantity, unit, location)
  select id, 1, 'kg', 'pantry' from products where name = 'Oats';
select save_recipe(null, 'Porridge', array['Stir'], '[{"name": "Oats"}]') as porridge \gset
insert into cook_log (recipe_id) values (:'porridge');
insert into shopping_list_items (name) values ('Milk');
select save_device_token(repeat('ef', 32));
insert into digest_settings (time_zone) values ('UTC');
select code as invite from create_invite(:'shared') \gset

set request.jwt.claim.sub = 'f2f2f2f2-0000-0000-0000-0000000000f2';
select id from accept_invite(:'invite');
select save_recipe(null, 'Toast', array['Toast it'], '[{"name": "Bread"}]') as toast \gset
insert into cook_log (recipe_id) values (:'porridge');

set request.jwt.claim.sub = 'f3f3f3f3-0000-0000-0000-0000000000f3';
select id as alone from create_household('Alone') \gset
insert into products (name, category) values ('Tea', 'beverages');
insert into batches (product_id, quantity, unit, location)
  select id, 1, 'count', 'pantry' from products where name = 'Tea';

-- People can't call it themselves, for their own account or anyone's.
select pg_temp.expect_error(
  $q$select delete_account('f3f3f3f3-0000-0000-0000-0000000000f3', false)$q$, 'permission denied');
-- Nor can they clear an author by hand.
update recipes set created_by = null;
reset role;
do $$ begin
  assert not exists (select 1 from recipes where title in ('Porridge', 'Toast') and created_by is null),
    'a person can''t clear a recipe''s author';
end $$;

-- H is alone, so the household and everything in it goes.
set role service_role;
select delete_account('f3f3f3f3-0000-0000-0000-0000000000f3', false);
reset role;
select set_config('test.shared', :'shared', true), set_config('test.alone', :'alone', true);
do $$ begin
  assert not exists (select 1 from auth.users where id = 'f3f3f3f3-0000-0000-0000-0000000000f3'), 'H is gone';
  assert not exists (select 1 from households where id = current_setting('test.alone')::uuid), 'H''s household is gone';
  assert not exists (select 1 from products where name = 'Tea'), 'and its items';
end $$;

-- F shares, so the household stays with what F added, without F's name.
savepoint before_f;
set role service_role;
select delete_account('f1f1f1f1-0000-0000-0000-0000000000f1', false);
reset role;
do $$
declare
  home uuid := current_setting('test.shared')::uuid;
begin
  assert not exists (select 1 from profiles where id = 'f1f1f1f1-0000-0000-0000-0000000000f1'), 'F''s profile is gone';
  assert not exists (select 1 from device_tokens where token = repeat('ef', 32)), 'F''s phone is gone';
  assert not exists (select 1 from digest_settings where user_id = 'f1f1f1f1-0000-0000-0000-0000000000f1'),
    'F''s digest settings are gone';
  assert (select array_agg(user_id) from household_members where household_id = home)
    = array['f2f2f2f2-0000-0000-0000-0000000000f2'::uuid], 'only G is left';
  assert (select count(*) from batches where household_id = home and created_by is null) = 1, 'F''s stock stays, unnamed';
  assert (select count(*) from recipes where title = 'Porridge' and created_by is null and household_id = home) = 1,
    'F''s recipe stays, unnamed';
  assert (select count(*) from cook_log where household_id = home) = 2, 'cook history stays';
  assert (select count(*) from cook_log where household_id = home and cooked_by is null) = 1, 'F''s cook is unnamed';
  assert (select count(*) from shopping_list_items where name = 'Milk' and added_by is null) = 1,
    'F''s shopping item stays, unnamed';
end $$;
rollback to before_f;

-- The same, taking F's recipes along.
set role service_role;
select delete_account('f1f1f1f1-0000-0000-0000-0000000000f1', true);
reset role;
do $$
declare
  home uuid := current_setting('test.shared')::uuid;
begin
  assert (select array_agg(title) from recipes where household_id = home) = array['Toast'], 'only G''s recipe is left';
  assert not exists (select 1 from cook_log where household_id = home), 'its cook history went too, G''s included';
  assert exists (select 1 from products where household_id = home and name = 'Oats'), 'items stay';
end $$;

set role service_role;
select pg_temp.expect_error(
  $q$select delete_account('f1f1f1f1-0000-0000-0000-0000000000f1', false)$q$, 'doesn''t exist');
reset role;

rollback;
\echo delete-account-check passed
