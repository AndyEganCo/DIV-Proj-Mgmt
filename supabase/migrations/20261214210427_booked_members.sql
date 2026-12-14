-- Booked people join the project team (Andy, Dec 14).
-- When someone is booked on a project on the team schedule, they become a member of that project,
-- so they can open it and see its issues. Membership is never removed by this: admins manage teams.
-- A booking someone makes for themselves never adds them, so nobody can book their way into a
-- project. Only people who may already book others (admins, directors, team leads for their own
-- team, checked by the bookings policies) can put someone on a project this way.
create or replace function private.booking_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  t text;
  r text;
begin
  if new.project_id is null or me is null or me = new.user_id then return null; end if;
  if exists (select 1 from public.project_members m where m.project_id = new.project_id and m.user_id = new.user_id) then return null; end if;
  select lower(coalesce(p.data ->> 'title', '')) into t from public.profiles p where p.id = new.user_id;
  r := case when t like '%programmer%' then 'programmer' when t like '%install%' then 'installer' else 'de' end;
  insert into public.project_members (id, project_id, user_id, data)
  values (
    new.project_id || '|' || new.user_id::text, new.project_id, new.user_id,
    jsonb_build_object('projectId', new.project_id, 'userId', new.user_id::text, 'role', r, 'source', 'schedule')
  )
  on conflict (id) do nothing;
  return null;
end $$;
revoke all on function private.booking_member() from public, anon, authenticated;

create trigger z_booking_member after insert on public.assignments
  for each row execute function private.booking_member();
create trigger z_booking_member_moved after update on public.assignments
  for each row when (new.project_id is distinct from old.project_id or new.user_id is distinct from old.user_id)
  execute function private.booking_member();

-- Backfill: everyone already booked on a linked project joins its team, stamped as the admin who
-- set this up. Admins already see every project and are left out.
do $$
declare
  admin_id uuid := (select id from public.profiles where email = 'aegan@onediversified.com' and app_role = 'admin');
begin
  if admin_id is null then return; end if;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  insert into public.project_members (id, project_id, user_id, data)
  select distinct on (a.project_id, a.user_id)
    a.project_id || '|' || a.user_id::text, a.project_id, a.user_id,
    jsonb_build_object(
      'projectId', a.project_id, 'userId', a.user_id::text, 'source', 'schedule',
      'role', case when lower(coalesce(p.data ->> 'title', '')) like '%programmer%' then 'programmer'
                   when lower(coalesce(p.data ->> 'title', '')) like '%install%' then 'installer' else 'de' end)
  from public.assignments a
  join public.profiles p on p.id = a.user_id
  where a.project_id is not null
    and p.app_role <> 'admin'
    and not exists (select 1 from public.project_members m where m.project_id = a.project_id and m.user_id = a.user_id)
  on conflict (id) do nothing;
end $$;
