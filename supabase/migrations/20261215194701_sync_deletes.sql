-- Deleted rows, so the app's refresh can fetch only what changed instead of every table again.
-- The app reads rows whose updated_at moved since its last refresh, and this log for rows that
-- went away (deleted, or a task soft deleted). A row here holds only the table name and the row's
-- id, nothing of its content. Staff read it (outsiders read no table); only triggers write it.
-- Entries older than 7 days are dropped; an app that has been away longer loads everything again.
create table public.sync_deletes (
  id bigint generated always as identity primary key,
  table_name text not null check (length(table_name) between 1 and 64),
  row_id text not null check (length(row_id) between 1 and 200),
  deleted_at timestamptz not null default now()
);
create index sync_deletes_at_idx on public.sync_deletes (deleted_at);

alter table public.sync_deletes enable row level security;
revoke all on public.sync_deletes from public, anon, authenticated;
grant select on public.sync_deletes to authenticated;
create policy sync_deletes_read on public.sync_deletes for select to authenticated using ((select private.is_staff()));
create policy active_only on public.sync_deletes as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));
create policy staff_only on public.sync_deletes as restrictive for all to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));

create or replace function private.sync_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sync_deletes (table_name, row_id) values (tg_table_name, old.id::text);
  return old;
end $$;

-- A task soft deleted disappears for everyone (RLS hides it): log it like a delete
create or replace function private.sync_issue_hidden() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    insert into public.sync_deletes (table_name, row_id) values ('issues', new.id);
  end if;
  return new;
end $$;

create or replace function private.sync_deletes_prune() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.sync_deletes where deleted_at < now() - interval '7 days';
  return null;
end $$;

revoke all on function private.sync_delete() from public, anon, authenticated;
revoke all on function private.sync_issue_hidden() from public, anon, authenticated;
revoke all on function private.sync_deletes_prune() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations', 'projects', 'project_members', 'contacts', 'lookups', 'locations', 'issues',
    'issue_people', 'issue_comments', 'issue_attachments', 'checklists', 'purchase_orders',
    'po_lines', 'shipments', 'meeting_minutes', 'rfis', 'workflow_messages', 'activity',
    'status_reports', 'imports', 'teams', 'view_scopes', 'assignments', 'time_off',
    'move_requests', 'assignment_requests'
  ] loop
    execute format('create trigger z_sync_delete after delete on public.%I for each row execute function private.sync_delete()', t);
  end loop;
end $$;
create trigger z_sync_issue_hidden after update of deleted_at on public.issues for each row execute function private.sync_issue_hidden();
create trigger z_prune after insert on public.sync_deletes for each statement execute function private.sync_deletes_prune();

-- Refreshes ask for rows changed since a time, per table
do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations', 'projects', 'project_members', 'contacts', 'lookups', 'locations', 'issues',
    'issue_people', 'issue_comments', 'issue_attachments', 'checklists', 'purchase_orders',
    'po_lines', 'shipments', 'meeting_minutes', 'rfis', 'workflow_messages', 'activity',
    'status_reports', 'imports', 'teams', 'view_scopes', 'assignments', 'time_off',
    'move_requests', 'assignment_requests'
  ] loop
    execute format('create index if not exists %I on public.%I (updated_at)', t || '_updated_at_idx', t);
  end loop;
end $$;
