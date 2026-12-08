-- Members may rename their household, but not change anything else about it.
--
-- The "members rename their households" policy decides which rows a member can
-- update; it can't limit columns. Without this, a member could also rewrite
-- created_by or created_at through the API. Column privileges close that.

revoke update on public.households from anon, authenticated;
grant update (name) on public.households to authenticated;
