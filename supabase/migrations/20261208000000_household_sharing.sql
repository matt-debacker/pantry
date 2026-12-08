-- Household sharing: display names, single-use invite links, joining and leaving.
--
-- Every member has equal rights, and a person can only remove themselves.
-- The schema still allows more than one household per person; the app keeps
-- people in one by leaving the old household when they accept an invite.

-- Profiles ----------------------------------------------------------------
-- The app can't read auth.users, so fellow members' names live here.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 100),
  created_at timestamptz not null default now()
);

-- Google's full name, else the part of the email before the @.
create or replace function public.display_name_for(meta jsonb, email text)
returns text
language sql
immutable
as $$
  select left(coalesce(
    nullif(trim(meta ->> 'full_name'), ''),
    nullif(trim(meta ->> 'name'), ''),
    nullif(split_part(email, '@', 1), ''),
    'Member'
  ), 100);
$$;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, public.display_name_for(new.raw_user_meta_data, new.email))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.create_profile_for_new_user();

-- People who signed up before this migration.
insert into public.profiles (id, display_name)
select id, public.display_name_for(raw_user_meta_data, email) from auth.users
on conflict (id) do nothing;

-- True when the signed-in person and `other` are in a household together.
create or replace function public.shares_household(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members mine
    join public.household_members theirs using (household_id)
    where mine.user_id = auth.uid() and theirs.user_id = other
  );
$$;

alter table public.profiles enable row level security;

create policy "read own and fellow members' profiles"
  on public.profiles for select
  using (id = auth.uid() or public.shares_household(id));

-- Invites -----------------------------------------------------------------
-- One row per invite link. A link works once, for 7 days, unless cancelled.

create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  code text not null unique default encode(gen_random_bytes(16), 'hex'),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  cancelled_at timestamptz
);

create index household_invites_household_idx on public.household_invites (household_id);

alter table public.household_invites enable row level security;

-- Members see their household's invites (to list and re-share them). Invites
-- are created, cancelled and accepted only through the functions below.
create policy "members read their household's invites"
  on public.household_invites for select
  using (public.is_household_member(household_id));

create or replace function public.invite_status(invite public.household_invites)
returns text
language sql
stable
as $$
  select case
    when invite.accepted_at is not null then 'used'
    when invite.cancelled_at is not null then 'cancelled'
    when invite.expires_at <= now() then 'expired'
    else 'valid'
  end;
$$;

create or replace function public.create_invite(target_household uuid)
returns public.household_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  created public.household_invites;
begin
  if not public.is_household_member(target_household) then
    raise exception 'You are not a member of this household';
  end if;
  insert into public.household_invites (household_id, created_by)
  values (target_household, auth.uid())
  returning * into created;
  return created;
end;
$$;

create or replace function public.cancel_invite(invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.household_invites
  set cancelled_at = now()
  where id = invite_id
    and public.is_household_member(household_id)
    and accepted_at is null
    and cancelled_at is null;
  if not found then
    raise exception 'This invite can''t be cancelled';
  end if;
end;
$$;

-- What the join page shows before the person accepts. Anyone signed in who has
-- the code may see the household's name and who sent it.
create or replace function public.invite_preview(invite_code text)
returns table (
  household_id uuid,
  household_name text,
  invited_by text,
  status text,
  already_member boolean,
  current_household_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    h.id,
    h.name,
    p.display_name,
    public.invite_status(i),
    public.is_household_member(h.id),
    (select ch.name from public.household_members cm
       join public.households ch on ch.id = cm.household_id
     where cm.user_id = auth.uid() and cm.household_id <> h.id
     order by cm.joined_at limit 1)
  from public.household_invites i
  join public.households h on h.id = i.household_id
  left join public.profiles p on p.id = i.created_by
  where i.code = invite_code;
$$;

-- Removes the signed-in person from a household; the last one out deletes it
-- along with its products, batches and invites.
create or replace function public.leave_household(target_household uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to leave a household';
  end if;
  perform 1 from public.households where id = target_household for update;
  delete from public.household_members
  where household_id = target_household and user_id = auth.uid();
  if not found then
    raise exception 'You are not a member of this household';
  end if;
  if not exists (select 1 from public.household_members where household_id = target_household) then
    -- Batches first: they restrict deleting the products they use.
    delete from public.batches where household_id = target_household;
    delete from public.households where id = target_household;
  end if;
end;
$$;

-- Joins the invite's household, leaving any other household first.
create or replace function public.accept_invite(invite_code text)
returns public.households
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.household_invites;
  other uuid;
  joined public.households;
begin
  if auth.uid() is null then
    raise exception 'Sign in to join a household';
  end if;
  -- Same lock as create_household, so a join and a create can't race.
  perform pg_advisory_xact_lock(hashtext('create_household:' || auth.uid()::text));

  select * into invite from public.household_invites where code = invite_code for update;
  if not found then
    raise exception 'This invite link isn''t valid';
  end if;

  -- Lock every household involved in id order, so two people swapping into
  -- each other's households wait for each other instead of deadlocking.
  perform 1 from public.households
  where id = invite.household_id
     or id in (select household_id from public.household_members where user_id = auth.uid())
  order by id
  for update;

  select * into joined from public.households where id = invite.household_id;
  if public.is_household_member(invite.household_id) then
    -- Already in: leave the invite unused for someone else.
    return joined;
  end if;

  case public.invite_status(invite)
    when 'used' then raise exception 'This invite link has already been used';
    when 'cancelled' then raise exception 'This invite link was cancelled';
    when 'expired' then raise exception 'This invite link has expired';
    else null;
  end case;

  for other in
    select household_id from public.household_members where user_id = auth.uid()
  loop
    perform public.leave_household(other);
  end loop;

  insert into public.household_members (household_id, user_id)
  values (invite.household_id, auth.uid());

  update public.household_invites
  set accepted_by = auth.uid(), accepted_at = now()
  where id = invite.id;

  return joined;
end;
$$;

revoke all on function public.create_invite(uuid) from public, anon;
revoke all on function public.cancel_invite(uuid) from public, anon;
revoke all on function public.invite_preview(text) from public, anon;
revoke all on function public.leave_household(uuid) from public, anon;
revoke all on function public.accept_invite(text) from public, anon;
grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.cancel_invite(uuid) to authenticated;
grant execute on function public.invite_preview(text) to authenticated;
grant execute on function public.leave_household(uuid) to authenticated;
grant execute on function public.accept_invite(text) to authenticated;

-- Leaving goes through leave_household, which also cleans up an empty household.
drop policy if exists "members leave a household" on public.household_members;

-- Live updates for renames and the pending invites list (an accepted invite
-- means someone joined). household_members is left out on purpose: Supabase
-- sends delete events to every subscriber regardless of RLS, which would show
-- everyone who left which household. The app re-checks membership on focus.
alter publication supabase_realtime add table public.households, public.household_invites;
