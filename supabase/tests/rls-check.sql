-- Two people, two households: run after local-stub.sql and the migrations.
-- Each "expect" line names the error or row count that should appear.
set role authenticated;
\echo == A signs in with no household
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select count(*) as a_households_before from households;
\echo == direct insert (expect denied)
insert into households (name) values ('Direct');
\echo == create_household
select name from create_household('  The Smiths ');
\echo == second household (expect refused)
select create_household('Another');
insert into products (name, category) values ('Rice','dry_goods');
insert into batches (product_id, quantity, unit, location) select id, 2, 'kg', 'pantry' from products where name='Rice';
select 'A sees' who, (select count(*) from households) h, (select count(*) from products) p, (select count(*) from batches) b, (select count(*) from household_members) m;
\echo == B signs in
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'B sees before' who, (select count(*) from households) h, (select count(*) from products) p, (select count(*) from batches) b, (select count(*) from household_members) m;
\echo == B tries to edit and delete A rows (expect 0 rows)
update batches set quantity = 99;
delete from batches;
update households set name='Hacked';
\echo == B tries to add a batch to A household (expect denied)
insert into batches (household_id, product_id, quantity, unit, location) select (select household_id from household_members limit 1), gen_random_uuid(), 1, 'kg', 'pantry';
\echo == B tries to join A household directly (expect denied)
insert into household_members (household_id, user_id) values ((select id from (select 1) x, lateral (select null::uuid id) y), '22222222-2222-2222-2222-222222222222');
select name from create_household('B home');
insert into products (name, category) values ('Rice','dry_goods');
select 'B sees after' who, (select string_agg(name, ',') from households) h, (select count(*) from products) p, (select count(*) from batches) b;
\echo == anon (signed out)
reset request.jwt.claim.sub;
set role anon;
select 'anon sees' who, (select count(*) from households) h, (select count(*) from batches) b, (select count(*) from units) u;
select create_household('anon');
reset role;
select 'final' who, string_agg(name, ',') from households;
select 'A batch qty' who, quantity from batches;
