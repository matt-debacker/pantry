-- Recipes check: save_recipe, the cook log, the shopping list, and row-level
-- security keeping each household's recipes to itself.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('cccccccc-0000-0000-0000-00000000000c'),
  ('dddddddd-0000-0000-0000-00000000000d');

set role authenticated;

-- D has a household with one recipe --------------------------------------------
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-00000000000d';
select id as d_household from create_household('Doyles') \gset
select save_recipe(null, 'Toast', '{"Toast the bread"}', '[{"name": "bread", "amount": 2, "unit": "slices"}]')
  as d_recipe \gset

-- C saves a recipe ------------------------------------------------------------
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-00000000000c';
select id as c_household from create_household('Cooks') \gset

select pg_temp.expect_error($q$select save_recipe(null, '  ', '{}', '[]')$q$, 'Enter a title');

select save_recipe(
  null, ' Pancakes ', '{" Mix ", "", null, "Fry"}',
  '[{"name": " flour ", "amount": 2, "unit": "cups", "note": "sifted"},
    {"name": "egg", "amount": 1},
    {"name": "salt", "note": " "}]'
) as pancakes \gset

do $$ begin
  assert (select title from recipes) = 'Pancakes', 'C sees only their own recipe, trimmed';
  assert (select steps from recipes) = '{Mix,Fry}', 'steps are trimmed, blanks dropped, order kept';
  assert (select created_by from recipes) = auth.uid(), 'created_by is the saver';
  assert (select string_agg(concat_ws('|', name, amount::float8, unit, note), ', ' order by position)
          from recipe_ingredients) = 'flour|2|cups|sifted, egg|1, salt',
    format('ingredients in order, got %s', (select string_agg(concat_ws('|', name, amount::float8, unit, note), ', ' order by position) from recipe_ingredients));
  assert (select household_id from recipe_ingredients limit 1) = current_household_id(),
    'ingredients take the recipe''s household';
end $$;

-- Editing replaces the ingredients.
select save_recipe(:'pancakes', 'Pancakes', '{"Mix", "Rest", "Fry"}', '[{"name": "milk", "amount": 1, "unit": "cups"}]');
do $$ begin
  assert (select count(*) from recipe_ingredients) = 1, 'old ingredients are replaced';
  assert array_length((select steps from recipes), 1) = 3, 'steps are updated';
end $$;

select pg_temp.expect_error(
  $q$select save_recipe(null, 'Bad', '{}', '[{"name": "x", "unit": "cups"}]')$q$, 'check constraint');
do $$ begin assert (select count(*) from recipes) = 1, 'a failed save leaves nothing behind'; end $$;

-- C can't touch D's recipe.
select pg_temp.expect_error(format($q$select save_recipe(%L, 'Mine', '{}', '[]')$q$, :'d_recipe'), 'Recipe not found');
select pg_temp.expect_error(
  format($q$insert into recipe_ingredients (recipe_id, position, name) values (%L, 9, 'x')$q$, :'d_recipe'),
  'Recipe not found');
select pg_temp.expect_error(format($q$insert into cook_log (recipe_id) values (%L)$q$, :'d_recipe'), 'Recipe not found');
select pg_temp.expect_error(
  format($q$insert into shopping_list_items (name, recipe_id) values ('bread', %L)$q$, :'d_recipe'),
  'Recipe not found');
select pg_temp.expect_no_rows(format('delete from recipes where id = %L', :'d_recipe'));

-- Cook log.
insert into cook_log (recipe_id, cooked_on, rating, notes) values (:'pancakes', '2026-12-01', 5, 'Fluffy');
insert into cook_log (recipe_id) values (:'pancakes');
select pg_temp.expect_error(format($q$insert into cook_log (recipe_id, rating) values (%L, 6)$q$, :'pancakes'), 'check constraint');
-- Authors can't be set to someone else, on insert or update.
insert into cook_log (recipe_id, cooked_by) values (:'pancakes', 'dddddddd-0000-0000-0000-00000000000d');
update cook_log set cooked_by = 'dddddddd-0000-0000-0000-00000000000d', rating = 3;
update recipes set created_by = 'dddddddd-0000-0000-0000-00000000000d', household_id = :'d_household';
do $$ begin
  assert (select count(*) from cook_log) = 3, 'three cooks logged';
  assert (select count(*) from cook_log where cooked_by = auth.uid() and rating = 3) = 3,
    'cooked_by stays the cook while other fields update';
  assert (select created_by from recipes) = auth.uid(), 'created_by stays the saver';
  assert (select household_id from recipes) = current_household_id(), 'a recipe can''t change household';
end $$;

-- Shopping list.
insert into shopping_list_items (name, amount, unit, recipe_id) values ('flour', 2, 'cups', :'pancakes');
insert into shopping_list_items (name) values ('yogurt');
select pg_temp.expect_error($q$insert into shopping_list_items (name, unit) values ('milk', 'cups')$q$, 'check constraint');
update shopping_list_items set checked_at = now(), added_by = 'dddddddd-0000-0000-0000-00000000000d' where name = 'yogurt';
do $$ begin
  assert (select count(*) from shopping_list_items) = 2, 'items added';
  assert (select checked_at is not null and added_by = auth.uid() from shopping_list_items where name = 'yogurt'),
    'checking off works, and added_by stays';
end $$;

-- D sees none of C's data ----------------------------------------------------------
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-00000000000d';
do $$ begin
  assert (select count(*) from recipes) = 1, 'D sees only Toast';
  assert (select count(*) from recipe_ingredients) = 1, 'D sees only Toast''s ingredient';
  assert (select count(*) from cook_log) = 0, 'D sees no cooks';
  assert (select count(*) from shopping_list_items) = 0, 'D sees no list items';
end $$;
select pg_temp.expect_no_rows('update shopping_list_items set checked_at = now()');
select pg_temp.expect_no_rows('delete from shopping_list_items');
select pg_temp.expect_error(
  format($q$insert into shopping_list_items (household_id, name) values (%L, 'x')$q$, :'c_household'),
  'row-level security');

-- Deleting a recipe keeps its list items as one-offs ---------------------------------
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-00000000000c';
delete from recipes where id = :'pancakes';
do $$ begin
  assert (select count(*) from recipe_ingredients) = 0, 'ingredients go with the recipe';
  assert (select count(*) from cook_log) = 0, 'cooks go with the recipe';
  assert (select count(*) from shopping_list_items where recipe_id is null) = 2, 'list items stay';
end $$;

reset role;
rollback;

\echo All recipe checks passed.
