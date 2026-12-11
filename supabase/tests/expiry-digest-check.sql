-- Expiry digest check: settings and push subscriptions stay private to each
-- member, and claim_due_digests sends each member at most one digest a day, at
-- their hour in their time zone, only when something is expiring.
-- Run after the migrations, like rls-check.sql.

\set ON_ERROR_STOP on

\ir helpers.sql

begin;

insert into auth.users values
  ('d1d1d1d1-0000-0000-0000-0000000000d1'),
  ('d2d2d2d2-0000-0000-0000-0000000000d2'),
  ('d3d3d3d3-0000-0000-0000-0000000000d3');

set role authenticated;

-- D1 keeps milk (expires 3 days after the 10th), old bread, and far-off rice ----
set request.jwt.claim.sub = 'd1d1d1d1-0000-0000-0000-0000000000d1';
select create_household('Digests');
insert into products (name, category) values
  ('Milk', 'dairy'), ('Bread', 'bakery'), ('Rice', 'dry_goods'), ('Jam', 'condiments');
insert into batches (product_id, quantity, unit, location, expiry_date)
  select p.id, b.quantity, 'count', 'fridge', b.expiry_date::date
  from products p join (values
    ('Milk', 1, '2030-01-13'), ('Bread', 1, '2030-01-01'), ('Rice', 1, '2030-01-14'),
    ('Jam', 0, '2030-01-02')) as b (name, quantity, expiry_date) on b.name = p.name;
insert into digest_settings (enabled, send_hour, time_zone)
  values (true, 8, 'America/New_York');
select save_push_subscription('https://fcm.googleapis.com/fcm/send/d1', 'key', 'secret');

select pg_temp.expect_error(
  $q$insert into digest_settings (user_id, time_zone) values ('d1d1d1d1-0000-0000-0000-0000000000d1', 'Mars/Olympus')$q$,
  'digest_settings_time_zone_check');

select pg_temp.expect_error(
  $q$select save_push_subscription('https://evil.example/fcm.googleapis.com/', 'k', 'a')$q$,
  'push_subscriptions_endpoint_check');
select pg_temp.expect_error(
  $q$insert into digest_settings (user_id, time_zone) values ('d1d1d1d1-0000-0000-0000-0000000000d1', 'UTC+5')$q$,
  'digest_settings_time_zone_check');
select save_push_subscription('https://web.push.apple.com/QGx', 'key', 'secret');
select save_push_subscription('https://updates.push.services.mozilla.com/wpush/v2/x', 'key', 'secret');
do $$ begin
  assert (select count(*) from push_subscriptions) = 3, 'Apple, Mozilla and Google push services accepted';
end $$;
delete from push_subscriptions where endpoint not like 'https://fcm%';

-- D2 shares nothing with D1 and has an empty pantry ---------------------------
set request.jwt.claim.sub = 'd2d2d2d2-0000-0000-0000-0000000000d2';
select create_household('Empty');
insert into digest_settings (enabled, send_hour, time_zone) values (true, 6, 'UTC');

do $$ begin
  assert (select count(*) from digest_settings) = 1, 'D2 sees only its own settings';
  assert not exists (select 1 from push_subscriptions), 'D2 sees no one else''s browser';
end $$;
select pg_temp.expect_no_rows($q$update digest_settings set enabled = false
  where user_id = 'd1d1d1d1-0000-0000-0000-0000000000d1'$q$);
select pg_temp.expect_error($q$insert into digest_settings (user_id)
  values ('d3d3d3d3-0000-0000-0000-0000000000d3')$q$, 'row-level security');
select pg_temp.expect_error($q$select claim_due_digests()$q$, 'permission denied');
select pg_temp.expect_error($q$select expiring_items(auth.uid(), current_date)$q$, 'permission denied');
select pg_temp.expect_error($q$select release_digest(auth.uid(), current_date)$q$, 'permission denied');
select pg_temp.expect_error(
  $q$insert into push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/x', 'k', 'a')$q$,
  'row-level security');

-- D2 signs in on D1's browser: the subscription moves to D2.
select save_push_subscription('https://fcm.googleapis.com/fcm/send/d1', 'new-key', 'new-secret');
do $$ begin
  assert (select p256dh from push_subscriptions) = 'new-key', 'D2 now owns the browser';
