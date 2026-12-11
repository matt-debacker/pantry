-- Editing a shopping list line in one transaction (issue #13).
--
-- A line on the Shopping screen can stand for several rows: the same item needed
-- by two recipes. Editing it changes every row's name and unit, and each row's
-- own amount. Doing that in one call means a failure part way leaves nothing
-- changed, instead of a line that is half edited.
-- edits: [{"id": "...", "name": "flour", "amount": 2, "unit": "cups"}, ...]
-- Rows already gone (deleted on another phone) are skipped, like a plain update.
-- security invoker: row-level security limits it to the caller's household, and
-- the table's checks and triggers apply to each row as usual.

create or replace function public.edit_shopping_items(edits jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  edit jsonb;
  clean_name text;
begin
  for edit in select value from jsonb_array_elements(coalesce(edits, '[]'))
  loop
    clean_name := trim(edit ->> 'name');
    if clean_name is null or clean_name = '' then
      raise exception 'Enter what to buy';
    end if;
    update public.shopping_list_items i
    set name = clean_name,
        amount = (edit ->> 'amount')::numeric,
        unit = nullif(edit ->> 'unit', '')
    where i.id = (edit ->> 'id')::uuid;
  end loop;
end;
$$;

revoke all on function public.edit_shopping_items(jsonb) from public, anon;
grant execute on function public.edit_shopping_items(jsonb) to authenticated;
