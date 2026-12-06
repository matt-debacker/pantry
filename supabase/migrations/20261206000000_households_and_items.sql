-- Households, their members, and pantry items (one row per batch).
-- Row-level security scopes every row to the households the signed-in user belongs to.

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

-- Helpers -----------------------------------------------------------------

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

-- v1 has one household per person; this picks it so the app can insert items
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

-- Items -------------------------------------------------------------------

create table public.items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  quantity numeric(12, 3) not null check (quantity >= 0),
  unit text not null check (unit in ('g', 'kg', 'ml', 'L', 'cups', 'cans', 'count')),
  location text not null check (location in ('pantry', 'fridge', 'freezer')),
  category text not null check (
    category in (
      'produce', 'dairy', 'meat_fish', 'bakery', 'frozen', 'dry_goods',
      'canned', 'condiments', 'snacks', 'beverages', 'other'
    )
  ),
  expiry_date date,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index items_household_expiry_idx on public.items (household_id, expiry_date);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger items_touch_updated_at
before update on public.items
for each row execute function public.touch_updated_at();

-- Row-level security ------------------------------------------------------

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.items enable row level security;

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

create policy "members read items"
  on public.items for select
  using (public.is_household_member(household_id));

create policy "members add items"
  on public.items for insert
  with check (public.is_household_member(household_id));

create policy "members edit items"
  on public.items for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy "members delete items"
  on public.items for delete
  using (public.is_household_member(household_id));

-- Live sync between household members' devices.
alter publication supabase_realtime add table public.items;
