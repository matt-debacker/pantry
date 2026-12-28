-- Ingredient sections check: save_recipe stores them, and an app from before sections, which
-- doesn't send them, doesn't lose them by saving a recipe.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values ('e5e5e5e5-0000-0000-0000-0000000000e5');
set role authenticated;
set request.jwt.claim.sub = 'e5e5e5e5-0000-0000-0000-0000000000e5';
select from create_household('Bakers');

-- The recipe's ingredients in order, each as "name:section".
create function pg_temp.sections() returns text language sql as $$
  select string_agg(name || ':' || coalesce(section, '-'), ' ' order by position) from recipe_ingredients
$$;
create function pg_temp.expect_sections(wanted text, what text) returns void language plpgsql as $$
begin
  assert pg_temp.sections() = wanted, format('%s: got %s', what, pg_temp.sections());
end $$;

select save_recipe(null, 'Lemon cake', '{"Bake"}', '[
  {"name": "lemons", "amount": 3, "section": " Curd "},
  {"name": "sugar", "amount": 150, "unit": "g", "section": "Curd"},
  {"name": "eggs", "amount": 3, "section": "Curd"},
  {"name": "butter", "amount": 100, "unit": "g", "section": "Curd"},
  {"name": "flour", "amount": 200, "unit": "g", "section": "Batter"},
  {"name": "sugar", "amount": 200, "unit": "g", "section": "Batter"},
  {"name": "eggs", "amount": 3, "section": "Batter"},
  {"name": "butter", "amount": 170, "unit": "g", "section": "Batter"},
  {"name": "mint", "section": ""},
  {"name": "icing sugar"}]') as cake \gset
select pg_temp.expect_sections(
  'lemons:Curd sugar:Curd eggs:Curd butter:Curd flour:Batter sugar:Batter eggs:Batter butter:Batter mint:- icing sugar:-',
  'sections are stored, trimmed, and empty is none');
create temp table original on commit drop as table recipe_ingredients;

-- Puts the cake back as it was above.
create function pg_temp.reset_cake() returns void language sql as $$
  delete from recipe_ingredients;
  insert into recipe_ingredients select * from original;
$$;
-- Saves as the older app does, which sends no section. `edit` changes its list first.
create function pg_temp.older_save(cake uuid, edit text) returns void language plpgsql as $$
declare items jsonb;
begin
  perform pg_temp.reset_cake();
  execute format('select jsonb_agg(jsonb_build_object(''name'', name, ''amount'', amount, ''unit'', unit, ''note'', note) order by position)
    from (select * from (select position, name, amount, unit, note from original) o %s) e', edit) into items;
  perform save_recipe(cake, 'Lemon cake', '{"Bake"}', items);
end $$;

select pg_temp.older_save(:'cake', '');
select pg_temp.expect_sections(
  'lemons:Curd sugar:Curd eggs:Curd butter:Curd flour:Batter sugar:Batter eggs:Batter butter:Batter mint:- icing sugar:-',
  'the older app keeps every section');

-- With a repeated ingredient taken out, the other one keeps its own.
select pg_temp.older_save(:'cake', 'where position <> 2');
select pg_temp.expect_sections(
  'lemons:Curd eggs:Curd butter:Curd flour:Batter sugar:Batter eggs:Batter butter:Batter mint:- icing sugar:-',
  'the first sugar removed');
select pg_temp.older_save(:'cake', 'where position <> 3');
select pg_temp.expect_sections(
  'lemons:Curd sugar:Curd butter:Curd flour:Batter sugar:Batter eggs:Batter butter:Batter mint:- icing sugar:-',
  'the first of two identical lines removed');
select pg_temp.older_save(:'cake', 'where position <> 7');
select pg_temp.expect_sections(
  'lemons:Curd sugar:Curd eggs:Curd butter:Curd flour:Batter sugar:Batter butter:Batter mint:- icing sugar:-',
  'the second of two identical lines removed');

-- A changed amount or capital keeps the section; a new or renamed ingredient has none.
select save_recipe(:'cake', 'Lemon cake', '{"Bake"}', '[
  {"name": "Sugar", "amount": 180, "unit": "g"}, {"name": "limes", "amount": 3},
  {"name": "flour", "amount": 250, "unit": "g"}, {"name": "sugar", "amount": 200, "unit": "g"},
  {"name": "sugar", "amount": 5, "unit": "g"}]');
select pg_temp.expect_sections('Sugar:Curd limes:- flour:Batter sugar:Batter sugar:-', 'changed lines');

-- The current app says each ingredient's section, so null takes it out.
select save_recipe(:'cake', 'Lemon cake', '{"Bake"}', '[
  {"name": "sugar", "amount": 180, "unit": "g", "section": null},
  {"name": "flour", "amount": 250, "unit": "g", "section": "Sponge"}]');
select pg_temp.expect_sections('sugar:- flour:Sponge', 'explicit sections win');

select pg_temp.expect_error(
  $q$select save_recipe(null, 'Bad', '{}', jsonb_build_array(jsonb_build_object('name', 'x', 'section', repeat('x', 101))))$q$,
  'check constraint');

reset role;
rollback;
\echo ingredient-sections-check passed
