-- Deleting issues (beta). A soft delete: the issue moves to Deleted issues, where it can be
-- restored, and an admin can delete it for good.
--
--   * Who may delete or restore: a member of the project who logged the issue (created_by, set by
--     the server), a PM on the project team (project_members role pm, set by admins), or an admin.
--     The issue's own PM field (data.ownerPmId) is not used for this: any member can edit it.
--   * A deleted issue, its updates, people and photos are hidden from everyone through the normal
--     API. Admins still reach its photos in Storage, to delete them for good.
--   * deleted_at and deleted_by change only through public.delete_issues and public.restore_issues.
--     Every delete, restore and purge is written to the issue history (public.activity).
--   * Deleting for good (public.purge_issue) is admin only, and only once the issue's photos are
--     gone from Storage: the app removes them first with the Storage API, since Storage files
--     cannot be removed from SQL.
--   * A deleted issue keeps its number, so a new issue never takes it.

-- ---------------------------------------------------------------- columns
alter table public.issues add column deleted_at timestamptz;
alter table public.issues add column deleted_by uuid references public.profiles (id) on delete set null;
create index issues_deleted_idx on public.issues (project_id) where deleted_at is not null;
create index issues_deleted_by_idx on public.issues (deleted_by) where deleted_by is not null;

-- ---------------------------------------------------------------- helpers
-- Who may delete or restore an issue on a project, given who logged it.
create or replace function private.can_delete_issue(pid text, creator uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(pid) and (
    private.is_admin()
    or creator = (select auth.uid())
    or exists (
      select 1 from public.project_members m
      where m.project_id = pid and m.user_id = (select auth.uid()) and m.data ->> 'role' = 'pm'
    )
  )
$$;

-- True when the issue exists and is deleted. Rows under an issue (updates, people, photos) hide with it.
create or replace function private.issue_deleted(issue_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select issue_id is not null and exists (select 1 from public.issues i where i.id = issue_id and i.deleted_at is not null)
$$;

revoke all on function private.can_delete_issue(text, uuid) from public, anon;
revoke all on function private.issue_deleted(text) from public, anon;
grant execute on function private.can_delete_issue(text, uuid) to authenticated;
grant execute on function private.issue_deleted(text) to authenticated;

-- Through the API (anon, authenticated) the delete columns cannot be set or changed, and a new
-- issue that would take the number of a deleted one gets the next free number instead.
create or replace function private.issue_delete_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  api boolean := current_user in ('anon', 'authenticated');
begin
  if not api then return new; end if;
  if tg_op = 'INSERT' then
    new.deleted_at := null;
    new.deleted_by := null;
    if jsonb_typeof(new.data -> 'seq') = 'number' and private.seq_taken(new.project_id, (new.data ->> 'seq')::int) then
      new.data := new.data || jsonb_build_object('seq', private.next_issue_seq(new.project_id));
    end if;
  elsif new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by then
    raise exception 'use delete_issues or restore_issues' using errcode = '42501';
  end if;
  return new;
end $$;

-- Numbers held by deleted issues, which the person adding an issue cannot see.
create or replace function private.seq_taken(pid text, s int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.issues i where i.project_id = pid and (i.data ->> 'seq')::int = s and i.deleted_at is not null)
$$;
create or replace function private.next_issue_seq(pid text) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(max((i.data ->> 'seq')::int), 0) + 1 from public.issues i where i.project_id = pid
$$;
revoke all on function private.issue_delete_guard() from public, anon, authenticated;
revoke all on function private.seq_taken(text, int) from public, anon;
revoke all on function private.next_issue_seq(text) from public, anon;
grant execute on function private.seq_taken(text, int) to authenticated;
grant execute on function private.next_issue_seq(text) to authenticated;

create trigger a_delete_guard before insert or update on public.issues for each row execute function private.issue_delete_guard();

-- ---------------------------------------------------------------- policies
drop policy issues_read on public.issues;
drop policy issues_update on public.issues;
create policy issues_read on public.issues for select to authenticated using (private.is_member(project_id) and deleted_at is null);
create policy issues_update on public.issues for update to authenticated
  using (private.is_member(project_id) and deleted_at is null)
  with check (private.is_member(project_id) and deleted_at is null);

drop policy comments_read on public.issue_comments;
create policy comments_read on public.issue_comments for select to authenticated
  using (private.is_member(project_id) and not private.issue_deleted(data ->> 'issueId'));

drop policy issue_people_all on public.issue_people;
create policy issue_people_all on public.issue_people for all to authenticated
  using (private.is_member(project_id) and not private.issue_deleted(data ->> 'issueId'))
  with check (private.is_member(project_id) and not private.issue_deleted(data ->> 'issueId'));

drop policy issue_attachments_read on public.issue_attachments;
create policy issue_attachments_read on public.issue_attachments for select to authenticated
  using (private.is_member(project_id) and not private.issue_deleted(data ->> 'issueId'));

-- Photos of a deleted issue: only admins see them (to delete them for good). No new uploads.
drop policy issue_photos_read on storage.objects;
create policy issue_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'issue-photos' and private.is_member(split_part(name, '/', 1))
    and (private.is_admin() or not private.issue_deleted(split_part(name, '/', 2))));

create or replace function private.can_upload_issue_photo(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select object_name ~ '^[^/]{1,64}/[^/]{1,64}/[A-Za-z0-9_-]{1,64}\.jpg$'
    and private.is_member(split_part(object_name, '/', 1))
    and exists (
      select 1 from public.issues i
      where i.id = split_part(object_name, '/', 2) and i.project_id = split_part(object_name, '/', 1)
        and i.deleted_at is null
    )
$$;

-- ---------------------------------------------------------------- history
create or replace function private.issue_history(iid text, act text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.activity (id, project_id, data)
  values (
    'a-' || replace(gen_random_uuid()::text, '-', ''),
    (select i.project_id from public.issues i where i.id = iid),
    jsonb_build_object('entity', 'issue', 'entityId', iid, 'action', act, 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
  );
end $$;
revoke all on function private.issue_history(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- the actions
-- Deletes issues (soft). All or nothing: one issue the caller may not delete refuses the lot.
create or replace function public.delete_issues(ids text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r record;
  n integer := 0;
begin
  if me is null or not private.is_active() then raise exception 'not allowed' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) = 0 then return 0; end if;
  if cardinality(ids) > 500 then raise exception 'delete at most 500 issues at a time'; end if;
  -- An id that does not exist gets the same answer as one the caller may not touch, so nobody
  -- can probe for issues on other projects
  if (select count(*) from public.issues i where i.id = any (ids)) < (select count(distinct x) from unnest(ids) x) then
    raise exception 'You can delete issues you logged, or any issue on a project where you are the PM.' using errcode = '42501';
  end if;
  for r in select i.id, i.project_id, i.created_by, i.deleted_at from public.issues i where i.id = any (ids) order by i.id for update loop
    if not private.can_delete_issue(r.project_id, r.created_by) then
      raise exception 'You can delete issues you logged, or any issue on a project where you are the PM.' using errcode = '42501';
    end if;
    if r.deleted_at is null then
      update public.issues set deleted_at = now(), deleted_by = me where id = r.id;
      perform private.issue_history(r.id, 'deleted');
      n := n + 1;
    end if;
  end loop;
  -- Emails still waiting for these issues are not sent
  update private.email_jobs set state = 'skipped' where issue_id = any (ids) and state in ('queued', 'failed');
  return n;
end $$;

create or replace function public.restore_issues(ids text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  if (select auth.uid()) is null or not private.is_active() then raise exception 'not allowed' using errcode = '42501'; end if;
  if ids is null or cardinality(ids) = 0 then return 0; end if;
  if cardinality(ids) > 500 then raise exception 'restore at most 500 issues at a time'; end if;
  -- An id that does not exist gets the same answer as one the caller may not touch, so nobody
  -- can probe for issues on other projects
  if (select count(*) from public.issues i where i.id = any (ids)) < (select count(distinct x) from unnest(ids) x) then
    raise exception 'You can restore issues you logged, or any issue on a project where you are the PM.' using errcode = '42501';
  end if;
  for r in select i.id, i.project_id, i.created_by, i.deleted_at from public.issues i where i.id = any (ids) order by i.id for update loop
    if not private.can_delete_issue(r.project_id, r.created_by) then
      raise exception 'You can restore issues you logged, or any issue on a project where you are the PM.' using errcode = '42501';
    end if;
    if r.deleted_at is not null then
      update public.issues set deleted_at = null, deleted_by = null where id = r.id;
      perform private.issue_history(r.id, 'restored');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Deleted issues the caller may restore, newest first.
create or replace function public.deleted_issues() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'issue', i.data,
    'deletedAt', i.deleted_at,
    'deletedById', i.deleted_by,
    'photoCount', (select count(*) from public.issue_attachments a where a.data ->> 'issueId' = i.id and a.project_id = i.project_id)
  ) order by i.deleted_at desc), '[]'::jsonb)
  from public.issues i
  where (select auth.uid()) is not null and private.is_active()
    and i.deleted_at is not null and private.can_delete_issue(i.project_id, i.created_by)
$$;

-- Deletes a deleted issue for good, with its updates, people and photo rows. Admin only. The
-- photos must be gone from Storage first. History stays.
create or replace function public.purge_issue(issue_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  if (select auth.uid()) is null or not private.is_active() or not private.is_admin() then
    raise exception 'Only an admin can delete an issue for good.' using errcode = '42501';
  end if;
  select i.id, i.project_id, i.deleted_at into r from public.issues i where i.id = issue_id for update;
  if r.id is null then raise exception 'Issue not found'; end if;
  if r.deleted_at is null then raise exception 'Delete the issue first'; end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'issue-photos' and o.name like r.project_id || '/' || r.id || '/%') then
    raise exception 'Remove the issue photos first';
  end if;
  perform private.issue_history(r.id, 'purged');
  delete from public.issue_attachments where project_id = r.project_id and data ->> 'issueId' = r.id;
  delete from public.issue_comments where project_id = r.project_id and data ->> 'issueId' = r.id;
  delete from public.issue_people where project_id = r.project_id and data ->> 'issueId' = r.id;
  delete from public.issues where id = r.id;
end $$;

revoke all on function public.delete_issues(text[]) from public, anon;
revoke all on function public.restore_issues(text[]) from public, anon;
revoke all on function public.deleted_issues() from public, anon;
revoke all on function public.purge_issue(text) from public, anon;
grant execute on function public.delete_issues(text[]) to authenticated;
grant execute on function public.restore_issues(text[]) to authenticated;
grant execute on function public.deleted_issues() to authenticated;
grant execute on function public.purge_issue(text) to authenticated;
