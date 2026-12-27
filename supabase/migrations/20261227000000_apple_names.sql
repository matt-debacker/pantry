-- Names for people who use Sign in with Apple (#153).
--
-- Apple gives the app a person's name only once, and outside the sign-in token, so the app saves
-- it to the account just after the first sign-in. By then the profile already exists.

-- As before, but the start of a Hide My Email address is random, so it's no name.
create or replace function public.display_name_for(meta jsonb, email text)
returns text
language sql
immutable
as $$
  select left(coalesce(
    nullif(trim(meta ->> 'full_name'), ''),
    nullif(trim(meta ->> 'name'), ''),
    case
      when email ilike '%@privaterelay.appleid.com' or email ilike '%@private.icloud.com' then null
      else nullif(split_part(email, '@', 1), '')
    end,
    'Member'
  ), 100);
$$;

-- Uses a name that arrives after sign-up. An account that already had one keeps it, and so does a
-- profile whose name isn't the one made up at sign-up.
create or replace function public.name_profile_later()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set display_name = public.display_name_for(new.raw_user_meta_data, new.email)
  where id = new.id
    and display_name = public.display_name_for(old.raw_user_meta_data, old.email);
  return new;
end;
$$;

create trigger on_auth_user_named
after update of raw_user_meta_data on auth.users
for each row
when (
  coalesce(trim(old.raw_user_meta_data ->> 'full_name'), trim(old.raw_user_meta_data ->> 'name'), '') = ''
  and coalesce(trim(new.raw_user_meta_data ->> 'full_name'), trim(new.raw_user_meta_data ->> 'name'), '') <> ''
)
execute function public.name_profile_later();

revoke execute on function public.name_profile_later() from public, anon, authenticated;
