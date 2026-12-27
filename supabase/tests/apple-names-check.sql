-- Names for people who use Sign in with Apple: Hide My Email addresses and names that arrive late.

\set ON_ERROR_STOP on

insert into auth.users (id, email, raw_user_meta_data) values
  ('a9000000-0000-0000-0000-000000000001', 'x7k2p@privaterelay.appleid.com', '{}'),
  ('a9000000-0000-0000-0000-000000000002', 'q4m9z@private.icloud.com', '{}'),
  ('a9000000-0000-0000-0000-000000000003', 'gina@example.com', '{"full_name": "Gina Google"}');

do $$ begin
  assert (select count(*) from profiles
          where id in ('a9000000-0000-0000-0000-000000000001', 'a9000000-0000-0000-0000-000000000002')
            and display_name = 'Member') = 2,
    'a Hide My Email address is not used as a name';
end $$;

update auth.users set raw_user_meta_data = '{"full_name": "Avery Apple"}'
  where id = 'a9000000-0000-0000-0000-000000000001';
update auth.users set raw_user_meta_data = '{"email_verified": true}'
  where id = 'a9000000-0000-0000-0000-000000000002';
update auth.users set raw_user_meta_data = '{"full_name": "Someone Else"}'
  where id = 'a9000000-0000-0000-0000-000000000003';

do $$ begin
  assert (select display_name from profiles where id = 'a9000000-0000-0000-0000-000000000001') = 'Avery Apple',
    'a name that arrives after sign-up is used';
  assert (select display_name from profiles where id = 'a9000000-0000-0000-0000-000000000002') = 'Member',
    'other changes to the account leave the name alone';
  assert (select display_name from profiles where id = 'a9000000-0000-0000-0000-000000000003') = 'Gina Google',
    'an account that already had a name keeps it';
end $$;

delete from auth.users where id::text like 'a9000000-%';
\echo 'apple names ok'
