-- Household invites as notifications (issue #177).
--
-- A member can invite someone by the email on their account. If there is such an
-- account it gets a notification; the inviter gets the same answer either way, so
-- an invite can't be used to find out who has an account. When anyone joins, the
-- other members get a notification. A function sends the pushes (see
-- claim_unsent_notifications).

alter table public.household_invites
  add column invited_email text check (char_length(invited_email) <= 320);

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('expiry_digest', 'household_invite', 'member_joined'));
-- For the two new kinds source_key is the invite's id, and data is
--   household_invite: {"household_name", "invited_by", "code", "expires_at"}
--   member_joined: {"name", "household_name"}

-- When a push was handed to the sender. Digests are pushed by their own job.
alter table public.notifications add column push_claimed_at timestamptz;

-- Declining an invite removes its notification. The invite itself stays, so the
-- inviter isn't told that the account exists.
create policy "members remove their own notifications"
  on public.notifications for delete
  using (user_id = auth.uid());
grant delete on public.notifications to authenticated;

create or replace function public.invite_by_email(target_household uuid, email text)
returns public.household_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  address text := lower(trim(invite_by_email.email));
  invite public.household_invites;
begin
  if not public.is_household_member(target_household) then
    raise exception 'You are not a member of this household';
  end if;
  if address is null or address !~ '^[^@[:space:]]+@[^@[:space:]]+$' or char_length(address) > 320 then
    raise exception 'Enter an email address';
  end if;
  -- One at a time per person, so a double tap or a burst can't pass the checks below.
  perform pg_advisory_xact_lock(hashtext('invite_by_email:' || auth.uid()::text));

  if exists (
    select 1 from public.household_members m join auth.users u on u.id = m.user_id
    where m.household_id = target_household and lower(u.email) = address
  ) then
    raise exception 'They are already in your household';
  end if;

  -- Asking again while an invite is open returns it, without another push.
  select * into invite from public.household_invites i
  where i.household_id = target_household and i.invited_email = address
    and public.invite_status(i) = 'valid'
  limit 1;
  if found then
    return invite;
  end if;

  if (select count(*) from public.household_invites i
      where i.created_by = auth.uid() and i.invited_email is not null
        and i.created_at > now() - interval '1 day') >= 10 then
    raise exception 'You''ve sent a lot of invites today. Try again tomorrow, or share an invite code';
  end if;

  insert into public.household_invites (household_id, created_by, invited_email)
  values (target_household, auth.uid(), address)
  returning * into invite;

  insert into public.notifications (user_id, kind, source_key, data)
  select u.id, 'household_invite', invite.id::text,
         jsonb_build_object('household_name', h.name, 'invited_by', p.display_name,
                            'code', invite.code, 'expires_at', invite.expires_at)
  from auth.users u
  join public.households h on h.id = target_household
  left join public.profiles p on p.id = auth.uid()
  -- Only the address's real owner, not someone who signed up with it and never proved it.
  where lower(u.email) = address and u.email_confirmed_at is not null;

  return invite;
end;
$$;

revoke all on function public.invite_by_email(uuid, text) from public, anon;
grant execute on function public.invite_by_email(uuid, text) to authenticated;

-- An invite that was used, cancelled or deleted has nothing left to answer.
create or replace function public.drop_answered_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications where kind = 'household_invite' and source_key = old.id::text;
  return null;
end;
$$;

revoke all on function public.drop_answered_invite() from public, anon, authenticated;

create trigger household_invites_drop_answered
after update of accepted_at, cancelled_at or delete on public.household_invites
for each row execute function public.drop_answered_invite();

-- As before, and also drops who joined the household the member is leaving.
create or replace function public.drop_digests_on_leaving()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications
  where user_id = old.user_id and kind in ('expiry_digest', 'member_joined');
  return null;
end;
$$;

-- As before, and also tells the other members who joined.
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

  insert into public.notifications (user_id, kind, source_key, data)
  select m.user_id, 'member_joined', invite.id::text,
         jsonb_build_object('name', coalesce(p.display_name, 'Someone'),
                            'household_name', joined.name)
  from public.household_members m
  left join public.profiles p on p.id = auth.uid()
  where m.household_id = joined.id and m.user_id <> auth.uid();

  return joined;
end;
$$;

-- Called by the send-notifications function with the service role. Hands over each
-- invite notification that hasn't been pushed, once, unless it was already read or
-- is more than a day old. Claiming first means two overlapping runs never push twice; a
-- push that then fails isn't tried again, as the notification is in the app anyway.
create or replace function public.claim_unsent_notifications()
returns table (user_id uuid, kind text, source_key text, data jsonb)
language sql
set search_path = public
as $$
  update public.notifications n
  set push_claimed_at = now()
  where n.kind in ('household_invite', 'member_joined')
    and n.push_claimed_at is null
    and n.read_at is null
    and n.created_at > now() - interval '1 day'
  returning n.user_id, n.kind, n.source_key, n.data;
$$;

revoke all on function public.claim_unsent_notifications() from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_unsent_notifications() to service_role;
  end if;
end $$;
