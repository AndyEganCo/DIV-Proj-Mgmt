-- Assign an issue to anyone in the company (Andy, Dec 14).
-- Issue pickers suggest the project team first and search everyone at Diversified. Someone who is
-- not on the team could not open the issue under RLS, so when a staff member on the project assigns
-- an issue to them, or adds them to its people (responsible, consulted, told when complete,
-- watcher), they join the project team. Membership is never removed by this: admins manage teams.
-- Only Diversified staff can be brought in this way, and only by staff: never a client, a
-- contractor or a deactivated person, and never by them. Adding yourself never adds you.
create or replace function private.issue_person_member(pid text, uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  t text;
  r text;
begin
  if pid is null or uid is null or me is null or me = uid then return; end if;
  -- The person doing it must be active staff and able to edit this project's issues
  if not (private.is_staff() and private.is_member(pid)) then return; end if;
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
revoke all on function private.issue_person_member(text, uuid) from public, anon, authenticated;

create or replace function private.issue_assignee_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  begin
    uid := nullif(new.data ->> 'assigneeId', '')::uuid;
  exception when invalid_text_representation then
    return null;
  end;
  perform private.issue_person_member(new.project_id, uid);
  return null;
end $$;
revoke all on function private.issue_assignee_member() from public, anon, authenticated;

create trigger z_issue_assignee_member after insert on public.issues
  for each row execute function private.issue_assignee_member();
create trigger z_issue_assignee_member_changed after update on public.issues
  for each row when (new.data ->> 'assigneeId' is distinct from old.data ->> 'assigneeId')
  execute function private.issue_assignee_member();

create or replace function private.issue_people_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  if new.data ->> 'personKind' <> 'user' then return null; end if;
  begin
    uid := nullif(new.data ->> 'personId', '')::uuid;
  exception when invalid_text_representation then
    return null;
  end;
  perform private.issue_person_member(new.project_id, uid);
  return null;
end $$;
revoke all on function private.issue_people_member() from public, anon, authenticated;

create trigger z_issue_people_member after insert on public.issue_people
  for each row execute function private.issue_people_member();
