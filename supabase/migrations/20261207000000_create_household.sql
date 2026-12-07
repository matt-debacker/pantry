-- First-household flow: a signed-in person with no household names one, and
-- becomes its first member.
--
-- Done in one security definer function rather than a plain insert, because the
-- creator only becomes a member in the after-insert trigger, so a direct
-- insert ... returning can't read back the row it just made.

create or replace function public.create_household(household_name text)
returns public.households
language plpgsql
security definer
set search_path = public
as $$
declare
  created public.households;
begin
  if auth.uid() is null then
    raise exception 'Sign in to create a household';
  end if;
  if coalesce(trim(household_name), '') = '' then
    raise exception 'Enter a name for your household';
  end if;
  -- v1 keeps each person in one household. The lock serialises concurrent calls
  -- for the same person (a double tap, two tabs) so both can't pass the check.
  perform pg_advisory_xact_lock(hashtext('create_household:' || auth.uid()::text));
  if exists (select 1 from public.household_members where user_id = auth.uid()) then
    raise exception 'You already belong to a household';
  end if;

  insert into public.households (name, created_by)
  values (trim(household_name), auth.uid())
  returning * into created;

  return created;
end;
$$;

revoke all on function public.create_household(text) from public, anon;
grant execute on function public.create_household(text) to authenticated;

-- Households are made only through create_household, which enforces one per person.
drop policy if exists "signed-in users create households" on public.households;
