-- Notifications check: each digest's list is saved once for its member, old ones
-- are dropped, and members can only read their own and mark them read.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('e1e1e1e1-0000-0000-0000-0000000000e1'),
  ('e2e2e2e2-0000-0000-0000-0000000000e2');

set role authenticated;
set request.jwt.claim.sub = 'e1e1e1e1-0000-0000-0000-0000000000e1';
select create_household('Notified');
insert into products (name, category) values ('Milk', 'dairy');
insert into batches (product_id, quantity, unit, location, expiry_date)
  select id, 1, 'count', 'fridge', '2030-01-12' from products where name = 'Milk';
insert into digest_settings (enabled, send_hour, time_zone) values (true, 8, 'UTC');

-- E2 has the digest on but nothing expiring.
set request.jwt.claim.sub = 'e2e2e2e2-0000-0000-0000-0000000000e2';
select create_household('Nothing due');
insert into digest_settings (enabled, send_hour, time_zone) values (true, 8, 'UTC');

-- The digest is saved, with its list --------------------------------------------
reset role;
set role service_role;
do $$
declare
  saved record;
begin
  assert (select count(*) from claim_due_digests('2030-01-10 08:00+00')) = 1, 'E1 is due';
  select * into strict saved from notifications;
  assert saved.user_id = 'e1e1e1e1-0000-0000-0000-0000000000e1', 'only E1 has something to report';
  assert saved.kind = 'expiry_digest' and saved.source_key = '2030-01-10', 'keyed by local date';
  assert saved.data -> 'items' -> 0 ->> 'name' = 'Milk', format('has the list, got %s', saved.data);
  assert saved.created_at = '2030-01-10 08:00+00' and saved.read_at is null, 'new and unread';
end $$;

-- Members read their own and mark them read, nothing else -------------------------
reset role;
set role authenticated;
select pg_temp.expect_no_rows($q$update notifications set read_at = now()$q$);
do $$ begin
  assert not exists (select 1 from notifications), 'E2 sees none of E1''s';
end $$;

set request.jwt.claim.sub = 'e1e1e1e1-0000-0000-0000-0000000000e1';
update notifications set read_at = now();
do $$ begin
  assert (select count(*) from notifications where read_at is not null) = 1, 'E1 read it';
end $$;
select pg_temp.expect_error($q$update notifications set data = '{}'$q$, 'permission denied');
select pg_temp.expect_error($q$delete from notifications$q$, 'permission denied');
select pg_temp.expect_error($q$insert into notifications (user_id, kind, source_key, data)
  values (auth.uid(), 'expiry_digest', 'x', '{}')$q$, 'permission denied');
set role anon;
select pg_temp.expect_error($q$select * from notifications$q$, 'permission denied');

-- A retried digest updates its notification; the next day adds another ------------
reset role;
set role service_role;
select release_digest('e1e1e1e1-0000-0000-0000-0000000000e1', '2030-01-10');
select from claim_due_digests('2030-01-10 09:00+00');
do $$ begin
  assert (select count(*) from notifications) = 1, 'a retry doesn''t list it twice';
  assert (select read_at from notifications) is not null, 'the same list stays read';
end $$;
select release_digest('e1e1e1e1-0000-0000-0000-0000000000e1', '2030-01-10');
update batches set quantity = 2;
select from claim_due_digests('2030-01-10 10:00+00');
do $$ begin
  assert (select data -> 'items' -> 0 ->> 'quantity' from notifications)::numeric = 2,
    'a retry saves the newer list';
  assert (select read_at from notifications) is null, 'a changed list is unread again';
end $$;
select from claim_due_digests('2030-01-11 08:00+00');
do $$ begin
  assert (select count(*) from notifications) = 2, 'one per day';
end $$;

-- After 30 days they go, even for someone who turned the digest off ----------------
reset role;
update digest_settings set enabled = false;
set role service_role;
select from claim_due_digests('2030-02-10 08:00+00');
do $$ begin
  assert (select string_agg(source_key, ',') from notifications) = '2030-01-11',
    'older than 30 days is dropped';
end $$;

-- Leaving a household drops its food lists ---------------------------------------
reset role;
set role authenticated;
select leave_household(household_id) from household_members where user_id = auth.uid();
do $$ begin
  assert not exists (select 1 from notifications), 'gone after leaving';
end $$;

reset role;
rollback;

\echo All notifications checks passed.
