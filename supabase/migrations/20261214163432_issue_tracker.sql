-- Issue tracker on real data.
--
-- Each table keeps the app's record as `data` (jsonb), plus real columns for everything
-- security depends on: id, project_id, who created and changed it, and when. Row level
-- security decides who sees and changes what, from the project membership table:
--   * admins see and change everything
--   * a member of a project sees and works on that project's issues
--   * nobody else sees anything, and anon (not signed in) sees nothing at all
-- Server triggers stamp ids, project, author and time, so a browser cannot fake them.
-- D365 data is not copied: projects hold only their D365 Project ID, name and client.

-- ---------------------------------------------------------------- helpers
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  app_role text not null default 'member' check (app_role in ('admin', 'member')),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.app_role = 'admin' from public.profiles p where p.id = (select auth.uid())), false)
$$;

create table public.projects (
  id text primary key check (length(id) between 1 and 64),
  number text not null unique check (number ~ '^[A-Z][A-Z0-9]{1,11}-[0-9]{7}$'),
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint projects_data_size check (pg_column_size(data) < 65536)
);

create table public.project_members (
  id text primary key check (length(id) between 1 and 200),
  project_id text not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (project_id, user_id, id)
);
create index project_members_user_idx on public.project_members (user_id, project_id);

create or replace function private.is_member(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select pid is not null and (
    private.is_admin()
    or exists (select 1 from public.project_members m where m.project_id = pid and m.user_id = (select auth.uid()))
  )
$$;

revoke all on function private.is_admin() from public, anon;
revoke all on function private.is_member(text) from public, anon;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_member(text) to authenticated;

-- ---------------------------------------------------------------- stamping triggers
-- Ids, creator and creation time never change. Every change records who and when.
create or replace function private.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
    new.created_at := now();
  else
    if new.id is distinct from old.id then raise exception 'id cannot change'; end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  return new;
end $$;

-- Keeps the record's own fields in step with the trusted columns, and stamps author fields
-- with the signed in person. TG_ARGV[0]: field set to the user on insert (or ''),
-- TG_ARGV[1]: field set to the user on every change (or '').
create or replace function private.stamp_data() returns trigger
language plpgsql set search_path = '' as $$
declare
  me text := (select auth.uid())::text;
begin
  if jsonb_typeof(new.data) <> 'object' then raise exception 'data must be an object'; end if;
  if pg_column_size(new.data) > 262144 then raise exception 'record too large'; end if;
  new.data := new.data || jsonb_build_object('id', new.id);
  -- Tables with a project column: the record's projectId always matches it
  if to_jsonb(new) ? 'project_id' and (to_jsonb(new) ->> 'project_id') is not null then
    new.data := new.data || jsonb_build_object('projectId', to_jsonb(new) ->> 'project_id');
  end if;
  if tg_op = 'INSERT' and tg_argv[0] <> '' then
    new.data := new.data || jsonb_build_object(tg_argv[0], me);
  elsif tg_op = 'UPDATE' and tg_argv[0] <> '' then
    new.data := new.data || jsonb_build_object(tg_argv[0], old.data -> tg_argv[0]);
  end if;
  if tg_argv[1] <> '' then
    new.data := new.data || jsonb_build_object(tg_argv[1], me);
  end if;
  return new;
end $$;

-- Rows under an issue take their project from the issue, never from the browser.
-- Runs as the caller: an issue they cannot see leaves project_id empty and the insert fails.
create or replace function private.project_from_issue() returns trigger
language plpgsql set search_path = '' as $$
declare
  issue_id text := coalesce(new.data ->> 'issueId', case when new.data ->> 'entity' = 'issue' then new.data ->> 'entityId' end);
begin
  if issue_id is not null then
    new.project_id := (select i.project_id from public.issues i where i.id = issue_id);
  elsif tg_op = 'UPDATE' then
    new.project_id := old.project_id;
  end if;
  if tg_op = 'UPDATE' and new.project_id is distinct from old.project_id then raise exception 'project cannot change'; end if;
  return new;
end $$;

create or replace function private.project_fixed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.project_id is distinct from old.project_id then raise exception 'project cannot change'; end if;
  return new;
end $$;

-- ---------------------------------------------------------------- tables
create table public.organizations (
  id text primary key check (length(id) between 1 and 64),
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint organizations_kind check (data ->> 'kind' in ('diversified', 'client', 'subcontractor'))
);

create table public.contacts (
  id text primary key check (length(id) between 1 and 64),
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- Pick lists. project_id null means company wide.
create table public.lookups (
  id text primary key check (length(id) between 1 and 64),
  project_id text references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table public.locations (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table public.issues (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index issues_project_idx on public.issues (project_id);
-- Two people logging at once cannot both get T-0042
create unique index issues_project_seq on public.issues (project_id, ((data ->> 'seq')::int));

create table public.issue_people (
  id text primary key check (length(id) between 1 and 300),
  project_id text references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index issue_people_project_idx on public.issue_people (project_id);

create table public.issue_comments (
  id text primary key check (length(id) between 1 and 64),
  project_id text references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index issue_comments_project_idx on public.issue_comments (project_id);

-- Audit trail. Append only: no one can edit or delete history, not even admins.
create table public.activity (
  id text primary key check (length(id) between 1 and 64),
  project_id text references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index activity_project_idx on public.activity (project_id);

create table public.imports (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- Diversified itself. Added before the triggers, which stamp the signed in person.
insert into public.organizations (id, data, created_by) values ('org-div', '{"id":"org-div","name":"Diversified","kind":"diversified"}', '00000000-0000-0000-0000-000000000000');

-- The company wide pick lists from the Div issue tracker. Admins edit them later.
insert into public.lookups (id, data, created_by) values
  ('lk-activityArea-0', '{"id": "lk-activityArea-0", "list": "activityArea", "value": "Video Routing & Switching", "sortOrder": 0, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-1', '{"id": "lk-activityArea-1", "list": "activityArea", "value": "Audio Systems", "sortOrder": 1, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-2', '{"id": "lk-activityArea-2", "list": "activityArea", "value": "Lighting & Rigging", "sortOrder": 2, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-3', '{"id": "lk-activityArea-3", "list": "activityArea", "value": "Control Systems", "sortOrder": 3, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-4', '{"id": "lk-activityArea-4", "list": "activityArea", "value": "Network & IT", "sortOrder": 4, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-5', '{"id": "lk-activityArea-5", "list": "activityArea", "value": "Display & Projection", "sortOrder": 5, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-6', '{"id": "lk-activityArea-6", "list": "activityArea", "value": "Broadcast & Streaming", "sortOrder": 6, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-7', '{"id": "lk-activityArea-7", "list": "activityArea", "value": "Power & Infrastructure", "sortOrder": 7, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-8', '{"id": "lk-activityArea-8", "list": "activityArea", "value": "Cable & Termination", "sortOrder": 8, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-activityArea-9', '{"id": "lk-activityArea-9", "list": "activityArea", "value": "Client / Owner Coordination", "sortOrder": 9, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-0', '{"id": "lk-system-0", "list": "system", "value": "Video Switching", "sortOrder": 0, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-1', '{"id": "lk-system-1", "list": "system", "value": "Audio DSP", "sortOrder": 1, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-2', '{"id": "lk-system-2", "list": "system", "value": "Intercom", "sortOrder": 2, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-3', '{"id": "lk-system-3", "list": "system", "value": "Lighting Control", "sortOrder": 3, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-4', '{"id": "lk-system-4", "list": "system", "value": "Control System", "sortOrder": 4, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-5', '{"id": "lk-system-5", "list": "system", "value": "Network", "sortOrder": 5, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-6', '{"id": "lk-system-6", "list": "system", "value": "Streaming Encoders", "sortOrder": 6, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-7', '{"id": "lk-system-7", "list": "system", "value": "Cameras", "sortOrder": 7, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-8', '{"id": "lk-system-8", "list": "system", "value": "PA / Loudspeakers", "sortOrder": 8, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-system-9', '{"id": "lk-system-9", "list": "system", "value": "Display Walls", "sortOrder": 9, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-0', '{"id": "lk-reason-0", "list": "reason", "value": "Client Request", "sortOrder": 0, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-1', '{"id": "lk-reason-1", "list": "reason", "value": "Design Conflict", "sortOrder": 1, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-2', '{"id": "lk-reason-2", "list": "reason", "value": "Code / Compliance", "sortOrder": 2, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-3', '{"id": "lk-reason-3", "list": "reason", "value": "Coordination", "sortOrder": 3, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-4', '{"id": "lk-reason-4", "list": "reason", "value": "Cost", "sortOrder": 4, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-5', '{"id": "lk-reason-5", "list": "reason", "value": "Schedule", "sortOrder": 5, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-6', '{"id": "lk-reason-6", "list": "reason", "value": "Risk", "sortOrder": 6, "projectId": null}', '00000000-0000-0000-0000-000000000000'),
  ('lk-reason-7', '{"id": "lk-reason-7", "list": "reason", "value": "Information Needed", "sortOrder": 7, "projectId": null}', '00000000-0000-0000-0000-000000000000');

-- ---------------------------------------------------------------- triggers
create trigger stamp before insert or update on public.projects for each row execute function private.stamp();
create trigger stamp before insert or update on public.project_members for each row execute function private.stamp();
create trigger stamp before insert or update on public.organizations for each row execute function private.stamp();
create trigger stamp before insert or update on public.contacts for each row execute function private.stamp();
create trigger stamp before insert or update on public.lookups for each row execute function private.stamp();
create trigger stamp before insert or update on public.locations for each row execute function private.stamp();
create trigger stamp before insert or update on public.issues for each row execute function private.stamp();
create trigger stamp before insert or update on public.issue_people for each row execute function private.stamp();
create trigger stamp before insert or update on public.issue_comments for each row execute function private.stamp();
create trigger stamp before insert or update on public.activity for each row execute function private.stamp();
create trigger stamp before insert or update on public.imports for each row execute function private.stamp();

create trigger a_project_from_issue before insert or update on public.issue_people for each row execute function private.project_from_issue();
create trigger a_project_from_issue before insert or update on public.issue_comments for each row execute function private.project_from_issue();
create trigger a_project_from_issue before insert or update on public.activity for each row execute function private.project_from_issue();
create trigger a_project_fixed before update on public.issues for each row execute function private.project_fixed();
create trigger a_project_fixed before update on public.locations for each row execute function private.project_fixed();
create trigger a_project_fixed before update on public.imports for each row execute function private.project_fixed();
create trigger a_project_fixed before update on public.lookups for each row execute function private.project_fixed();
create trigger a_project_fixed before update on public.project_members for each row execute function private.project_fixed();

create trigger b_stamp_data before insert or update on public.projects for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.organizations for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.contacts for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.lookups for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.locations for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.issues for each row execute function private.stamp_data('createdById', 'updatedById');
create trigger b_stamp_data before insert or update on public.issue_people for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.issue_comments for each row execute function private.stamp_data('authorId', '');
create trigger b_stamp_data before insert or update on public.activity for each row execute function private.stamp_data('actorId', '');
create trigger b_stamp_data before insert or update on public.imports for each row execute function private.stamp_data('importedById', '');

-- Projects: the trusted D365 number column follows the record
create or replace function private.project_number() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.number := upper(new.data ->> 'number');
  new.data := new.data || jsonb_build_object('number', new.number, 'code', new.number);
  return new;
end $$;
create trigger a_project_number before insert or update on public.projects for each row execute function private.project_number();

-- Members: the trusted user column follows the record
create or replace function private.member_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.user_id := (new.data ->> 'userId')::uuid;
  new.project_id := coalesce(new.project_id, new.data ->> 'projectId');
  return new;
end $$;
create trigger a_member_user before insert or update on public.project_members for each row execute function private.member_user();

-- Profiles: created by the server when an admin adds a person in Supabase Auth.
-- Nobody can make themselves an admin: only an admin changes app_role.
create or replace function private.new_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  local text := split_part(new.email, '@', 1);
  pretty text := initcap(replace(replace(local, '.', ' '), '_', ' '));
begin
  insert into public.profiles (id, email, data)
  values (new.id, lower(new.email), jsonb_build_object('name', pretty, 'title', '', 'region', 'Faith & Performance', 'orgId', 'org-div', 'holidaySet', 'US', 'skills', '[]'::jsonb, 'avatarColor', '#141A55'))
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function private.new_profile() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.new_profile();

create or replace function private.profile_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id or new.email is distinct from old.email then raise exception 'id and email cannot change'; end if;
  -- Through the API (roles anon and authenticated) only an admin changes a role. The database
  -- owner, working in the Supabase dashboard or a migration, names the first admin.
  if new.app_role is distinct from old.app_role and current_user in ('anon', 'authenticated') and not private.is_admin() then
    raise exception 'only admins change roles';
  end if;
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end $$;
create trigger guard before update on public.profiles for each row execute function private.profile_guard();

-- ---------------------------------------------------------------- row level security
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.organizations enable row level security;
alter table public.contacts enable row level security;
alter table public.lookups enable row level security;
alter table public.locations enable row level security;
alter table public.issues enable row level security;
alter table public.issue_people enable row level security;
alter table public.issue_comments enable row level security;
alter table public.activity enable row level security;
alter table public.imports enable row level security;

-- Signed out visitors get nothing, whatever the policies say
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- Profiles: everyone signed in sees the team list (Div staff only for now; narrow this before
-- clients or contractors get accounts). Only admins edit people.
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_admin_update on public.profiles for update to authenticated using (private.is_admin()) with check (private.is_admin());

-- Projects: members see theirs, admins see and manage all
create policy projects_read on public.projects for select to authenticated using (private.is_member(id));
create policy projects_admin_insert on public.projects for insert to authenticated with check (private.is_admin());
create policy projects_admin_update on public.projects for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy projects_admin_delete on public.projects for delete to authenticated using (private.is_admin());

create policy members_read on public.project_members for select to authenticated using (private.is_member(project_id));
create policy members_admin_insert on public.project_members for insert to authenticated with check (private.is_admin());
create policy members_admin_update on public.project_members for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy members_admin_delete on public.project_members for delete to authenticated using (private.is_admin());

-- Organizations (Diversified and clients): readable by staff, managed by admins
create policy orgs_read on public.organizations for select to authenticated using (true);
create policy orgs_admin_insert on public.organizations for insert to authenticated with check (private.is_admin());
create policy orgs_admin_update on public.organizations for update to authenticated using (private.is_admin()) with check (private.is_admin());

-- Outside contacts (owner reps, GC PMs): an import may add them; only the creator or an admin edits
create policy contacts_read on public.contacts for select to authenticated using (true);
create policy contacts_insert on public.contacts for insert to authenticated with check (true);
create policy contacts_update on public.contacts for update to authenticated using (created_by = (select auth.uid()) or private.is_admin()) with check (true);
create policy contacts_admin_delete on public.contacts for delete to authenticated using (private.is_admin());

-- Pick lists: company wide ones by admins, project ones by members
create policy lookups_read on public.lookups for select to authenticated using (project_id is null or private.is_member(project_id));
create policy lookups_insert on public.lookups for insert to authenticated with check (case when project_id is null then private.is_admin() else private.is_member(project_id) end);
create policy lookups_update on public.lookups for update to authenticated using (case when project_id is null then private.is_admin() else private.is_member(project_id) end) with check (case when project_id is null then private.is_admin() else private.is_member(project_id) end);

-- Project work: members of the project
create policy locations_all on public.locations for all to authenticated using (private.is_member(project_id)) with check (private.is_member(project_id));

create policy issues_read on public.issues for select to authenticated using (private.is_member(project_id));
create policy issues_insert on public.issues for insert to authenticated with check (private.is_member(project_id));
create policy issues_update on public.issues for update to authenticated using (private.is_member(project_id)) with check (private.is_member(project_id));
-- Deleting an issue (undoing an import) is for whoever created it, or an admin
create policy issues_delete on public.issues for delete to authenticated using (private.is_member(project_id) and (created_by = (select auth.uid()) or private.is_admin()));

create policy issue_people_all on public.issue_people for all to authenticated using (private.is_member(project_id)) with check (private.is_member(project_id));

create policy comments_read on public.issue_comments for select to authenticated using (private.is_member(project_id));
create policy comments_insert on public.issue_comments for insert to authenticated with check (private.is_member(project_id));
create policy comments_update on public.issue_comments for update to authenticated using (private.is_member(project_id) and created_by = (select auth.uid())) with check (private.is_member(project_id));
create policy comments_delete on public.issue_comments for delete to authenticated using (private.is_member(project_id) and (created_by = (select auth.uid()) or private.is_admin()));

create policy activity_read on public.activity for select to authenticated using (private.is_member(project_id));
create policy activity_insert on public.activity for insert to authenticated with check (private.is_member(project_id));

create policy imports_read on public.imports for select to authenticated using (private.is_member(project_id));
create policy imports_insert on public.imports for insert to authenticated with check (private.is_member(project_id));
create policy imports_update on public.imports for update to authenticated using (private.is_member(project_id)) with check (private.is_member(project_id));