end $$;
set request.jwt.claim.sub = 'd1d1d1d1-0000-0000-0000-0000000000d1';
do $$ begin
  assert not exists (select 1 from push_subscriptions), 'D1 no longer does';
end $$;

-- The hourly job ----------------------------------------------------------------
reset role;
set role service_role;

-- 12:00 UTC on the 10th is 7 AM in New York: too early for D1. D2 is due but has
-- nothing expiring, so gets nothing.
do $$ begin
  assert not exists (select 1 from claim_due_digests('2030-01-10 12:00+00')), 'nothing sent at 7 AM';
end $$;

-- 13:00 UTC is 8 AM in New York: D1 gets bread (expired) then milk; not rice
-- (4 days out) or the empty jar of jam.
do $$
declare
  sent record;
begin
  select * into strict sent from claim_due_digests('2030-01-10 13:00+00');
  assert sent.user_id = 'd1d1d1d1-0000-0000-0000-0000000000d1', 'D1 is due';
  assert sent.channel = 'push' and sent.local_date = '2030-01-10', 'push, New York date';
  assert (select string_agg(i ->> 'name', ', ') from jsonb_array_elements(sent.items) i)
         = 'Bread, Milk', format('soonest first, got %s', sent.items);
end $$;

-- Later runs the same day send nothing more, even after D2 stocks expiring food.
set role authenticated;
set request.jwt.claim.sub = 'd2d2d2d2-0000-0000-0000-0000000000d2';
insert into products (name, category) values ('Cream', 'dairy');
insert into batches (product_id, quantity, unit, location, expiry_date)
  select id, 1, 'count', 'fridge', '2030-01-10' from products where name = 'Cream';
reset role;
set role service_role;
do $$ begin
  assert not exists (select 1 from claim_due_digests('2030-01-10 20:00+00')), 'one digest a day';
end $$;

-- 01:00 UTC on the 11th is a new day for D2, but before its 6 AM.
do $$ begin
  assert not exists (select 1 from claim_due_digests('2030-01-11 01:00+00')), 'before D2''s hour';
end $$;

-- Next day at D2's hour: D2 gets its cream; D1 is not due yet (1 AM in New York).
do $$ begin
  assert (select string_agg(user_id::text, ',') from claim_due_digests('2030-01-11 06:00+00'))
         = 'd2d2d2d2-0000-0000-0000-0000000000d2', 'only D2 the next morning';
end $$;

-- Releasing a claim (no browser took it) lets the next run try again, once.
select release_digest('d2d2d2d2-0000-0000-0000-0000000000d2', '2030-01-11');
do $$ begin
  assert (select count(*) from claim_due_digests('2030-01-11 07:00+00')) = 1, 'retried after release';
  assert (select count(*) from claim_due_digests('2030-01-11 08:00+00')) = 0, 'and only once';
end $$;

-- D3 lives in Auckland, already on the 11th when UTC is on the 10th, wants both.
reset role;
set role authenticated;
set request.jwt.claim.sub = 'd3d3d3d3-0000-0000-0000-0000000000d3';
select create_household('Kiwis');
insert into products (name, category) values ('Kiwifruit', 'produce');
insert into batches (product_id, quantity, unit, location, expiry_date)
  select id, 3, 'count', 'fridge', '2030-01-14' from products where name = 'Kiwifruit';
insert into digest_settings (enabled, send_hour, time_zone, channel)
  values (true, 9, 'Pacific/Auckland', 'both');
reset role;
set role service_role;
do $$
declare
  sent record;
begin
  -- 20:00 UTC on the 10th is 9 AM on the 11th in Auckland (summer time, +13).
  select * into strict sent from claim_due_digests('2030-01-10 20:00+00')
    where user_id = 'd3d3d3d3-0000-0000-0000-0000000000d3';
  assert sent.local_date = '2030-01-11' and sent.channel = 'both', 'Auckland date, both channels';
  assert sent.items -> 0 ->> 'name' = 'Kiwifruit', 'kiwifruit is 3 days out there';
end $$;

-- A disabled member gets nothing.
reset role;
update digest_settings set enabled = false where user_id = 'd1d1d1d1-0000-0000-0000-0000000000d1';
set role service_role;
do $$ begin
  assert not exists (select 1 from claim_due_digests('2030-01-11 13:00+00')), 'D1 turned it off';
end $$;

reset role;
rollback;

\echo All expiry digest checks passed.
