-- Tags on a recipe, such as "Vegan" or "Thai" (issue #305).

-- Up to 10 tags of 1 to 40 characters. A function, as a check constraint can't hold a subquery.
create or replace function public.valid_recipe_tags(tags text[])
returns boolean
language sql
immutable
set search_path = public
as $$
  select cardinality(tags) <= 10
    and not exists (
      select 1 from unnest(tags) as tag (value)
      where tag.value is null or char_length(tag.value) not between 1 and 40
    )
$$;

alter table public.recipes
  add column tags text[] not null default '{}' check (public.valid_recipe_tags(tags));

-- As before, plus the recipe's tags. Null, or left out, keeps the tags the recipe has: an app from
-- before tags doesn't send them. Tags are trimmed, and blank and repeated ones (in any case) dropped.
-- Dropped and made again, as a new parameter would otherwise make a second save_recipe.
drop function public.save_recipe(uuid, text, text[], jsonb);

create function public.save_recipe(
  recipe_id uuid,
  title text,
  steps text[],
  ingredients jsonb,
  tags text[] default null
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
  if tags is not null then
    tags := array(
      select first.value from (
        select distinct on (lower(clean.value)) clean.value, clean.n
        from (
          select trim(regexp_replace(tag.value, '\s+', ' ', 'g')) as value, tag.n
          from unnest(tags) with ordinality as tag (value, n)
        ) as clean
        where clean.value <> ''
        order by lower(clean.value), clean.n
      ) as first
      order by first.n
    );
  end if;

  if saved is null then
    insert into public.recipes (title, steps, tags)
    values (save_recipe.title, save_recipe.steps, coalesce(save_recipe.tags, '{}'))
    returning id into saved;
  else
    update public.recipes r
    set title = save_recipe.title, steps = save_recipe.steps,
        tags = coalesce(save_recipe.tags, r.tags)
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

revoke all on function public.save_recipe(uuid, text, text[], jsonb, text[]) from public, anon;
grant execute on function public.save_recipe(uuid, text, text[], jsonb, text[]) to authenticated;
