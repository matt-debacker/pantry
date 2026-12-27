-- Staples (issue #190): things a household always has, such as salt. Recipes
-- count them as in stock, and cooking takes nothing off for them.

create table public.staples (
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  name text not null check (name = trim(name) and char_length(name) between 1 and 100),
  -- "Salt" and "salt" are the same staple.
  name_key text generated always as (lower(name)) stored,
  created_at timestamptz not null default now(),
  primary key (household_id, name_key)
);

alter table public.staples enable row level security;

create policy "members read staples" on public.staples for select
  using (public.is_household_member(household_id));
create policy "members add staples" on public.staples for insert
  with check (public.is_household_member(household_id));
create policy "members delete staples" on public.staples for delete
  using (public.is_household_member(household_id));

-- Live sync between household members' devices.
alter publication supabase_realtime add table public.staples;
