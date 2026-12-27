-- Browser notifications are gone (issue #192): pushes only go to iPhones,
-- through device_tokens.
--
-- Redeploy expiry-digest and send-notifications before running this. Versions
-- from before issue #192 read push_subscriptions, and send nothing without it.

drop function if exists public.save_push_subscription(text, text, text);
drop table if exists public.push_subscriptions;
drop function if exists public.is_push_endpoint(text);
