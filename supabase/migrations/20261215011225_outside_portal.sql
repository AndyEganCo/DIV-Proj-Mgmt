-- Client and contractor portal on the beta (invite only, no Microsoft).
--
-- People outside Diversified (clients and invited contractors) never read or write a table. Every
-- public table and storage get a restrictive policy that lets only active Diversified staff through,
-- with one exception: a person's own profile row. Outsiders reach the portal only through the
-- security definer functions below, which return client safe fields for the projects they were
-- invited to, and nothing else:
--   - clients see items the team marked Client visible, and only the updates marked Shared with client
--   - contractors see items assigned to them (or that name them), with the same shared updates rule
--   - both see the project name, number, client, site address, the Diversified team's names, titles
--     and emails, the project conversation, and who else on their side has access
-- Never: other projects, internal notes, budgets, D365 details, the team schedule, staff lists,
-- photos, or any other person's email outside the project team.
--
-- Access is given only by the Edge Function portal-access (service role), after it checks the
-- caller is staff who can edit the project (public.portal_can_manage). The browser cannot add or
-- remove portal access.
--
-- This also takes direct table access away from any other non Diversified account, which before
-- could read profiles, organizations and contacts, and the issues of a project it was on.

-- ---------------------------------------------------------------- staff only, everywhere
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'profiles'
  loop
    execute format('create policy staff_only on public.%I as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()))', t);
  end loop;
end $$;

-- Profiles: staff see everyone; anyone else sees and edits only their own row
create policy staff_or_self on public.profiles as restrictive for all to authenticated
  using ((select private.is_staff()) or id = (select auth.uid()))
  with check ((select private.is_staff()) or id = (select auth.uid()));

-- Storage (avatars, issue photos): staff only
create policy staff_only on storage.objects as restrictive for all to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));

-- ---------------------------------------------------------------- who has portal access
create table public.portal_members (
  id text primary key check (id = project_id || '|' || user_id::text),
  project_id text not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  audience text not null check (audience in ('client', 'contractor')),
  -- company, and who sent the last invite email and when
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 4096),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);
create index portal_members_user_idx on public.portal_members (user_id);
alter table public.portal_members enable row level security;
revoke all on public.portal_members from anon, authenticated;
grant select on public.portal_members to authenticated;
create policy portal_members_read on public.portal_members for select to authenticated using (private.can_view(project_id));
create policy active_only on public.portal_members as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));
create policy staff_only on public.portal_members as restrictive for all to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));
create trigger audit after insert or update or delete on public.portal_members for each row execute function private.audit_row();

-- ---------------------------------------------------------------- the project conversation
create table public.portal_messages (
  id uuid primary key default gen_random_uuid(),
  project_id text not null references public.projects (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index portal_messages_project_idx on public.portal_messages (project_id, created_at);
create index portal_messages_author_idx on public.portal_messages (author_id);
alter table public.portal_messages enable row level security;
revoke all on public.portal_messages from anon, authenticated;
grant select on public.portal_messages to authenticated;
create policy portal_messages_read on public.portal_messages for select to authenticated using (private.can_view(project_id));
create policy active_only on public.portal_messages as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));
create policy staff_only on public.portal_messages as restrictive for all to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));

-- Portal messages show in the team's bell. Other threads add kinds too, so read the live list
-- (stored either as ARRAY['a'::text, ...] or as '{a,b}'::text[]) and add ours, never retype it.
do $$
declare
  def text;
  kinds text[];
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c
  where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  select array(
    select distinct k from (
      select (regexp_matches(def, '''([a-z_]+)''', 'g'))[1] k
      union all
      select unnest(string_to_array(substring(def from '\{([a-z_,]*)\}'), ','))
    ) s where k is not null and k <> ''
  ) into kinds;
  if coalesce(array_length(kinds, 1), 0) < 10 then raise exception 'could not read the notification kinds from %', def; end if;
  kinds := array(select distinct x from unnest(kinds || array['portal_message']) x order by x);
  alter table public.notifications drop constraint notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

-- ---------------------------------------------------------------- helpers
-- The signed in person's portal side on a project: 'client', 'contractor' or null. Never for staff.
create or replace function private.portal_audience(pid text) returns text
language sql stable security definer set search_path = '' as $$
  select m.audience from public.portal_members m
  where m.project_id = pid and m.user_id = (select auth.uid())
    and private.is_active() and not private.is_staff()
$$;
revoke all on function private.portal_audience(text) from public, anon;
grant execute on function private.portal_audience(text) to authenticated;

-- Staff who may give or take away portal access on a project: the team and leads (can_edit)
create or replace function public.portal_can_manage(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_staff() and private.can_edit(pid)
$$;
revoke all on function public.portal_can_manage(text) from public, anon;
grant execute on function public.portal_can_manage(text) to authenticated;

-- ---------------------------------------------------------------- who am I
create or replace function public.portal_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'staff', private.is_staff(),
    'portal', not private.is_staff() and private.is_active()
      and exists (select 1 from public.portal_members m where m.user_id = (select auth.uid())),
    'name', private.person_name((select auth.uid())),
    'email', (select p.email from public.profiles p where p.id = (select auth.uid()))
  )
