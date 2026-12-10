-- Ingredient matching (issue #12), database part: remembered matches and
-- "cook a recipe", which logs the cook and takes the ingredients out of stock
-- in one transaction.
--
-- ingredient_key is the ingredient's name lower-cased, trimmed and with runs of
-- spaces collapsed to one ("  Plain  FLOUR " -> "plain flour"). The app sends it
-- already normalized; cook_recipe normalizes again so a stray space can't create
-- a second match.

-- Remembered matches -------------------------------------------------------

create table public.ingredient_matches (
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  ingredient_key text not null check (ingredient_key <> '' and char_length(ingredient_key) <= 200),
  product_id uuid not null references public.products (id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (household_id, ingredient_key)
);

create index ingredient_matches_product_idx on public.ingredient_matches (product_id);

create trigger ingredient_matches_touch_updated_at
before update on public.ingredient_matches
for each row execute function public.touch_updated_at();

-- A match may point only at a product its household can see (its own or shared).
create or replace function public.check_ingredient_match()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.products
    where id = new.product_id
      and (household_id is null or household_id = new.household_id)
  ) then
    raise exception 'Product is not available to this household';
  end if;
  return new;
end;
$$;

create trigger ingredient_matches_check
before insert or update on public.ingredient_matches
for each row execute function public.check_ingredient_match();

alter table public.ingredient_matches enable row level security;

create policy "members read matches" on public.ingredient_matches for select
  using (public.is_household_member(household_id));
create policy "members add matches" on public.ingredient_matches for insert
  with check (public.is_household_member(household_id));
create policy "members edit matches" on public.ingredient_matches for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "members delete matches" on public.ingredient_matches for delete
  using (public.is_household_member(household_id));

-- Live sync between household members' devices.
alter publication supabase_realtime add table public.ingredient_matches;

-- Using an amount of a product ---------------------------------------------
-- Takes `amount` (in `unit`, null meaning 'count') off the household's batches
-- of one product, soonest expiring first (undated last, then oldest, then id).
-- Units convert with unit_factor, so kg to g and a product's pack ("1 box =
-- 20 bags") work as in use_some; batches that don't convert are skipped, batches
-- that reach zero are deleted, and running out of stock just stops quietly (the
-- app shows shortfalls before cooking). Internal: cook_recipe calls it. It is
-- also callable directly by signed-in users; security invoker and the household
-- policies on batches keep it to their own household's stock.

create or replace function public.use_product(
  household_id uuid,
  product_id uuid,
  amount numeric,
  unit text default null
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  product public.products;
  from_unit text := coalesce(unit, 'count');
  target record;
  remaining numeric := amount;
  factor numeric;
  wanted numeric;
  left_over numeric;
begin
  if amount is null or amount <= 0 then
    raise exception 'Enter an amount above 0';
  end if;
  if not exists (select 1 from public.units u where u.code = from_unit) then
    raise exception 'Unknown unit %', from_unit;
  end if;
  select * into product from public.products p
  where p.id = use_product.product_id
    and (p.household_id is null or p.household_id = use_product.household_id);
  if not found then
    raise exception 'Product is not available to this household';
  end if;

  -- Lock the product's batches in one fixed order before planning, so two phones
  -- cooking at once wait for each other instead of deadlocking.
  perform 1 from public.batches b
  where b.product_id = use_product.product_id and b.household_id = use_product.household_id
  order by b.id
  for update;

  for target in
    select b.id, b.quantity, b.unit
    from public.batches b
    where b.product_id = use_product.product_id and b.household_id = use_product.household_id
    order by b.expiry_date asc nulls last, b.created_at, b.id
  loop
    -- How many of this batch's units make one of the amount's units.
    factor := public.unit_factor(
      from_unit, target.unit,
      product.pack_unit, product.pack_contents_amount, product.pack_contents_unit);
    continue when factor is null;

    -- remaining stays unrounded so converting between units leaves no dust.
    wanted := remaining * factor;
    exit when round(wanted, 3) <= 0;
    left_over := greatest(0, round(target.quantity - wanted, 3));
    if left_over > 0 then
      update public.batches set quantity = left_over where id = target.id;
      exit;
    end if;
    delete from public.batches where id = target.id;
    remaining := remaining - target.quantity / factor;
  end loop;
end;
$$;

revoke all on function public.use_product(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.use_product(uuid, uuid, numeric, text) to authenticated;

-- Cooking a recipe ---------------------------------------------------------
-- Logs the cook (as the app's logCook does: the household and cooked_by are
-- filled in by triggers), then for each use remembers the ingredient's match and
-- takes its amount out of stock. Any failure undoes all of it. Returns the new
-- cook's id.
-- uses: [{"ingredient_key": "flour", "product_id": "...", "amount": 2, "unit": "cups"}, ...]
-- A null (or missing) amount only remembers the match; a null unit means 'count'.

create or replace function public.cook_recipe(
  recipe_id uuid,
  cooked_on date,
  rating int,
  notes text,
  uses jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  recipe_household uuid;
  cook uuid;
  item record;
begin
  if rating is not null and rating not between 1 and 5 then
    raise exception 'Pick a rating from 1 to 5';
  end if;
  if cooked_on is null then
    raise exception 'Pick the date you cooked it';
  end if;
  if uses is not null and jsonb_typeof(uses) <> 'array' then
    raise exception 'uses must be a list';
  end if;

  select r.household_id into recipe_household from public.recipes r where r.id = cook_recipe.recipe_id;
  if not found then
    raise exception 'Recipe not found';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(coalesce(uses, '[]')) as u (ingredient_key text, product_id uuid)
    where nullif(trim(u.ingredient_key), '') is null or u.product_id is null
  ) then
    raise exception 'Each use needs an ingredient_key and a product_id';
  end if;

  insert into public.cook_log (recipe_id, cooked_on, rating, notes)
  values (cook_recipe.recipe_id, cooked_on, rating, nullif(trim(notes), ''))
  returning id into cook;

  -- Lock every batch of every product involved in one fixed order up front, so
  -- two cooks using the same products in different order can't deadlock.
  perform 1 from public.batches b
  where b.household_id = recipe_household
    and b.product_id in (
      select u.product_id from jsonb_to_recordset(coalesce(uses, '[]')) as u (product_id uuid))
  order by b.product_id, b.id
  for update;

  for item in
    select lower(regexp_replace(trim(e.item ->> 'ingredient_key'), '\s+', ' ', 'g')) as ingredient_key,
           (e.item ->> 'product_id')::uuid as product_id,
           (e.item ->> 'amount')::numeric as amount,
           nullif(e.item ->> 'unit', '') as unit
    from jsonb_array_elements(coalesce(uses, '[]')) with ordinality as e (item, n)
    order by e.n
  loop
    insert into public.ingredient_matches (household_id, ingredient_key, product_id)
    values (recipe_household, item.ingredient_key, item.product_id)
    on conflict (household_id, ingredient_key)
    do update set product_id = excluded.product_id, updated_at = now();

    if item.amount is not null and item.amount > 0 then
      perform public.use_product(recipe_household, item.product_id, item.amount, item.unit);
    end if;
  end loop;

  return cook;
end;
$$;

revoke all on function public.cook_recipe(uuid, date, int, text, jsonb) from public, anon;
grant execute on function public.cook_recipe(uuid, date, int, text, jsonb) to authenticated;
