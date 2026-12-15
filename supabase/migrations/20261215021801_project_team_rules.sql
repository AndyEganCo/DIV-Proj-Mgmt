-- Project team rules (Andy, Dec 15).
-- 1. Nothing adds people to project teams on its own any more. Booking someone on the schedule
--    (drawing, commissioning), assigning them an issue, adding them to an issue's people or
--    @mentioning them leaves the team alone. Every Diversified staff member already sees every
--    project, so nobody needs to join a team to open an issue. Only the D365 import and people
--    managing the team put anyone on it. Existing members are left as they are.
-- 2. Anyone who can edit a project (its team, admins and leads: private.can_edit) manages its team
--    from the project page: add Diversified staff, change roles, remove people. Clients and
--    contractors still come in only through the portal invite, never as team rows made here.
-- 3. Someone working an issue without being on the team (its assignee, or a person responsible on
--    it) may change that issue and post updates on it. Nothing else on the project.
-- 4. Issue emails reach staff who are not on the team (assigned or mentioned), still only through
--    the email_allowed list.

-- ---------------------------------------------------------------- 1. no more auto adds
drop trigger if exists z_booking_member on public.assignments;
drop trigger if exists z_booking_member_moved on public.assignments;
drop trigger if exists z_issue_assignee_member on public.issues;
drop trigger if exists z_issue_assignee_member_changed on public.issues;
drop trigger if exists z_issue_people_member on public.issue_people;
drop trigger if exists y_comment_mention_members on public.issue_comments;
drop function if exists private.booking_member();
drop function if exists private.issue_assignee_member();
drop function if exists private.issue_people_member();
drop function if exists private.comment_mention_members();
drop function if exists private.issue_person_member(text, uuid);

-- ---------------------------------------------------------------- 2. team managed by editors
-- Active Diversified staff a team row may name: a Div email, a roster person with no email yet,
-- or an admin.
create or replace function private.is_staff_person(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid
      and coalesce(p.data ->> 'deactivated', '') <> 'true'
      and (p.app_role = 'admin' or p.email like '%@onediversified.com' or coalesce(p.email, '') = '')
  )
$$;
revoke all on function private.is_staff_person(uuid) from public, anon;
grant execute on function private.is_staff_person(uuid) to authenticated;

create or replace function private.can_manage_team(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_staff() and private.can_edit(pid)
$$;
revoke all on function private.can_manage_team(text) from public, anon;
grant execute on function private.can_manage_team(text) to authenticated;

-- A team row someone who is not an admin may write: staff only, staff roles only
create or replace function private.team_row_ok(pid text, uid uuid, d jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_manage_team(pid)
    and private.is_staff_person(uid)
    and coalesce(d ->> 'role', '') in ('pm', 'pc', 'de', 'lead', 'installer', 'programmer', 'viewer')
$$;
revoke all on function private.team_row_ok(text, uuid, jsonb) from public, anon;
grant execute on function private.team_row_ok(text, uuid, jsonb) to authenticated;

drop policy if exists members_admin_insert on public.project_members;
drop policy if exists members_admin_update on public.project_members;
drop policy if exists members_admin_delete on public.project_members;

create policy members_insert on public.project_members for insert to authenticated
  with check (private.is_admin() or private.team_row_ok(project_id, user_id, data));
create policy members_update on public.project_members for update to authenticated
  using (private.is_admin() or (private.can_manage_team(project_id) and private.is_staff_person(user_id)))
  with check (private.is_admin() or private.team_row_ok(project_id, user_id, data));
create policy members_delete on public.project_members for delete to authenticated
  using (private.is_admin() or (private.can_manage_team(project_id) and private.is_staff_person(user_id)));

-- ---------------------------------------------------------------- 3. working one issue
create or replace function private.works_on_issue(iid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select iid is not null and private.is_staff() and exists (
    select 1 from public.issues i
    where i.id = iid and i.deleted_at is null
      and (
        i.data ->> 'assigneeId' = (select auth.uid())::text
        or exists (
          select 1 from public.issue_people ip
          where ip.data ->> 'issueId' = iid
            and ip.data ->> 'personKind' = 'user'
            and ip.data ->> 'personId' = (select auth.uid())::text
            and ip.data ->> 'role' = 'responsible'
        )
      )
  )
$$;
revoke all on function private.works_on_issue(text) from public, anon;
grant execute on function private.works_on_issue(text) to authenticated;

drop policy if exists issues_update on public.issues;
create policy issues_update on public.issues for update to authenticated
  using ((private.can_edit(project_id) or private.works_on_issue(id)) and deleted_at is null)
  with check ((private.can_edit(project_id) or private.works_on_issue(id)) and deleted_at is null);

drop policy if exists comments_insert on public.issue_comments;
create policy comments_insert on public.issue_comments for insert to authenticated
  with check (private.can_edit(project_id) or private.works_on_issue(data ->> 'issueId'));

drop policy if exists comments_update on public.issue_comments;
create policy comments_update on public.issue_comments for update to authenticated
  using ((private.can_edit(project_id) or private.works_on_issue(data ->> 'issueId')) and created_by = (select auth.uid()))
  with check (private.can_edit(project_id) or private.works_on_issue(data ->> 'issueId'));

-- ---------------------------------------------------------------- 4. emails to staff off the team
create or replace function private.email_can_receive(uid uuid, pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    join public.email_allowed a on a.user_id = p.id
    where p.id = uid
      and coalesce(p.email, '') <> ''
      and (p.data -> 'signInOff') is distinct from 'true'::jsonb
      and coalesce(p.data ->> 'deactivated', '') <> 'true'
      and (u.banned_until is null or u.banned_until <= now())
      and (
        p.app_role = 'admin'
        or p.email like '%@onediversified.com'
        or exists (select 1 from public.project_members m where m.project_id = pid and m.user_id = uid)
      )
  )
$$;
