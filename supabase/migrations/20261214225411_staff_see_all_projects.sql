-- Every Diversified staff member sees every project (Andy, Dec 14): "They should be able to see
-- everything about a project. But only leads or people leading the project can edit details or
-- tasks."
--
-- Seeing: private.can_view(pid) is true for the project team (and admins, as before) and for any
-- active Diversified staff member (private.is_staff: an @onediversified.com account or an admin,
-- never deactivated). The email comes from public.profiles, which is copied from the Auth account
-- when it is made and which nobody can change through the API (private.profile_guard), so a
-- browser cannot make itself staff. Clients and contractors are not staff and still see only the
-- projects they are invited to.
--
-- Editing: private.can_edit(pid) is true for the project team (and admins, as before) and for
-- leads: directors and VPs (private.is_leader) and schedule team leads (private.is_scheduler).
-- Staff who are not on the team can read but not add or change issues, updates, people,
-- photos, locations or lists. Project details stay admin only, as before.
--
-- Deactivated people still get nothing: every helper says no and the restrictive active_only
-- policy on every table still applies.

create or replace function private.can_view(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select pid is not null and private.is_active() and (private.is_member(pid) or private.is_staff())
$$;

create or replace function private.can_edit(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select pid is not null and private.is_active() and (private.is_member(pid) or private.is_scheduler())
    and exists (select 1 from public.projects p where p.id = pid)
$$;

revoke all on function private.can_view(text) from public, anon;
revoke all on function private.can_edit(text) from public, anon;
grant execute on function private.can_view(text) to authenticated;
grant execute on function private.can_edit(text) to authenticated;

-- ---------------------------------------------------------------- reading
drop policy projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated using (private.can_view(id));

drop policy members_read on public.project_members;
create policy members_read on public.project_members for select to authenticated using (private.can_view(project_id));

drop policy lookups_read on public.lookups;
create policy lookups_read on public.lookups for select to authenticated using (project_id is null or private.can_view(project_id));

drop policy issues_read on public.issues;
create policy issues_read on public.issues for select to authenticated using (private.can_view(project_id) and deleted_at is null);

drop policy comments_read on public.issue_comments;
create policy comments_read on public.issue_comments for select to authenticated
  using (private.can_view(project_id) and not private.issue_deleted(data ->> 'issueId'));

drop policy issue_attachments_read on public.issue_attachments;
create policy issue_attachments_read on public.issue_attachments for select to authenticated
  using (private.can_view(project_id) and not private.issue_deleted(data ->> 'issueId'));

drop policy issue_photos_read on storage.objects;
create policy issue_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'issue-photos' and private.can_view(split_part(name, '/', 1))
    and (private.is_admin() or not private.issue_deleted(split_part(name, '/', 2))));

drop policy activity_read on public.activity;
drop policy activity_insert on public.activity;
create policy activity_read on public.activity for select to authenticated using (
  private.can_view(project_id)
  or (project_id is null and data ->> 'entity' in ('assignment', 'timeOff', 'moveRequest', 'assignmentRequest', 'viewScope') and private.is_staff()));
create policy activity_insert on public.activity for insert to authenticated with check (
  private.can_edit(project_id)
  or (project_id is null and data ->> 'entity' in ('assignment', 'timeOff', 'moveRequest', 'assignmentRequest', 'viewScope') and private.is_staff()));

-- issue_people and locations had one policy for everything: split so reading and changing differ
drop policy issue_people_all on public.issue_people;
create policy issue_people_read on public.issue_people for select to authenticated
  using (private.can_view(project_id) and not private.issue_deleted(data ->> 'issueId'));
create policy issue_people_insert on public.issue_people for insert to authenticated
  with check (private.can_edit(project_id) and not private.issue_deleted(data ->> 'issueId'));
create policy issue_people_update on public.issue_people for update to authenticated
  using (private.can_edit(project_id) and not private.issue_deleted(data ->> 'issueId'))
  with check (private.can_edit(project_id) and not private.issue_deleted(data ->> 'issueId'));
create policy issue_people_delete on public.issue_people for delete to authenticated
  using (private.can_edit(project_id) and not private.issue_deleted(data ->> 'issueId'));

drop policy locations_all on public.locations;
create policy locations_read on public.locations for select to authenticated using (private.can_view(project_id));
create policy locations_insert on public.locations for insert to authenticated with check (private.can_edit(project_id));
create policy locations_update on public.locations for update to authenticated
  using (private.can_edit(project_id)) with check (private.can_edit(project_id));
create policy locations_delete on public.locations for delete to authenticated using (private.can_edit(project_id));

-- ---------------------------------------------------------------- changing
drop policy issues_insert on public.issues;
drop policy issues_update on public.issues;
create policy issues_insert on public.issues for insert to authenticated with check (private.can_edit(project_id));
create policy issues_update on public.issues for update to authenticated
  using (private.can_edit(project_id) and deleted_at is null)
  with check (private.can_edit(project_id) and deleted_at is null);

drop policy comments_insert on public.issue_comments;
drop policy comments_update on public.issue_comments;
create policy comments_insert on public.issue_comments for insert to authenticated with check (private.can_edit(project_id));
create policy comments_update on public.issue_comments for update to authenticated
  using (private.can_edit(project_id) and created_by = (select auth.uid()))
  with check (private.can_edit(project_id));

drop policy issue_attachments_insert on public.issue_attachments;
create policy issue_attachments_insert on public.issue_attachments for insert to authenticated with check (private.can_edit(project_id));

drop policy lookups_insert on public.lookups;
drop policy lookups_update on public.lookups;
create policy lookups_insert on public.lookups for insert to authenticated
  with check (case when project_id is null then private.is_admin() else private.can_edit(project_id) end);
create policy lookups_update on public.lookups for update to authenticated
  using (case when project_id is null then private.is_admin() else private.can_edit(project_id) end)
  with check (case when project_id is null then private.is_admin() else private.can_edit(project_id) end);

create or replace function private.can_upload_issue_photo(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select object_name ~ '^[^/]{1,64}/[^/]{1,64}/[A-Za-z0-9_-]{1,64}\.jpg$'
    and private.can_edit(split_part(object_name, '/', 1))
    and exists (
      select 1 from public.issues i
      where i.id = split_part(object_name, '/', 2) and i.project_id = split_part(object_name, '/', 1)
        and i.deleted_at is null
    )
$$;

-- A lead who is not on the team can assign an issue: the assignee still joins the team, as when a
-- team member assigns it. Same checks as before on who can be brought in.
create or replace function private.issue_person_member(pid text, uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  t text;
  r text;
begin
  if pid is null or uid is null or me is null or me = uid then return; end if;
  -- The person doing it must be active staff and able to edit this project's issues
  if not (private.is_staff() and private.can_edit(pid)) then return; end if;
  if exists (select 1 from public.project_members m where m.project_id = pid and m.user_id = uid) then return; end if;
  -- The person brought in must be active staff: a Diversified email, or a schedule only person
  -- with no email yet. Admins already see every project.
  select lower(coalesce(p.data ->> 'title', '')) into t
  from public.profiles p
  where p.id = uid
    and p.app_role <> 'admin'
    and coalesce(p.data ->> 'deactivated', '') <> 'true'
    and (p.email like '%@onediversified.com' or p.email = '');
  if not found then return; end if;
  r := case when t like '%programmer%' then 'programmer'
            when t like '%install%' then 'installer'
            when t like '%engineer%' or t like '%designer%' or t like '% de%' or t like 'de%' then 'de'
            else 'viewer' end;
  insert into public.project_members (id, project_id, user_id, data)
  values (
    pid || '|' || uid::text, pid, uid,
    jsonb_build_object('projectId', pid, 'userId', uid::text, 'role', r, 'source', 'issue')
  )
  on conflict (id) do nothing;
end $$;
