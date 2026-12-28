-- Marks the recipes Claude wrote (issue #243). Null means every other recipe: typed in, imported
-- (source_url and photo_path already say which), or saved before this.
--
-- save_recipe leaves it alone, so the mark survives editing. The app sets it just after the first
-- save.
alter table public.recipes add column source text check (source in ('ai'));