$$;
revoke all on function public.portal_me() from public, anon;
grant execute on function public.portal_me() to authenticated;

-- ---------------------------------------------------------------- items shared with me
-- Issue ids an outsider may see on a project, by their side
create or replace function private.portal_issue_ids(pid text) returns setof text
language sql stable security definer set search_path = '' as $$
  select i.id from public.issues i
  where i.project_id = pid and i.deleted_at is null
    and case private.portal_audience(pid)
      when 'client' then (i.data ->> 'clientVisible') = 'true'
      when 'contractor' then (i.data ->> 'assigneeId') = (select auth.uid())::text
        or exists (
          select 1 from public.issue_people ip
          where ip.data ->> 'issueId' = i.id and ip.data ->> 'personKind' = 'user'
            and ip.data ->> 'personId' = (select auth.uid())::text
        )
      else false
    end
$$;
revoke all on function private.portal_issue_ids(text) from public, anon;
grant execute on function private.portal_issue_ids(text) to authenticated;

-- ---------------------------------------------------------------- my projects
create or replace function public.portal_projects() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', pr.id,
      'number', pr.number,
      'name', coalesce(pr.data ->> 'name', pr.number),
      'clientName', coalesce(o.data ->> 'name', pr.data #>> '{d365,customerName}'),
      'siteAddress', pr.data ->> 'siteAddress',
      'audience', m.audience,
      'openItems', (select count(*) from public.issues i where i.id in (select private.portal_issue_ids(pr.id))
        and coalesce(i.data ->> 'status', '') not in ('Complete', 'Cancelled')),
      'lastMessageAt', (select max(pm.created_at) from public.portal_messages pm where pm.project_id = pr.id)
    ) x
    from public.portal_members m
    join public.projects pr on pr.id = m.project_id
    left join public.organizations o on o.id = pr.data ->> 'clientOrgId'
    where m.user_id = (select auth.uid()) and private.portal_audience(pr.id) is not null
  ) s
$$;
revoke all on function public.portal_projects() from public, anon;
grant execute on function public.portal_projects() to authenticated;

-- ---------------------------------------------------------------- the conversation (both sides)
create or replace function private.portal_thread(pid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', pm.id,
    'body', pm.body,
    'createdAt', pm.created_at,
    'authorName', private.person_name(pm.author_id),
    'side', case when a.id is null then 'diversified'
                 when a.app_role = 'admin' or a.email like '%@onediversified.com' then 'diversified'
                 else 'outside' end,
    'company', case when a.email like '%@onediversified.com' or a.app_role = 'admin' then 'Diversified'
                    else coalesce(nullif(btrim(om.data ->> 'company'), ''), '') end,
    'mine', pm.author_id = (select auth.uid())
  ) order by pm.created_at, pm.id), '[]'::jsonb)
  from public.portal_messages pm
  left join public.profiles a on a.id = pm.author_id
  left join public.portal_members om on om.project_id = pm.project_id and om.user_id = pm.author_id
  where pm.project_id = pid
$$;
revoke all on function private.portal_thread(text) from public, anon, authenticated;

-- The conversation for the staff Client portal tab, or for an outsider on the project
create or replace function public.portal_messages_for(pid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.can_view(pid) or private.portal_audience(pid) is not null) then
    raise exception 'not shared with you' using errcode = '42501';
  end if;
  return private.portal_thread(pid);
end $$;
revoke all on function public.portal_messages_for(text) from public, anon;
grant execute on function public.portal_messages_for(text) to authenticated;

