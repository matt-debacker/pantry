-- Named parts of a recipe's ingredient list, such as "Curd" and "Batter" (issue #281).
-- Null means the ingredient is in no section, as every ingredient is before this.

alter table public.recipe_ingredients
  add column section text check (char_length(section) between 1 and 100);

-- As before, plus each ingredient's section:
-- ingredients: [{"name": "sugar", "amount": 150, "unit": "g", "section": "Curd"}, ...]
-- A null or empty section means none. An app from before sections doesn't send the key at all, so
-- without it an ingredient keeps the section it had.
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
  items jsonb := coalesce(ingredients, '[]');
  -- The section each ingredient without the key had, by its place in the list.
  kept jsonb := '{}';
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
    kept := public.kept_sections(saved, items);
    delete from public.recipe_ingredients i where i.recipe_id = saved;
  end if;

  insert into public.recipe_ingredients (recipe_id, position, name, amount, unit, note, section)
  select saved, item.ordinality::int, trim(item.value ->> 'name'),
         (item.value ->> 'amount')::numeric,
         nullif(item.value ->> 'unit', ''),
         nullif(trim(item.value ->> 'note'), ''),
         case when item.value ? 'section' then nullif(trim(item.value ->> 'section'), '')
              else kept ->> item.ordinality::text end
  from jsonb_array_elements(items) with ordinality as item;

  return saved;
end;
$$;

-- For save_recipe: the sections of a saved recipe's ingredients, matched to the ones replacing them
-- by name. Gives {"<place in items>": "<section>"} for the items that don't say their section.
-- When a name is there more than once ("sugar" for the curd and for the batter), unchanged lines are
-- matched first, then the rest in order. The older app keeps the order and adds at the end.
create or replace function public.kept_sections(saved uuid, items jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  kept jsonb := '{}';
  used int[] := '{}';
  -- Old positions of the items matched so far, by place in items.
  matched jsonb := '{}';
  pair record;
  item record;
  found_at int;
  found_section text;
begin
  if not exists (
    select 1 from public.recipe_ingredients i where i.recipe_id = saved and i.section is not null
  ) then
    return kept;
  end if;

  -- Unchanged lines, as many now as before: the first is the first, the second the second.
  for pair in
    with was as (
      select i.position, i.section, line.key,
             row_number() over (partition by line.key order by i.position) as nth,
             count(*) over (partition by line.key) as times
      from public.recipe_ingredients i,
           lateral (select jsonb_build_array(lower(i.name), i.amount::float8, i.unit, i.note)) as line (key)
      where i.recipe_id = saved
    ), now as (
      select n.ordinality as place, line.key,
             row_number() over (partition by line.key order by n.ordinality) as nth,
             count(*) over (partition by line.key) as times
      from jsonb_array_elements(items) with ordinality as n (value, ordinality),
           lateral (select jsonb_build_array(
             lower(trim(n.value ->> 'name')),
             round((n.value ->> 'amount')::numeric, 3)::float8,
             nullif(n.value ->> 'unit', ''),
             nullif(trim(n.value ->> 'note'), '')
           )) as line (key)
    )
    select now.place, was.position, was.section
    from now join was using (key, nth, times)
  loop
    used := used || pair.position;
    matched := matched || jsonb_build_object(pair.place, pair.position);
    kept := kept || jsonb_build_object(pair.place, pair.section);
  end loop;

  -- The rest by name: an unchanged line first, then the next one after the line above.
  for item in
    select n.ordinality as place, n.value from jsonb_array_elements(items) with ordinality as n (value, ordinality)
    where not matched ? n.ordinality::text
    order by n.ordinality
  loop
    select i.position, i.section into found_at, found_section
    from public.recipe_ingredients i
    where i.recipe_id = saved
      and i.position <> all (used)
      and lower(i.name) = lower(trim(item.value ->> 'name'))
    order by
      (i.amount is not distinct from round((item.value ->> 'amount')::numeric, 3)
        and i.unit is not distinct from nullif(item.value ->> 'unit', '')
        and i.note is not distinct from nullif(trim(item.value ->> 'note'), '')) desc,
      i.position > coalesce((
        select m.value::int from jsonb_each_text(matched) m
        where m.key::int < item.place order by m.key::int desc limit 1
      ), 0) desc,
      i.position
    limit 1;
    if found then
      used := used || found_at;
      matched := matched || jsonb_build_object(item.place, found_at);
      kept := kept || jsonb_build_object(item.place, found_section);
    end if;
  end loop;
  return kept;
end;
$$;

revoke all on function public.kept_sections(uuid, jsonb) from public, anon;
grant execute on function public.kept_sections(uuid, jsonb) to authenticated;
