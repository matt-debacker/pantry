-- Households, shared reference data, products and inventory batches.
-- Row-level security scopes household data to the households the signed-in user belongs to.

create extension if not exists pgcrypto;

-- Households --------------------------------------------------------------

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create index household_members_user_id_idx on public.household_members (user_id);

-- security definer so policies can check membership without recursing into
-- household_members' own policies.
create or replace function public.is_household_member(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.household_members
    where household_id = target and user_id = auth.uid()
  );
$$;

-- v1 has one household per person; this picks it so the app can insert rows
-- without passing a household id.
create or replace function public.current_household_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select household_id from public.household_members
  where user_id = auth.uid()
  order by joined_at
  limit 1;
$$;

-- Whoever creates a household becomes its first member.
create or replace function public.add_creator_as_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.household_members (household_id, user_id)
  values (new.id, new.created_by)
  on conflict do nothing;
  return new;
end;
$$;

create trigger households_add_creator
after insert on public.households
for each row execute function public.add_creator_as_member();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Reference data ----------------------------------------------------------
-- One list of units and one of categories, used by every table that needs them.

create table public.units (
  code text primary key,
  label text not null,
  -- Units convert only within the same dimension.
  dimension text not null check (dimension in ('weight', 'volume', 'each')),
  -- Factor to the dimension's base unit (g or ml). Null means it doesn't convert (cans, count).
  to_base numeric,
  -- The spec's inventory units; recipes may also use the others.
  for_inventory boolean not null default false,
  sort_order int not null
);

insert into public.units (code, label, dimension, to_base, for_inventory, sort_order) values
  ('g',     'g',     'weight', 1,       true,  1),
  ('kg',    'kg',    'weight', 1000,    true,  2),
  ('ml',    'ml',    'volume', 1,       true,  3),
  ('L',     'L',     'volume', 1000,    true,  4),
  ('cups',  'cups',  'volume', 236.588, true,  5),
  ('cans',  'cans',  'each',   null,    true,  6),
  ('count', 'count', 'each',   null,    true,  7),
  ('tsp',   'tsp',   'volume', 4.92892, false, 8),
  ('tbsp',  'tbsp',  'volume', 14.7868, false, 9),
  ('oz',    'oz',    'weight', 28.3495, false, 10),
  ('lb',    'lb',    'weight', 453.592, false, 11);

create table public.categories (
  code text primary key,
  label text not null,
  -- Pre-fills the expiry date when a batch is added.
  shelf_life_days int not null check (shelf_life_days > 0),
  sort_order int not null
);

insert into public.categories (code, label, shelf_life_days, sort_order) values
  ('produce',    'Produce',     7,   1),
  ('dairy',      'Dairy',       7,   2),
  ('meat_fish',  'Meat & fish', 3,   3),
  ('bakery',     'Bakery',      5,   4),
  ('frozen',     'Frozen',      90,  5),
  ('dry_goods',  'Dry goods',   365, 6),
  ('canned',     'Canned',      730, 7),
  ('condiments', 'Condiments',  180, 8),
  ('snacks',     'Snacks',      90,  9),
  ('beverages',  'Beverages',   180, 10),
  ('other',      'Other',       30,  11);

-- Products ----------------------------------------------------------------
-- What something is, defined once. household_id null = shared catalogue
-- (filled by barcode lookups); set = a product only that household sees.

create table public.products (
  id uuid primary key default gen_random_uuid(),
  household_id uuid default public.current_household_id()
    references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  brand text,
  category text not null references public.categories (code),
  barcode text,
  package_size numeric(12, 3) check (package_size > 0),
  package_unit text references public.units (code),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((package_size is null) = (package_unit is null))
);

create unique index products_shared_barcode_key on public.products (barcode)
  where household_id is null and barcode is not null;
create unique index products_household_barcode_key on public.products (household_id, barcode)
  where household_id is not null and barcode is not null;
create unique index products_household_name_key
  on public.products (household_id, lower(name), coalesce(lower(brand), ''))
  where household_id is not null;

create trigger products_touch_updated_at
before update on public.products
for each row execute function public.touch_updated_at();

-- Batches -----------------------------------------------------------------
-- A household's stock of a product: one row per purchase, each with its own
-- quantity, unit, location and expiry date.

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  quantity numeric(12, 3) not null check (quantity >= 0),
  unit text not null references public.units (code),
  location text not null check (location in ('pantry', 'fridge', 'freezer')),
  expiry_date date,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index batches_household_expiry_idx on public.batches (household_id, expiry_date);
create index batches_product_idx on public.batches (product_id);

create trigger batches_touch_updated_at
before update on public.batches
for each row execute function public.touch_updated_at();

-- A batch may use only inventory units, and only products its household can see.
create or replace function public.check_batch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.units where code = new.unit and for_inventory) then
    raise exception 'Unit % is not an inventory unit', new.unit;
  end if;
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

create trigger batches_check
before insert or update on public.batches
for each row execute function public.check_batch();

-- Row-level security ------------------------------------------------------

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.units enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.batches enable row level security;

create policy "members read their households"
  on public.households for select
  using (public.is_household_member(id));

create policy "signed-in users create households"
  on public.households for insert
  with check (auth.uid() is not null and created_by = auth.uid());

create policy "members rename their households"
  on public.households for update
  using (public.is_household_member(id))
  with check (public.is_household_member(id));

create policy "members see fellow members"
  on public.household_members for select
  using (public.is_household_member(household_id));

create policy "members leave a household"
  on public.household_members for delete
  using (user_id = auth.uid());

-- Joining by invite link or email is a later change; it will add members through
-- a security definer function rather than a direct insert policy.

-- Reference data is read-only to the app and changes only through migrations.
create policy "signed-in users read units"
  on public.units for select
  using (auth.uid() is not null);

create policy "signed-in users read categories"
  on public.categories for select
  using (auth.uid() is not null);

-- Shared products are readable by everyone signed in and written only by the
-- barcode lookup function (service role). Household products follow membership.
create policy "read shared and own household products"
  on public.products for select
  using (household_id is null or public.is_household_member(household_id));

create policy "members add household products"
  on public.products for insert
  with check (household_id is not null and public.is_household_member(household_id));

create policy "members edit household products"
  on public.products for update
  using (household_id is not null and public.is_household_member(household_id))
  with check (household_id is not null and public.is_household_member(household_id));

create policy "members delete household products"
  on public.products for delete
  using (household_id is not null and public.is_household_member(household_id));

create policy "members read batches"
  on public.batches for select
  using (public.is_household_member(household_id));

create policy "members add batches"
  on public.batches for insert
  with check (public.is_household_member(household_id));

create policy "members edit batches"
  on public.batches for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy "members delete batches"
  on public.batches for delete
  using (public.is_household_member(household_id));

-- Live sync between household members' devices.
alter publication supabase_realtime add table public.batches, public.products;
