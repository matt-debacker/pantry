-- Photos of imported recipes (issue #15), in a private Storage bucket. A photo is kept at
-- <household id>/<random id>.jpg, and recipes.photo_path (there since #11) holds that path.
--
-- Supabase doesn't let SQL delete stored files, so nothing here does. Instead the clean-photos
-- Edge Function runs every hour and deletes the photos no recipe uses. That covers a deleted
-- recipe, household or account alike, and a photo whose recipe never got saved.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-photos', 'recipe-photos', false, 3145728, array['image/jpeg']);

-- Members see and add their own household's photos. They can't replace or delete one.
create policy "members read recipe photos" on storage.objects for select to authenticated
  using (
    bucket_id = 'recipe-photos'
    and name ~ ('^' || (select public.current_household_id()) || '/[^/]+\.jpg$')
  );
create policy "members add recipe photos" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'recipe-photos'
    and name ~ ('^' || (select public.current_household_id()) || '/[^/]+\.jpg$')
  );

-- A recipe can only point into its own household's folder, so it can't keep another's photo.
-- Nothing has set photo_path before now, so there are no older rows for this to reject.
alter table public.recipes add constraint recipes_photo_path_check
  check (photo_path is null or photo_path ~ ('^' || household_id || '/[^/]+\.jpg$'));

-- Photos no recipe uses. The app uploads a photo just before it saves the recipe, so new ones
-- are left alone for an hour.
create or replace function public.unused_recipe_photos()
returns setof text
language sql
stable
set search_path = public
as $$
  select o.name from storage.objects o
  where o.bucket_id = 'recipe-photos'
    and o.created_at < now() - interval '1 hour'
    and not exists (select 1 from public.recipes r where r.photo_path = o.name)
  order by o.created_at
  -- The Storage API deletes up to 1000 files a call; the next run takes the rest.
  limit 1000;
$$;

revoke all on function public.unused_recipe_photos() from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.unused_recipe_photos() to service_role;
  end if;
end $$;
