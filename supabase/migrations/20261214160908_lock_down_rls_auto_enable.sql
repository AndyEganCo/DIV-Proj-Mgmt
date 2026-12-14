-- rls_auto_enable is the event trigger that turns on RLS for every new public table.
-- Nobody should call it through the API. The event trigger still fires: trigger functions
-- are run by the system, not checked against EXECUTE grants.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
