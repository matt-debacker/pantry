-- Deleting an account (#153). The delete-account Edge Function calls delete_account once it
-- knows who is asking; the app can't call it.

-- As before, but the author can now be cleared when their account is deleted. That update comes
-- from the foreign key's own trigger, so it runs at depth 2; one a person makes runs at depth 1
-- and still can't change the author. Without this, the row kept pointing at a deleted account.
create or replace function public.keep_author()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  author text := tg_argv[0];
  stamped jsonb;
begin
  if tg_op = 'INSERT' then
    stamped := jsonb_build_object(author, auth.uid());
  else
    if to_jsonb(new) ->> author is null and pg_trigger_depth() > 1 then
      stamped := jsonb_build_object(author, null);
    else
      stamped := jsonb_build_object(author, to_jsonb(old) -> author);
    end if;
    if tg_table_name = 'recipes' then
      stamped := stamped || jsonb_build_object('household_id', old.household_id);
    end if;
  end if;
  new := jsonb_populate_record(new, stamped);
  return new;
end;
$$;

-- Deletes a person's account in one transaction, so a failure leaves everything as it was.
-- A household nobody else is in goes too. A shared one stays with what they added, without their
-- name, unless they asked for their recipes to go. Their profile, digest settings, notification
-- sign-ups and memberships go with the account.
create or replace function public.delete_account(member uuid, also_recipes boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  home uuid;
begin
  -- The same locks as accept_invite, so joining or leaving at the same moment waits.
  perform pg_advisory_xact_lock(hashtext('create_household:' || member::text));
  perform 1 from public.households
  where id in (select household_id from public.household_members where user_id = member)
  order by id
  for update;

  for home in select household_id from public.household_members where user_id = member loop
    if exists (
      select 1 from public.household_members where household_id = home and user_id <> member
    ) then
      if also_recipes then
        -- Their ingredients and cook history go with them.
        delete from public.recipes where household_id = home and created_by = member;
      end if;
    else
      -- Batches first: they restrict deleting the products they use.
      delete from public.batches where household_id = home;
      delete from public.households where id = home;
    end if;
  end loop;

  delete from auth.users where id = member;
  if not found then
    raise exception 'This account doesn''t exist';
  end if;
end;
$$;

revoke all on function public.delete_account(uuid, boolean) from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.delete_account(uuid, boolean) to service_role;
  end if;
end $$;
