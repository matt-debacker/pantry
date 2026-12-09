-- Pack contents (issue #38): a product can say what one package holds, such
-- as "1 box = 20 bags" or "1 pack = 6 cans". "Used some" then converts between
-- the pack unit and the contents unit for that product only.
--
-- src/inventory/reference.ts (unitFactor) holds the same rules for the app.

alter table public.products
  add column pack_unit text references public.units (code),
  add column pack_contents_amount numeric(12, 3) check (pack_contents_amount > 0),
  add column pack_contents_unit text references public.units (code),
  add constraint products_pack_contents_check check (
    (pack_unit is null and pack_contents_amount is null and pack_contents_unit is null)
    or (pack_unit is not null and pack_contents_amount is not null
        and pack_contents_unit is not null and pack_unit <> pack_contents_unit)
  );

-- How many `to_code` units make one `from_code` unit, or null when they don't
-- convert. Units of one dimension convert by their factors (kg to g). With a
-- pack, the pack unit converts to its contents unit, and to anything that
-- converts to the contents unit (box of 500 g to kg).
create or replace function public.unit_factor(
  from_code text,
  to_code text,
  pack_unit text default null,
  pack_amount numeric default null,
  pack_contents_unit text default null
)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  from_u public.units;
  to_u public.units;
  contents public.units;
  from_in numeric;
  to_in numeric;
begin
  if from_code = to_code then
    return 1;
  end if;
  select * into from_u from public.units where code = from_code;
  select * into to_u from public.units where code = to_code;
  if from_u.dimension = to_u.dimension and from_u.to_base is not null and to_u.to_base is not null then
    return from_u.to_base / to_u.to_base;
  end if;
  if pack_unit is null then
    return null;
  end if;

  -- Express both units in the contents unit, then divide.
  select * into contents from public.units where code = pack_contents_unit;
  from_in := case
    when from_code = pack_unit then pack_amount
    when from_code = contents.code then 1
    when from_u.dimension = contents.dimension
      and from_u.to_base is not null and contents.to_base is not null
      then from_u.to_base / contents.to_base
  end;
  to_in := case
    when to_code = pack_unit then pack_amount
    when to_code = contents.code then 1
    when to_u.dimension = contents.dimension
      and to_u.to_base is not null and contents.to_base is not null
      then to_u.to_base / contents.to_base
  end;
  return from_in / to_in;
end;
$$;

-- use_some as before, but converting with unit_factor and the product's pack.
create or replace function public.use_some(batch_id uuid, amount numeric)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  chosen public.batches;
  product public.products;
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
  select * into product from public.products p where p.id = chosen.product_id;

  for target in
    select b.id, b.quantity, b.unit, b.id = chosen.id as is_chosen
    from public.batches b
    where b.product_id = chosen.product_id and b.household_id = chosen.household_id
    order by b.id = chosen.id desc, b.expiry_date asc nulls last, b.created_at, b.id
  loop
    -- How many of this batch's units make one of the chosen batch's units.
    factor := case when target.is_chosen then 1 else public.unit_factor(
      chosen.unit, target.unit,
      product.pack_unit, product.pack_contents_amount, product.pack_contents_unit) end;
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

revoke all on function public.use_some(uuid, numeric) from public, anon;
grant execute on function public.use_some(uuid, numeric) to authenticated;
