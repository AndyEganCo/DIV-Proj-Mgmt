-- The issue delete functions do their work as the database owner (security definer) and check
-- rights themselves. Keep those bodies out of the exposed API schema: they move to private, and
-- public keeps thin security invoker wrappers that the app calls. Same rules, and the security
-- advisor no longer sees definer functions in public.
alter function public.delete_issues(text[]) set schema private;
alter function public.restore_issues(text[]) set schema private;
alter function public.deleted_issues() set schema private;
alter function public.purge_issue(text) set schema private;

create function public.delete_issues(ids text[]) returns integer
language sql security invoker set search_path = '' as $$ select private.delete_issues(ids) $$;
create function public.restore_issues(ids text[]) returns integer
language sql security invoker set search_path = '' as $$ select private.restore_issues(ids) $$;
create function public.deleted_issues() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.deleted_issues() $$;
create function public.purge_issue(issue_id text) returns void
language sql security invoker set search_path = '' as $$ select private.purge_issue(issue_id) $$;

revoke all on function public.delete_issues(text[]) from public, anon;
revoke all on function public.restore_issues(text[]) from public, anon;
revoke all on function public.deleted_issues() from public, anon;
revoke all on function public.purge_issue(text) from public, anon;
grant execute on function public.delete_issues(text[]) to authenticated;
grant execute on function public.restore_issues(text[]) to authenticated;
grant execute on function public.deleted_issues() to authenticated;
grant execute on function public.purge_issue(text) to authenticated;
