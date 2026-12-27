-- In-app notifications (issue #176).
--
-- The digest push only says how many items expire. The list itself is kept here,
-- for the app's Notifications screen. claim_due_digests saves it in the same
-- statement that claims the digest, so a push never points at a missing list.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('expiry_digest')),
  -- What the notification is about, so the same news is never listed twice: the
  -- member's local date for a digest.
  source_key text not null,
  -- For a digest: {"items": [...]}, as expiring_items returns them.
  data jsonb not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint notifications_one_per_source unique (user_id, kind, source_key)
);

create index notifications_user_id_created_at_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

create policy "members read their own notifications"
  on public.notifications for select
  using (user_id = auth.uid());

create policy "members mark their own notifications read"
  on public.notifications for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Members can only change read_at; the server writes the rest.
revoke all on public.notifications from public, anon, authenticated;
grant select, update (read_at) on public.notifications to authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.notifications to service_role;
  end if;
end $$;

-- A digest lists the household's food, so it goes when its member leaves. security
-- definer because members can't delete notifications.
create or replace function public.drop_digests_on_leaving()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.notifications where user_id = old.user_id and kind = 'expiry_digest';
  return null;
end;
$$;

revoke all on function public.drop_digests_on_leaving() from public, anon, authenticated;

create trigger household_members_drop_digests
after delete on public.household_members
for each row execute function public.drop_digests_on_leaving();

-- As before, and now also saves each digest it returns as a notification and
-- drops everyone's notifications older than 30 days. A digest that is released
-- and claimed again updates its notification instead of adding another,
-- unread again if the list changed.
create or replace function public.claim_due_digests(at timestamptz default now())
returns table (user_id uuid, channel text, local_date date, items jsonb)
language sql
set search_path = public
as $$
  with due as (
    select s.user_id, (at at time zone s.time_zone)::date as local_date
    from public.digest_settings s
    where s.enabled
      and extract(hour from at at time zone s.time_zone) >= s.send_hour
      and (s.last_sent_on is null or s.last_sent_on < (at at time zone s.time_zone)::date)
    for update of s skip locked
  ),
  claimed as (
    update public.digest_settings s
    set last_sent_on = due.local_date
    from due
    where s.user_id = due.user_id
    returning s.user_id, s.channel, s.last_sent_on
  ),
  digests as materialized (
    select c.user_id, c.channel, c.last_sent_on, list.items
    from claimed c
    cross join lateral (select public.expiring_items(c.user_id, c.last_sent_on) as items) list
    where list.items <> '[]'
  ),
  saved as (
    insert into public.notifications as n (user_id, kind, source_key, data, created_at)
    select d.user_id, 'expiry_digest', d.last_sent_on::text,
           jsonb_build_object('items', d.items), at
    from digests d
    on conflict on constraint notifications_one_per_source do update
      set data = excluded.data,
          read_at = case when n.data = excluded.data then n.read_at end
  ),
  tidied as (
    delete from public.notifications where created_at < at - interval '30 days'
  )
  select d.user_id, d.channel, d.last_sent_on, d.items from digests d;
$$;
