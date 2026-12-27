-- Browser notifications are gone (issue #192): the expiry digest only goes to
-- iPhones, through device_tokens.
--
-- Redeploy the expiry-digest function before running this. The version before
-- issue #192 reads push_subscriptions, and stops sending digests without it.

drop function if exists public.save_push_subscription(text, text, text);
drop table if exists public.push_subscriptions;
drop function if exists public.is_push_endpoint(text);
