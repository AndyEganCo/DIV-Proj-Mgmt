-- Team schedule on real data: teams, bookings, time off, move and booking requests, view
-- settings, and a read only project directory so schedulers can see every project's name.
--
-- Same pattern as the issue tracker: the app's record is `data` (jsonb) and every column
-- security depends on (who the booking is for, which project, who asked) is set by a server
-- trigger from the record, never trusted from the browser as sent.
--
-- Who can do what (mirrors src/data/api/bookingRights.ts):
--   * only Diversified staff (an @onediversified.com account, or an admin) see anything here
--   * leaders (admins, and people whose title says director or vice president) change anyone's
--     bookings; team leads change bookings for the people on the teams they lead, and their own
--   * everyone else updates progress on their own bookings, adds and removes their own PTO or
--     comp time, asks to move their own bookings, and (as a project member) asks for a booking
--   * admins manage teams, holidays and view settings

-- ---------------------------------------------------------------- helpers
create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and (p.app_role = 'admin' or p.email like '%@onediversified.com')
  )
$$;

create or replace function private.is_leader() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (p.app_role = 'admin'
        or (p.email like '%@onediversified.com' and coalesce(p.data ->> 'title', '') ~* '(director|vice president|\mvp\M)'))
  )
$$;

create table public.teams (
  id text primary key check (length(id) between 1 and 64),
  lead_id uuid references public.profiles (id) on delete set null,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index teams_lead_idx on public.teams (lead_id);

-- Can the signed in person change this person's bookings?
-- Team leads must be staff too: an admin could set an outside person as a lead by mistake
create or replace function private.manages(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select uid is not null and private.is_staff() and (
    private.is_leader()
    or exists (
      select 1 from public.teams t
      where t.lead_id = (select auth.uid())
        and (uid = (select auth.uid()) or exists (select 1 from public.profiles p where p.id = uid and p.data ->> 'teamId' = t.id))
    )
  )
$$;

-- Leaders and team leads: the people who decide requests
create or replace function private.is_scheduler() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_leader() or (private.is_staff() and exists (select 1 from public.teams t where t.lead_id = (select auth.uid())))
$$;

-- The project's PM may ask to move a booking on it
create or replace function private.is_pm_of(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select pid is not null and exists (select 1 from public.projects p where p.id = pid and p.data ->> 'pmId' = (select auth.uid())::text)
$$;

revoke all on function private.is_staff() from public, anon;
revoke all on function private.is_leader() from public, anon;
revoke all on function private.manages(uuid) from public, anon;
revoke all on function private.is_scheduler() from public, anon;
revoke all on function private.is_pm_of(text) from public, anon;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_leader() to authenticated;
grant execute on function private.manages(uuid) to authenticated;
grant execute on function private.is_scheduler() to authenticated;
grant execute on function private.is_pm_of(text) to authenticated;

-- ---------------------------------------------------------------- tables
create table public.assignments (
  id text primary key check (length(id) between 1 and 64),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- null for internal work: training, bid support
  project_id text references public.projects (id) on delete set null,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index assignments_user_idx on public.assignments (user_id);
create index assignments_project_idx on public.assignments (project_id);

-- PTO and comp time for one person (user_id), or a holiday for a whole holiday set (user_id null)
create table public.time_off (
  id text primary key check (length(id) between 1 and 64),
  user_id uuid references public.profiles (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index time_off_user_idx on public.time_off (user_id);

create table public.move_requests (
  id text primary key check (length(id) between 1 and 64),
  assignment_id text not null references public.assignments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_id text references public.projects (id) on delete set null,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index move_requests_assignment_idx on public.move_requests (assignment_id);
create index move_requests_user_idx on public.move_requests (user_id);
create index move_requests_project_idx on public.move_requests (project_id);

create table public.assignment_requests (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index assignment_requests_project_idx on public.assignment_requests (project_id);

create table public.view_scopes (
  id text primary key check (length(id) between 1 and 64),
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- Every project's number, name and client, for the schedule. Kept by the server from
-- public.projects and public.organizations; nobody writes it through the API.
create table public.project_directory (
  id text primary key references public.projects (id) on delete cascade,
  number text not null,
  name text not null,
  client_name text,
  updated_at timestamptz not null default now()
);

-- Company holidays, from the demo's calendar with each year's observed dates. Admins change
-- them later. Added before the triggers, which stamp the signed in person.
insert into public.time_off (id, data, created_by)
select v.id, jsonb_build_object('id', v.id, 'userId', null, 'holidaySet', v.hs, 'type', 'Holiday', 'label', v.label, 'start', v.d, 'end', v.d), '00000000-0000-0000-0000-000000000000'
from (values
  ('h-US-2026-0', 'US', 'New Year''s Day', '2026-01-01'),
  ('h-US-2026-1', 'US', 'Memorial Day', '2026-05-25'),
  ('h-US-2026-2', 'US', 'Independence Day', '2026-07-03'),
  ('h-US-2026-3', 'US', 'Labor Day', '2026-09-07'),
  ('h-US-2026-4', 'US', 'Thanksgiving', '2026-11-26'),
  ('h-US-2026-5', 'US', 'Day after Thanksgiving', '2026-11-27'),
  ('h-US-2026-6', 'US', 'Christmas Day', '2026-12-25'),
  ('h-US-2027-0', 'US', 'New Year''s Day', '2027-01-01'),
  ('h-US-2027-1', 'US', 'Memorial Day', '2027-05-31'),
  ('h-US-2027-2', 'US', 'Independence Day', '2027-07-05'),
  ('h-US-2027-3', 'US', 'Labor Day', '2027-09-06'),
  ('h-US-2027-4', 'US', 'Thanksgiving', '2027-11-25'),
  ('h-US-2027-5', 'US', 'Day after Thanksgiving', '2027-11-26'),
  ('h-US-2027-6', 'US', 'Christmas Day', '2027-12-24'),
  ('h-IN-2026-0', 'IN', 'New Year''s Day', '2026-01-01'),
  ('h-IN-2026-1', 'IN', 'Republic Day', '2026-01-26'),
  ('h-IN-2026-2', 'IN', 'Holi', '2026-03-04'),
  ('h-IN-2026-3', 'IN', 'Independence Day', '2026-08-15'),
  ('h-IN-2026-4', 'IN', 'Gandhi Jayanti', '2026-10-02'),
  ('h-IN-2026-5', 'IN', 'Diwali', '2026-11-08'),
  ('h-IN-2026-6', 'IN', 'Christmas Day', '2026-12-25'),
  ('h-IN-2027-0', 'IN', 'New Year''s Day', '2027-01-01'),
  ('h-IN-2027-1', 'IN', 'Republic Day', '2027-01-26'),
  ('h-IN-2027-2', 'IN', 'Holi', '2027-03-22'),
  ('h-IN-2027-3', 'IN', 'Independence Day', '2027-08-15'),
  ('h-IN-2027-4', 'IN', 'Gandhi Jayanti', '2027-10-02'),
  ('h-IN-2027-5', 'IN', 'Diwali', '2027-10-29'),
  ('h-IN-2027-6', 'IN', 'Christmas Day', '2027-12-25')
) as v (id, hs, label, d);

-- ---------------------------------------------------------------- column and record triggers
create or replace function private.team_cols() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.lead_id := nullif(new.data ->> 'leadId', '')::uuid;
  if coalesce(trim(new.data ->> 'name'), '') = '' then raise exception 'a team needs a name'; end if;
  return new;
end $$;

create or replace function private.valid_range(d jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(d ->> 'start', '') ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(d ->> 'end', '') ~ '^\d{4}-\d{2}-\d{2}$' and d ->> 'end' >= d ->> 'start'
$$;

create or replace function private.assignment_cols() returns trigger
language plpgsql set search_path = '' as $$
declare
  alloc numeric;
  pct numeric;
begin
  new.user_id := (new.data ->> 'userId')::uuid;
  new.project_id := nullif(new.data ->> 'projectId', '');
  if not private.valid_range(new.data) then raise exception 'a booking needs a start and end date, in order'; end if;
  alloc := (new.data ->> 'allocation')::numeric;
  if alloc is null or alloc < 5 or alloc > 100 then raise exception 'allocation must be between 5 and 100 percent'; end if;
  pct := coalesce((new.data ->> 'percentComplete')::numeric, 0);
  if pct < 0 or pct > 100 then raise exception 'percent complete must be between 0 and 100'; end if;
  if coalesce(new.data ->> 'status', 'Planned') not in ('Planned', 'In Progress', 'Complete') then raise exception 'unknown status'; end if;
  return new;
end $$;

-- Someone who does not manage the person on a booking (the person themselves) may change only
-- its progress. Runs after the record is normalised, so only real changes count.
create or replace function private.assignment_self_edit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.manages(old.user_id) then
    if new.user_id is distinct from old.user_id
      or (new.data - 'percentComplete' - 'status') is distinct from (old.data - 'percentComplete' - 'status') then
      raise exception 'only a manager can change this booking';
    end if;
  end if;
  return new;
end $$;

create or replace function private.time_off_cols() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.user_id := nullif(new.data ->> 'userId', '')::uuid;
  if not private.valid_range(new.data) then raise exception 'time off needs a start and end date, in order'; end if;
  if coalesce(new.data ->> 'type', '') not in ('PTO', 'Comp', 'Holiday') then raise exception 'unknown time off type'; end if;
  if (new.user_id is null) <> (new.data ->> 'type' = 'Holiday') then raise exception 'holidays are for a holiday set, other time off is for a person'; end if;
  if new.user_id is null and coalesce(new.data ->> 'holidaySet', '') not in ('US', 'IN') then raise exception 'a holiday needs a holiday set'; end if;
  return new;
end $$;

-- A move request is about one booking: the person and project come from the booking, and a
-- new request is always pending. After that only the decision fields change.
create or replace function private.move_request_cols() returns trigger
language plpgsql set search_path = '' as $$
declare
  a record;
begin
  if tg_op = 'INSERT' then
    select x.user_id, x.project_id, x.data into a from public.assignments x where x.id = new.data ->> 'assignmentId';
    if not found then raise exception 'booking not found'; end if;
    new.assignment_id := new.data ->> 'assignmentId';
    new.user_id := a.user_id;
    new.project_id := a.project_id;
    new.data := new.data || jsonb_build_object('userId', a.user_id, 'status', 'Pending', 'fromStart', a.data -> 'start', 'fromEnd', a.data -> 'end')
      - 'decidedById' - 'decidedAt' - 'decisionNote';
  else
    new.assignment_id := old.assignment_id;
    new.user_id := old.user_id;
    new.project_id := old.project_id;
    if (new.data - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote') is distinct from (old.data - 'status' - 'decidedById' - 'decidedAt' - 'decisionNote') then
      raise exception 'only the decision on a move request can change';
    end if;
    if old.data ->> 'status' <> 'Pending' then raise exception 'this request was already decided'; end if;
    if new.data ->> 'status' not in ('Approved', 'Declined') then raise exception 'unknown decision'; end if;
    new.data := new.data || jsonb_build_object('decidedById', (select auth.uid()));
  end if;
  if not private.valid_range(new.data) then raise exception 'pick a start and end date, in order'; end if;
  return new;
end $$;

-- A booking request starts pending. The approver may change its details, and records who decided.
create or replace function private.assignment_request_cols() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- The approver may move a request to another project; the policies check both sides
  new.project_id := new.data ->> 'projectId';
  if tg_op = 'INSERT' then
    new.data := new.data || jsonb_build_object('status', 'Pending') - 'decidedById' - 'decidedAt' - 'assignedUserId' - 'assignmentId' - 'decisionNote' - 'changes';
  else
    if old.data ->> 'status' <> 'Pending' then raise exception 'this request was already decided'; end if;
    if new.data ->> 'requestedById' is distinct from old.data ->> 'requestedById' then raise exception 'requester cannot change'; end if;
    if new.data ->> 'status' <> 'Pending' then
      new.data := new.data || jsonb_build_object('decidedById', (select auth.uid()));
    end if;
  end if;
  return new;
end $$;

-- The directory follows projects and client names
create or replace function private.sync_project_directory() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_directory (id, number, name, client_name, updated_at)
  values (
    new.id,
    new.number,
    coalesce(new.data ->> 'name', ''),
    (select o.data ->> 'name' from public.organizations o where o.id = new.data ->> 'clientOrgId'),
    now()
  )
  on conflict (id) do update set number = excluded.number, name = excluded.name, client_name = excluded.client_name, updated_at = now();
  return null;
end $$;

create or replace function private.sync_client_names() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.data ->> 'name' is distinct from old.data ->> 'name' then
    update public.project_directory d set client_name = new.data ->> 'name', updated_at = now()
    from public.projects p
    where p.id = d.id and p.data ->> 'clientOrgId' = new.id;
  end if;
  return null;
end $$;

revoke all on function private.sync_project_directory() from public, anon, authenticated;
revoke all on function private.sync_client_names() from public, anon, authenticated;
revoke all on function private.valid_range(jsonb) from public, anon;
grant execute on function private.valid_range(jsonb) to authenticated;

-- ---------------------------------------------------------------- triggers
create trigger stamp before insert or update on public.teams for each row execute function private.stamp();
create trigger stamp before insert or update on public.assignments for each row execute function private.stamp();
create trigger stamp before insert or update on public.time_off for each row execute function private.stamp();
create trigger stamp before insert or update on public.move_requests for each row execute function private.stamp();
create trigger stamp before insert or update on public.assignment_requests for each row execute function private.stamp();
create trigger stamp before insert or update on public.view_scopes for each row execute function private.stamp();

create trigger a_team_cols before insert or update on public.teams for each row execute function private.team_cols();
create trigger a_assignment_cols before insert or update on public.assignments for each row execute function private.assignment_cols();
create trigger a_time_off_cols before insert or update on public.time_off for each row execute function private.time_off_cols();
create trigger a_move_request_cols before insert or update on public.move_requests for each row execute function private.move_request_cols();
create trigger a_assignment_request_cols before insert or update on public.assignment_requests for each row execute function private.assignment_request_cols();

create trigger b_stamp_data before insert or update on public.teams for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.assignments for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.time_off for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.move_requests for each row execute function private.stamp_data('requestedById', '');
create trigger b_stamp_data before insert or update on public.assignment_requests for each row execute function private.stamp_data('requestedById', '');
create trigger b_stamp_data before insert or update on public.view_scopes for each row execute function private.stamp_data('updatedById', 'updatedById');

create trigger c_self_edit before update on public.assignments for each row execute function private.assignment_self_edit();

create trigger z_directory after insert or update on public.projects for each row execute function private.sync_project_directory();
create trigger z_directory after update on public.organizations for each row execute function private.sync_client_names();

-- Projects that already exist
insert into public.project_directory (id, number, name, client_name)
select p.id, p.number, coalesce(p.data ->> 'name', ''), (select o.data ->> 'name' from public.organizations o where o.id = p.data ->> 'clientOrgId')
from public.projects p
on conflict (id) do nothing;

-- ---------------------------------------------------------------- row level security
alter table public.teams enable row level security;
alter table public.assignments enable row level security;
alter table public.time_off enable row level security;
alter table public.move_requests enable row level security;
alter table public.assignment_requests enable row level security;
alter table public.view_scopes enable row level security;
alter table public.project_directory enable row level security;

revoke all on public.teams, public.assignments, public.time_off, public.move_requests, public.assignment_requests, public.view_scopes, public.project_directory from anon;
-- The directory is read only through the API
revoke insert, update, delete, truncate, references, trigger on public.project_directory from authenticated;

create policy teams_read on public.teams for select to authenticated using (private.is_staff());
create policy teams_admin_insert on public.teams for insert to authenticated with check (private.is_admin());
create policy teams_admin_update on public.teams for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy teams_admin_delete on public.teams for delete to authenticated using (private.is_admin());

create policy assignments_read on public.assignments for select to authenticated using (private.is_staff());
create policy assignments_insert on public.assignments for insert to authenticated with check (private.manages(user_id));
-- The person on a booking may update it too; the c_self_edit trigger limits them to progress
create policy assignments_update on public.assignments for update to authenticated
  using (private.manages(user_id) or user_id = (select auth.uid()))
  with check (private.manages(user_id) or user_id = (select auth.uid()));
create policy assignments_delete on public.assignments for delete to authenticated using (private.manages(user_id));

create policy time_off_read on public.time_off for select to authenticated using (private.is_staff());
create policy time_off_insert on public.time_off for insert to authenticated with check (
  case when user_id is null then private.is_admin()
  else private.manages(user_id) or (user_id = (select auth.uid()) and data ->> 'type' in ('PTO', 'Comp')) end);
create policy time_off_update on public.time_off for update to authenticated
  using (case when user_id is null then private.is_admin()
    else private.manages(user_id) or (user_id = (select auth.uid()) and data ->> 'type' in ('PTO', 'Comp')) end)
  with check (case when user_id is null then private.is_admin()
    else private.manages(user_id) or (user_id = (select auth.uid()) and data ->> 'type' in ('PTO', 'Comp')) end);
create policy time_off_delete on public.time_off for delete to authenticated using (
  case when user_id is null then private.is_admin()
  else private.manages(user_id) or (user_id = (select auth.uid()) and data ->> 'type' in ('PTO', 'Comp')) end);

create policy move_requests_read on public.move_requests for select to authenticated
  using (created_by = (select auth.uid()) or user_id = (select auth.uid()) or private.manages(user_id));
create policy move_requests_insert on public.move_requests for insert to authenticated
  with check (private.is_staff() and (user_id = (select auth.uid()) or private.is_pm_of(project_id) or private.manages(user_id)));
create policy move_requests_decide on public.move_requests for update to authenticated
  using (private.manages(user_id)) with check (private.manages(user_id));

create policy assignment_requests_read on public.assignment_requests for select to authenticated
  using (created_by = (select auth.uid()) or private.is_member(project_id) or private.is_scheduler());
create policy assignment_requests_insert on public.assignment_requests for insert to authenticated
  with check (private.is_staff() and private.is_member(project_id));
-- Directors and admins decide booking requests (canApproveRequests in src/data/api/requests.ts)
create policy assignment_requests_decide on public.assignment_requests for update to authenticated
  using (private.is_leader()) with check (private.is_leader());

create policy view_scopes_read on public.view_scopes for select to authenticated using (private.is_staff());
create policy view_scopes_admin_insert on public.view_scopes for insert to authenticated with check (private.is_admin());
create policy view_scopes_admin_update on public.view_scopes for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy view_scopes_admin_delete on public.view_scopes for delete to authenticated using (private.is_admin());

create policy project_directory_read on public.project_directory for select to authenticated using (private.is_staff());

-- Schedule history has no project member check that fits (a booking can be internal work), so
-- staff read and add it. Only these entities, and only rows with no project column.
create policy activity_schedule_read on public.activity for select to authenticated
  using (project_id is null and data ->> 'entity' in ('assignment', 'timeOff', 'moveRequest', 'assignmentRequest', 'viewScope') and private.is_staff());
create policy activity_schedule_insert on public.activity for insert to authenticated
  with check (project_id is null and data ->> 'entity' in ('assignment', 'timeOff', 'moveRequest', 'assignmentRequest', 'viewScope') and private.is_staff());