-- ---------------------------------------------------------------- one project, client safe
create or replace function public.portal_project(pid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  side text := private.portal_audience(pid);
  me uuid := (select auth.uid());
  my_company text;
begin
  if side is null then raise exception 'not shared with you' using errcode = '42501'; end if;
  select coalesce(nullif(btrim(m.data ->> 'company'), ''), '') into my_company
  from public.portal_members m where m.project_id = pid and m.user_id = me;
  return (
    select jsonb_build_object(
      'project', jsonb_build_object(
        'id', pr.id,
        'number', pr.number,
        'name', coalesce(pr.data ->> 'name', pr.number),
        'clientName', coalesce(o.data ->> 'name', pr.data #>> '{d365,customerName}'),
        'siteAddress', pr.data ->> 'siteAddress'
      ),
      'audience', side,
      -- The Diversified team: names, titles, roles and work emails. Active staff only.
      'team', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', private.person_name(p.id),
          'title', coalesce(p.data ->> 'title', ''),
          'role', coalesce(tm.data ->> 'role', ''),
          'email', p.email,
          'pm', p.id::text = pr.data ->> 'pmId'
        ) order by (p.id::text = pr.data ->> 'pmId') desc, p.data ->> 'name')
        from public.project_members tm
        join public.profiles p on p.id = tm.user_id
        where tm.project_id = pr.id
          and coalesce(p.data ->> 'deactivated', '') <> 'true'
          and p.email like '%@onediversified.com'
          and coalesce(tm.data ->> 'role', '') <> 'viewer'
      ), '[]'::jsonb),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id,
          'number', 'T-' || lpad(coalesce(i.data ->> 'seq', '0'), 4, '0'),
          'title', coalesce(i.data ->> 'title', ''),
          'description', coalesce(i.data ->> 'description', ''),
          'status', coalesce(i.data ->> 'status', ''),
          'priority', coalesce(i.data ->> 'priority', ''),
          'dueDate', i.data ->> 'dueDate',
          'closedDate', i.data ->> 'closedDate',
          'location', (select l.data ->> 'name' from public.locations l where l.id = i.data ->> 'locationId' and l.project_id = pr.id),
          'updatedAt', i.updated_at,
          -- Only the updates the team chose to share
          'updates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', c.id,
              'body', coalesce(c.data ->> 'body', ''),
              'authorName', private.person_name(c.created_by),
              'createdAt', c.created_at
            ) order by c.created_at)
            from public.issue_comments c
            where c.project_id = pr.id and c.data ->> 'issueId' = i.id and (c.data ->> 'clientVisible') = 'true'
          ), '[]'::jsonb)
        ) order by i.updated_at desc)
        from public.issues i
        where i.id in (select private.portal_issue_ids(pr.id))
      ), '[]'::jsonb),
      'messages', private.portal_thread(pr.id),
      -- Others on my side: a client sees every outside person on the project; a contractor sees
      -- only people from their own company
      'people', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', private.person_name(om.user_id),
          'company', coalesce(om.data ->> 'company', ''),
          'audience', om.audience,
          'me', om.user_id = me
        ) order by om.audience, om.data ->> 'company', private.person_name(om.user_id))
        from public.portal_members om
        join public.profiles op on op.id = om.user_id
        where om.project_id = pr.id
          and coalesce(op.data ->> 'deactivated', '') <> 'true'
          and (side = 'client' or (om.audience = 'contractor' and lower(coalesce(om.data ->> 'company', '')) = lower(my_company)))
      ), '[]'::jsonb)
    )
    from public.projects pr
    left join public.organizations o on o.id = pr.data ->> 'clientOrgId'
    where pr.id = pid
  );
end $$;
revoke all on function public.portal_project(text) from public, anon;
grant execute on function public.portal_project(text) to authenticated;

-- ---------------------------------------------------------------- send a message (both sides)
create or replace function public.portal_send_message(pid text, body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  clean text := btrim(coalesce(body, ''));
  outside boolean := private.portal_audience(pid) is not null;
  r uuid;
  link text;
begin
  if me is null or not (outside or (private.is_staff() and private.can_edit(pid))) then
    raise exception 'only the project team and invited people can write here' using errcode = '42501';
  end if;
  if length(clean) < 1 or length(clean) > 4000 then raise exception 'write a message of up to 4000 characters'; end if;
  insert into public.portal_messages (project_id, author_id, body) values (pid, me, clean);
  -- The team gets a notice for a message from outside
  if outside then
    link := '/projects/' || pid || '/client';
    for r in
      select tm.user_id from public.project_members tm
      join public.profiles p on p.id = tm.user_id
      where tm.project_id = pid and p.email like '%@onediversified.com' and coalesce(tm.data ->> 'role', '') <> 'viewer'
    loop
      perform private.add_notice('portal_message', r, me, pid, null, null,
        private.person_name(me) || ' wrote in the client portal', '', private.excerpt(clean), link);
    end loop;
  end if;
  return private.portal_thread(pid);
end $$;
revoke all on function public.portal_send_message(text, text) from public, anon;
grant execute on function public.portal_send_message(text, text) to authenticated;

-- ---------------------------------------------------------------- the staff access list
create or replace function public.portal_access(pid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_staff() and private.can_view(pid)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId', m.user_id,
      'name', private.person_name(m.user_id),
      'email', p.email,
      'company', coalesce(m.data ->> 'company', ''),
      'audience', m.audience,
      'invitedBy', private.person_name(m.created_by),
      'invitedAt', m.created_at,
      'lastEmailAt', m.data ->> 'lastEmailAt',
      'signedInAt', u.last_sign_in_at,
      'signInOff', u.banned_until is not null and u.banned_until > now()
    ) order by m.audience, private.person_name(m.user_id))
    from public.portal_members m
    join public.profiles p on p.id = m.user_id
    left join auth.users u on u.id = m.user_id
    where m.project_id = pid
  ), '[]'::jsonb);
end $$;
revoke all on function public.portal_access(text) from public, anon;
grant execute on function public.portal_access(text) to authenticated;
