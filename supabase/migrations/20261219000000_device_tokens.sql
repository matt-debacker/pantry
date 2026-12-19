-- iPhone push tokens for the expiry digest (issue #16).
--
-- The iOS app can't use web push, so it registers with Apple's push service and
-- gives the app a device token. The digest function sends to these tokens as well
-- as to web push subscriptions. Same shape as push_subscriptions: a member can
-- see and remove their own devices, and saving goes through a function.

create table public.device_tokens (
  -- Apple's tokens are hex text, 64 characters today; the bounds leave room to grow.
  token text primary key check (token ~ '^[0-9a-fA-F]{32,200}$'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index device_tokens_user_id_idx on public.device_tokens (user_id);

-- A phone keeps its token when someone else signs in on it, so saving moves the
-- row to the caller. security definer because the old row may belong to another
-- user and is invisible under row-level security.
create or replace function public.save_device_token(token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to turn on notifications';
  end if;
  insert into public.device_tokens as d (token, user_id)
  values (save_device_token.token, auth.uid())
  on conflict on constraint device_tokens_pkey do update
    set user_id = excluded.user_id;
end;
$$;

revoke all on function public.save_device_token(text) from public, anon;
grant execute on function public.save_device_token(text) to authenticated;

alter table public.device_tokens enable row level security;

create policy "members read their own device tokens"
  on public.device_tokens for select
  using (user_id = auth.uid());

create policy "members remove their own device tokens"
  on public.device_tokens for delete
  using (user_id = auth.uid());
