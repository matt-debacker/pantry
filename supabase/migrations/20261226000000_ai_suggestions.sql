-- AI recipe suggestions (issue #76): the household's on/off setting, and a log
-- of every AI call that also enforces the daily cap.
--
-- The suggest-recipes Edge Function calls start_ai_call before it calls the
-- model and fills in the row afterwards, so calls that fail or never finish
-- still count towards the cap: a loop or a bug can't run up the bill.

-- Off until someone in the household turns it on, since it sends pantry data to
-- Anthropic. Members can update this and the name, nothing else.
alter table public.households add column ai_suggestions boolean not null default false;
grant update (ai_suggestions) on public.households to authenticated;

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  started_at timestamptz not null default now(),
  -- The rest is null until the call finishes.
  model text,
  effort text,
  input_tokens int,
  output_tokens int,
  latency_ms int,
  -- Why the model stopped; null when no reply came back.
  stop_reason text,
  -- 'passed', or what went wrong, such as 'refusal' or 'timeout'.
  outcome text
);

create index ai_calls_household_started_idx on public.ai_calls (household_id, started_at);

-- No policies: only the Edge Function (service role) reads or writes the log.
alter table public.ai_calls enable row level security;
revoke all on public.ai_calls from anon, authenticated;

-- Checks that `member` may make an AI call now, and logs its start. Returns the
-- new call's id, or why it was refused: no_household, ai_off, or daily_cap when
-- the household has made `daily_cap` calls in the last 24 hours.
create or replace function public.start_ai_call(member uuid, daily_cap int)
returns table (call_id uuid, refused text)
language plpgsql
set search_path = public
as $$
declare
  home uuid;
  allowed boolean;
begin
  -- A missing cap must not mean no cap.
  if daily_cap is null then
    raise exception 'daily_cap is required';
  end if;

  -- v1 has one household per person, as in current_household_id. The lock makes
  -- two calls at once count one after the other, so both can't take the last one.
  select h.id, h.ai_suggestions into home, allowed
  from public.households h
  join public.household_members m on m.household_id = h.id
  where m.user_id = member
  order by m.joined_at
  limit 1
  for no key update of h;

  if home is null then
    return query select null::uuid, 'no_household';
  elsif not allowed then
    return query select null::uuid, 'ai_off';
  elsif (
    select count(*) from public.ai_calls c
    where c.household_id = home and c.started_at > now() - interval '24 hours'
  ) >= daily_cap then
    return query select null::uuid, 'daily_cap';
  else
    return query
      insert into public.ai_calls (household_id) values (home)
      returning id, null::text;
  end if;
end;
$$;

revoke all on function public.start_ai_call(uuid, int) from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.start_ai_call(uuid, int) to service_role;
  end if;
end $$;
