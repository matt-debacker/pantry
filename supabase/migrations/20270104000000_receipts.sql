-- Receipt scanning (issue #96), database part: which product a receipt line stood for, and adding
-- a checked receipt to the pantry in one transaction. The receipt's photo, store and date are
-- never stored.
--
-- receipt_key is a line's text as printed, lower-cased, trimmed and with runs of spaces collapsed
-- to one. The app also takes out what changes with every visit, such as a weight.

-- Remembered matches -------------------------------------------------------

create table public.receipt_matches (
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  receipt_key text not null check (receipt_key <> '' and char_length(receipt_key) <= 200),
  product_id uuid not null references public.products (id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (household_id, receipt_key)
);

create index receipt_matches_product_idx on public.receipt_matches (product_id);

create trigger receipt_matches_touch_updated_at
before update on public.receipt_matches
for each row execute function public.touch_updated_at();

-- A match may point only at a product its household can see, as for ingredient_matches.
create trigger receipt_matches_check
before insert or update on public.receipt_matches
for each row execute function public.check_ingredient_match();

alter table public.receipt_matches enable row level security;

create policy "members read receipt matches" on public.receipt_matches for select
  using (public.is_household_member(household_id));
create policy "members add receipt matches" on public.receipt_matches for insert
  with check (public.is_household_member(household_id));
create policy "members edit receipt matches" on public.receipt_matches for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy "members delete receipt matches" on public.receipt_matches for delete
  using (public.is_household_member(household_id));

-- Adding a receipt ---------------------------------------------------------
-- Adds one batch per item, creating the products that are new, remembers which product each
-- receipt line was, and takes the bought items off the shopping list. Any failure undoes all of it.
-- items: [{"name": "Whole milk", "category": "dairy", "quantity": 2, "unit": "L",
--          "location": "fridge", "expiry_date": "2027-01-10", "receipt_keys": ["whl mlk 2l"]}, ...]
-- A name finds the household's own product first, then a shared one, in any case. A household
-- product takes the item's category, as in the add form. A null expiry_date means it doesn't expire.
-- bought: ids of shopping list items; ones already gone are skipped.

create or replace function public.add_receipt(items jsonb, bought uuid[] default '{}')
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  home uuid := public.current_household_id();
  item record;
  product public.products;
  clean_name text;
begin
  if home is null then
    raise exception 'You are not in a household';
  end if;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'Nothing to add';
  end if;
  -- As many lines as scan-receipt can return.
  if jsonb_array_length(items) > 200 then
    raise exception 'Add at most 200 items at a time';
  end if;

  for item in
    select i.* from jsonb_array_elements(items) with ordinality as e (value, n),
      jsonb_to_record(e.value) as i (
        name text, category text, quantity numeric, unit text, location text,
        expiry_date date, receipt_keys text[])
    order by e.n
  loop
    clean_name := trim(item.name);
    if coalesce(clean_name, '') = '' then
      raise exception 'Enter a name';
    end if;
    if item.quantity is null or item.quantity <= 0 then
      raise exception 'Enter an amount above 0 for %', clean_name;
    end if;
    if item.category is null then
      raise exception 'Choose a category for %', clean_name;
    end if;

    select * into product from public.products p
    where lower(trim(p.name)) = lower(clean_name)
      and (p.household_id = home or p.household_id is null)
    order by p.household_id nulls last, p.created_at, p.id
    limit 1;
    if not found then
      insert into public.products (household_id, name, category)
      values (home, clean_name, item.category)
      returning * into product;
    elsif product.household_id is not null and product.category <> item.category then
      update public.products set category = item.category where id = product.id;
    end if;

    insert into public.batches (household_id, product_id, quantity, unit, location, expiry_date)
    values (home, product.id, item.quantity, item.unit, item.location, item.expiry_date);

    insert into public.receipt_matches (household_id, receipt_key, product_id)
    select distinct home, k.key, product.id
    from unnest(item.receipt_keys) as r (raw),
      lateral (select lower(regexp_replace(trim(r.raw), '\s+', ' ', 'g')) as key) k
    where k.key <> ''
    on conflict (household_id, receipt_key)
    do update set product_id = excluded.product_id, updated_at = now();
  end loop;

  delete from public.shopping_list_items s where s.household_id = home and s.id = any (bought);
end;
$$;

revoke all on function public.add_receipt(jsonb, uuid[]) from public, anon;
grant execute on function public.add_receipt(jsonb, uuid[]) to authenticated;
