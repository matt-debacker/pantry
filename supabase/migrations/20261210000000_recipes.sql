-- Recipes, their ingredients, the cook log and the shopping list (issue #11).
--
-- Ingredients are free text (name, optional amount and unit) rather than links
-- to products: matching them to inventory is issue #12's job. The shopping list
-- table is built the way issue #13 needs it; #11 only adds missing ingredients.
-- source_url and photo_path are for recipe import (#14, #15).

-- Recipes ------------------------------------------------------------------

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  -- In order, one step per entry.
  steps text[] not null default '{}',
  source_url text,
  photo_path text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index recipes_household_idx on public.recipes (household_id);

create trigger recipes_touch_updated_at
before update on public.recipes
for each row execute function public.touch_updated_at();

create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  -- Copied from the recipe by a trigger, so policies don't need a join.
  household_id uuid not null references public.households (id) on delete cascade,
  position int not null,
  name text not null check (char_length(name) between 1 and 200),
  -- Optional, so "salt to taste" works. A unit needs an amount.
  amount numeric(12, 3) check (amount > 0),
  unit text references public.units (code),
  note text check (char_length(note) <= 200),
  check (unit is null or amount is not null),
  unique (recipe_id, position)
);

-- Cook log -----------------------------------------------------------------

create table public.cook_log (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  cooked_on date not null default current_date,
  rating smallint check (rating between 1 and 5),
  notes text check (char_length(notes) <= 2000),
  cooked_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index cook_log_recipe_idx on public.cook_log (recipe_id, cooked_on desc);

-- Sets household_id from the recipe. security invoker: a recipe the caller
-- can't see reads as missing, so the row is refused.
create or replace function public.set_household_from_recipe()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  select household_id into new.household_id from public.recipes where id = new.recipe_id;
  if new.household_id is null then
    raise exception 'Recipe not found';
  end if;
  return new;
end;
$$;

create trigger recipe_ingredients_household
before insert or update on public.recipe_ingredients
for each row execute function public.set_household_from_recipe();

create trigger cook_log_household
before insert or update on public.cook_log
for each row execute function public.set_household_from_recipe();

-- Shopping list ------------------------------------------------------------

create table public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  amount numeric(12, 3) check (amount > 0),
  unit text references public.units (code),
  -- The recipe it is for; null for one-off items.
  recipe_id uuid references public.recipes (id) on delete set null,
  -- Set when bought, so checked items can be cleared later.
  checked_at timestamptz,
  added_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (unit is null or amount is not null)
);

create index shopping_list_items_household_idx on public.shopping_list_items (household_id);

create trigger shopping_list_items_touch_updated_at
before update on public.shopping_list_items
for each row execute function public.touch_updated_at();

create or replace function public.check_shopping_list_item()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.recipe_id is not null and not exists (
    select 1 from public.recipes where id = new.recipe_id and household_id = new.household_id
  ) then
    raise exception 'Recipe not found';
  end if;
  return new;
end;
$$;

create trigger shopping_list_items_check
before insert or update on public.shopping_list_items
for each row execute function public.check_shopping_list_item();

-- Who added what ----------------------------------------------------------
-- The author columns are always the signed-in user on insert and never change
-- afterwards, so nobody can credit (or blame) another member. A recipe also
-- stays in the household it was created in, so its ingredients and cook log
-- (which copy its household) can't fall out of step.

create or replace function public.keep_author()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  author text := tg_argv[0];
  stamped jsonb;
begin
  if tg_op = 'INSERT' then
    stamped := jsonb_build_object(author, auth.uid());
  else
    stamped := jsonb_build_object(author, to_jsonb(old) -> author);
    if tg_table_name = 'recipes' then
      stamped := stamped || jsonb_build_object('household_id', old.household_id);
    end if;
  end if;
  new := jsonb_populate_record(new, stamped);
  return new;
end;
$$;

create trigger recipes_keep_author
before insert or update on public.recipes
for each row execute function public.keep_author('created_by');

create trigger cook_log_keep_author
before insert or update on public.cook_log
for each row execute function public.keep_author('cooked_by');

create trigger shopping_list_items_keep_author
before insert or update on public.shopping_list_items
for each row execute function public.keep_author('added_by');

-- Saving a recipe ----------------------------------------------------------
-- Creates or updates a recipe and replaces its ingredients in one transaction,
-- so a failure part way can't leave a recipe with half its ingredients.
-- ingredients: [{"name": "flour", "amount": 2, "unit": "cups", "note": "sifted"}, ...]

create or replace function public.save_recipe(
  recipe_id uuid,
  title text,
  steps text[],
  ingredients jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  saved uuid := recipe_id;
begin
  title := trim(title);
  if title is null or title = '' then
    raise exception 'Enter a title';
  end if;
  -- Trimmed, blank steps dropped, order kept.
  steps := array(
    select trim(step.value) from unnest(steps) with ordinality as step (value, n)
    where coalesce(trim(step.value), '') <> ''
    order by step.n
  );

  if saved is null then
    insert into public.recipes (title, steps)
    values (save_recipe.title, save_recipe.steps)
    returning id into saved;
  else
    update public.recipes r
    set title = save_recipe.title, steps = save_recipe.steps
    where r.id = saved;
    if not found then
      raise exception 'Recipe not found';
    end if;
    delete from public.recipe_ingredients i where i.recipe_id = saved;
  end if;

  insert into public.recipe_ingredients (recipe_id, position, name, amount, unit, note)
  select saved, item.ordinality::int, trim(item.value ->> 'name'),
         (item.value ->> 'amount')::numeric,
         nullif(item.value ->> 'unit', ''),
         nullif(trim(item.value ->> 'note'), '')
  from jsonb_array_elements(coalesce(ingredients, '[]')) with ordinality as item;

  return saved;
end;
$$;

-- Row-level security -------------------------------------------------------

alter table public.recipes enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.cook_log enable row level security;
alter table public.shopping_list_items enable row level security;

create policy "members read recipes" on public.recipes for select
  using (public.is_household_member(household_id));
create policy "members add recipes" on public.recipes for insert
  with check (public.is_household_member(household_id));
create policy "members edit recipes" on public.recipes for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "members delete recipes" on public.recipes for delete
  using (public.is_household_member(household_id));

create policy "members read ingredients" on public.recipe_ingredients for select
  using (public.is_household_member(household_id));
create policy "members add ingredients" on public.recipe_ingredients for insert
  with check (public.is_household_member(household_id));
create policy "members edit ingredients" on public.recipe_ingredients for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "members delete ingredients" on public.recipe_ingredients for delete
  using (public.is_household_member(household_id));

create policy "members read cook log" on public.cook_log for select
  using (public.is_household_member(household_id));
create policy "members log cooks" on public.cook_log for insert
  with check (public.is_household_member(household_id));
create policy "members edit cook log" on public.cook_log for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "members delete cook log" on public.cook_log for delete
  using (public.is_household_member(household_id));

create policy "members read shopping list" on public.shopping_list_items for select
  using (public.is_household_member(household_id));
create policy "members add to shopping list" on public.shopping_list_items for insert
  with check (public.is_household_member(household_id));
create policy "members edit shopping list" on public.shopping_list_items for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "members delete from shopping list" on public.shopping_list_items for delete
  using (public.is_household_member(household_id));

-- Live sync between household members' devices.
alter publication supabase_realtime add table
  public.recipes, public.recipe_ingredients, public.cook_log, public.shopping_list_items;
