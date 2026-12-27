-- Where a household last kept each of its products (issue #127), so adding one
-- again starts there. Batches are deleted once used up, so the product
-- remembers it. Null until the product has been stocked.

alter table public.products
  add column last_location text check (last_location in ('pantry', 'fridge', 'freezer'));

-- security invoker: row-level security leaves shared products as they are.
create or replace function public.remember_location()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Saving an edit sends every field; only a real move counts.
  if tg_op = 'UPDATE' and new.location = old.location and new.product_id = old.product_id then
    return null;
  end if;
  update public.products set last_location = new.location
  where id = new.product_id
    and household_id = new.household_id
    and last_location is distinct from new.location;
  return null;
end;
$$;

create trigger batches_remember_location
after insert or update of location, product_id on public.batches
for each row execute function public.remember_location();

-- Products in stock now start from their newest batch.
update public.products p set last_location = newest.location
from (
  select distinct on (product_id, household_id) product_id, household_id, location
  from public.batches
  order by product_id, household_id, created_at desc
) newest
where newest.product_id = p.id and newest.household_id = p.household_id;
