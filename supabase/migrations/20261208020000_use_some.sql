-- "Used some": takes an amount off a batch in one transaction.
--
-- The amount, in the chosen batch's unit, comes off that batch first. Anything
-- left over spills into the product's other batches, soonest expiring first,
-- converting units where they convert (kg to g, L to ml). Batches in a unit
-- that can't convert (cans when the amount is in g) are skipped. Batches that
-- reach zero are deleted. Using more than is in stock empties every batch the
-- amount can reach.
--
-- Doing it here rather than in the app means a failure part way leaves nothing
-- changed, and the row locks stop two phones from overwriting each other.
-- security invoker: row-level security still limits it to the caller's household.
-- src/inventory/consume.ts holds the same rules for the app's offline store.

create or replace function public.use_some(batch_id uuid, amount numeric)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  chosen public.batches;
  from_unit public.units;
  target record;
  remaining numeric := amount;
  factor numeric;
  wanted numeric;
  left_over numeric;
begin
  if amount is null or amount <= 0 then
    raise exception 'Enter an amount above 0';
  end if;

  select * into chosen from public.batches b where b.id = use_some.batch_id;
  if not found then
    raise exception 'That item is no longer in the inventory';
  end if;
  -- Lock all of the product's batches in one fixed order before planning, so two
  -- phones using different batches of the same product wait instead of deadlocking.
  perform 1 from public.batches b
  where b.product_id = chosen.product_id and b.household_id = chosen.household_id
  order by b.id
  for update;
  -- Read the chosen batch again now that it is locked: it may have just changed.
  select * into chosen from public.batches b where b.id = use_some.batch_id;
  if not found then
    raise exception 'That item is no longer in the inventory';
  end if;
  select * into from_unit from public.units where code = chosen.unit;

  for target in
    select b.id, b.quantity, b.unit, u.dimension, u.to_base, b.id = chosen.id as is_chosen
    from public.batches b
    join public.units u on u.code = b.unit
    where b.product_id = chosen.product_id and b.household_id = chosen.household_id
    order by b.id = chosen.id desc, b.expiry_date asc nulls last, b.created_at, b.id
  loop
    -- How many of this batch's units make one of the chosen batch's units.
    if target.is_chosen or target.unit = from_unit.code then
      factor := 1;
    elsif target.dimension = from_unit.dimension
      and target.to_base is not null and from_unit.to_base is not null then
      factor := from_unit.to_base / target.to_base;
    else
      continue;
    end if;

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

revoke all on function public.use_some(uuid, numeric) from public, anon;
grant execute on function public.use_some(uuid, numeric) to authenticated;
