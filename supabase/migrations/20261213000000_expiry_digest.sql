-- Daily expiry digest settings and web push subscriptions (issue #10).
--
-- Each member chooses whether to get the digest, the hour it arrives in their own
-- time zone, and the channel. An hourly job calls claim_due_digests, which picks
-- the members whose hour has come and who have not had today's digest yet, marks
-- them as done for today and returns their lists. Members with nothing expiring
-- are marked too but not returned, so nobody gets a late alert the same day.
-- release_digest hands a claim back when no browser took the digest.

-- Settings ------------------------------------------------------------------

-- True when `zone` is a time zone name Postgres knows, such as 'Europe/London'.
create or replace function public.is_time_zone(zone text)
returns boolean
language sql
stable
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = zone);
$$;

create table public.digest_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  send_hour smallint not null default 8 check (send_hour between 0 and 23),
  time_zone text not null default 'UTC' check (public.is_time_zone(time_zone)),
  channel text not null default 'push' check (channel in ('push', 'email', 'both')),
  last_sent_on date,
  updated_at timestamptz not null default now()
);

create trigger digest_settings_touch_updated_at
before update on public.digest_settings
for each row execute function public.touch_updated_at();

-- Push subscriptions --------------------------------------------------------
-- One row per browser that allowed notifications. The endpoint identifies the
-- browser; p256dh and auth are the keys the push message is encrypted with.

-- True for an https address on a known browser push service, so the digest
-- function only ever sends requests to those (Chrome/Edge/Android, Firefox,
-- Windows, Safari).
create or replace function public.is_push_endpoint(endpoint text)
returns boolean
language sql
immutable
as $$
  select char_length(endpoint) <= 1000
    and substring(endpoint from '^https://([^/:?#]+)/') ~ concat(
      '^(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com',
      '|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]+\.push\.apple\.com)$');
$$;

create table public.push_subscriptions (
  endpoint text primary key check (public.is_push_endpoint(endpoint)),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- A browser keeps its endpoint when someone else signs in on it, so saving moves
-- the row to the caller. security definer because the old row may belong to
-- another user and is invisible under row-level security.
create or replace function public.save_push_subscription(endpoint text, p256dh text, auth text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to turn on notifications';
  end if;
  insert into public.push_subscriptions as s (endpoint, user_id, p256dh, auth)
  values (save_push_subscription.endpoint, auth.uid(), save_push_subscription.p256dh,
          save_push_subscription.auth)
  on conflict on constraint push_subscriptions_pkey do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- Row-level security --------------------------------------------------------

alter table public.digest_settings enable row level security;
alter table public.push_subscriptions enable row level security;

create policy "members manage their own digest settings"
  on public.digest_settings for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "members read their own push subscriptions"
  on public.push_subscriptions for select
  using (user_id = auth.uid());

create policy "members remove their own push subscriptions"
  on public.push_subscriptions for delete
  using (user_id = auth.uid());

-- The digest ----------------------------------------------------------------

-- Batches in the member's households that expire within 3 days of `on_date`,
-- or already have, soonest first. Empty batches are left out.
create or replace function public.expiring_items(member uuid, on_date date)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', p.name,
      'brand', p.brand,
      'expiry_date', b.expiry_date,
      'location', b.location,
      'quantity', b.quantity,
      'unit', b.unit
    ) order by b.expiry_date, lower(p.name)), '[]')
  from public.batches b
  join public.products p on p.id = b.product_id
  join public.household_members m on m.household_id = b.household_id
  where m.user_id = member
    and b.quantity > 0
    and b.expiry_date <= on_date + 3;
$$;

-- Called hourly by the digest function with the service role. Claims every
-- member whose hour has come today in their time zone and who has not been sent
-- today's digest, and returns those with something to report. Claiming first
-- means two overlapping runs never send twice.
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
  )
  select c.user_id, c.channel, c.last_sent_on, list.items
  from claimed c
  cross join lateral (select public.expiring_items(c.user_id, c.last_sent_on) as items) list
  where list.items <> '[]';
$$;

-- Undoes a claim when no browser took the digest (a push service outage, say),
-- so the next hourly run tries again. A run that dies between claiming and
-- sending still loses that day's digest: at most one a day matters more.
create or replace function public.release_digest(member uuid, local_date date)
returns void
language sql
set search_path = public
as $$
  update public.digest_settings
  set last_sent_on = null
  where user_id = member and last_sent_on = local_date;
$$;

revoke all on function public.expiring_items(uuid, date) from public, anon, authenticated;
revoke all on function public.claim_due_digests(timestamptz) from public, anon, authenticated;
revoke all on function public.release_digest(uuid, date) from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.expiring_items(uuid, date) to service_role;
    grant execute on function public.claim_due_digests(timestamptz) to service_role;
    grant execute on function public.release_digest(uuid, date) to service_role;
  end if;
end $$;
