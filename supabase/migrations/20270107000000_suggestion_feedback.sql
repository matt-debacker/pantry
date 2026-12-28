-- Feedback on recipe suggestions (issue #93): more like this, less like this, and
-- not tonight, on a saved recipe or on an idea Claude wrote.

-- So feedback can only point at a call its own household made.
alter table public.ai_calls add constraint ai_calls_id_household_key unique (id, household_id);

create table public.suggestion_feedback (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household_id()
    references public.households (id) on delete cascade,
  member_id uuid default auth.uid() references auth.users (id) on delete set null,
  -- The saved recipe it is about; null for an idea, which is known by its title.
  recipe_id uuid references public.recipes (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  kind text not null check (kind in ('up', 'down', 'not_tonight')),
  reason text check (reason in ('too_long', 'not_our_taste', 'too_much_to_buy')),
  -- The AI call that wrote the idea, which has its model and effort.
  suggestion_log_id uuid,
  -- For an idea turned down: the recipe and what was sent to get it, to build an
  -- evaluation case from. The call log doesn't keep either.
  context jsonb check (octet_length(context::text) <= 200000),
  created_at timestamptz not null default now(),
  check (reason is null or kind = 'down'),
  foreign key (suggestion_log_id, household_id)
    references public.ai_calls (id, household_id) on delete set null (suggestion_log_id)
);

create index suggestion_feedback_household_idx
  on public.suggestion_feedback (household_id, created_at desc);
create index suggestion_feedback_recipe_idx on public.suggestion_feedback (recipe_id);

create trigger suggestion_feedback_keep_author
before insert or update on public.suggestion_feedback
for each row execute function public.keep_author('member_id');

-- A change of mind is a delete and a new row, so there is no update policy.
alter table public.suggestion_feedback enable row level security;

create policy "members read suggestion feedback" on public.suggestion_feedback for select
  using (public.is_household_member(household_id));
create policy "members give suggestion feedback" on public.suggestion_feedback for insert
  with check (
    public.is_household_member(household_id)
    and (
      recipe_id is null
      or exists (
        select 1 from public.recipes r
        where r.id = recipe_id and r.household_id = suggestion_feedback.household_id
      )
    )
  );
create policy "members take back suggestion feedback" on public.suggestion_feedback for delete
  using (public.is_household_member(household_id));

alter publication supabase_realtime add table public.suggestion_feedback;
