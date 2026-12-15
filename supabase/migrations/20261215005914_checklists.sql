-- Install and commissioning checklists on real data (Phase 2 of the plan).
--
-- One row per checklist: a DPC template applied to a project (whole site or one room), with its
-- tasks copied into data.items and the sign offs in data.signoffs. The templates themselves ship
-- with the app (Div's commissioning workbook), so only checklists are stored.
--
-- Who:
--   * reading: anyone who can see the project (private.can_view: the team, admins, Div staff)
--   * starting and working a checklist: the project team and leads (private.can_edit)
--   * deleting: an admin, or whoever started it while no task has a result yet
--   * deactivated people get nothing (restrictive active_only, as on every table)
--
-- The server owns the rules that matter, so a browser cannot get around them:
--   * Several people work one checklist at once. Each task carries a revision number (rev). A
--     task the browser sends with an older rev than the saved one is a stale copy and is ignored,
--     so one person's save never wipes another person's tick. Tasks the browser did not send are
--     kept, unless it removed a task added on site (data.removedItemIds).
--   * Template tasks keep their wording; only result, note, assignee and the punch list link
--     change. A task's who and when are stamped here, not taken from the browser.
--   * A punch list link must point at an issue on the same project, and never changes once set.
--   * Sign offs: only for yourself, stamped with the server time, install lead then DE then PM,
--     only when every task has a result and every problem is on the punch list, and only by the
--     person holding that role on the project team (or an admin). Changing a result or adding a
--     task clears every signature. Nobody can remove a signature any other way.
--   * Task photos are not stored yet (data URLs never reach the database).
-- Notices (bell and morning digest, no instant email): a task marked Problem tells the project's
-- PM; a checklist with all three signatures tells the PM and the signers.

-- ---------------------------------------------------------------- table
create table public.checklists (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index checklists_project_idx on public.checklists (project_id);

-- ---------------------------------------------------------------- task shape
-- A task as the database keeps it: known fields only, with size limits. Photos are dropped.
create or replace function private.checklist_clean_item(it jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  a jsonb := it -> 'assignee';
  out jsonb;
begin
  if jsonb_typeof(it) is distinct from 'object' then raise exception 'A checklist task must be an object'; end if;
  if coalesce(it ->> 'id', '') !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'Checklist task id is not valid'; end if;
  if coalesce(it ->> 'sectionId', '') !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'Checklist section id is not valid'; end if;
  if length(coalesce(it ->> 'sectionTitle', '')) not between 1 and 200 then raise exception 'Checklist section title is missing or too long'; end if;
  if length(btrim(coalesce(it ->> 'text', ''))) not between 1 and 500 then raise exception 'Checklist task text is missing or too long'; end if;
  if length(coalesce(it ->> 'hint', '')) > 1000 then raise exception 'Checklist task hint is too long'; end if;
  if length(coalesce(it ->> 'note', '')) > 4000 then raise exception 'Checklist note is too long'; end if;
  if jsonb_typeof(it -> 'result') = 'string' and (it ->> 'result') not in ('pass', 'fail', 'na') then raise exception 'Checklist result is not valid'; end if;
  if (it -> 'result') is not null and jsonb_typeof(it -> 'result') not in ('string', 'null') then raise exception 'Checklist result is not valid'; end if;
  if jsonb_typeof(it -> 'issueId') = 'string' and (it ->> 'issueId') !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'Checklist issue link is not valid'; end if;
  if a is null or jsonb_typeof(a) = 'null' then
    a := 'null'::jsonb;
  else
    if jsonb_typeof(a) <> 'object' or length(btrim(coalesce(a ->> 'name', ''))) not between 1 and 200 then raise exception 'Checklist assignee is not valid'; end if;
    if jsonb_typeof(a -> 'userId') = 'string' and (a ->> 'userId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Checklist assignee is not valid';
    end if;
    a := jsonb_build_object('userId', case when jsonb_typeof(a -> 'userId') = 'string' then a -> 'userId' else 'null'::jsonb end, 'name', btrim(a ->> 'name'));
  end if;
  out := jsonb_build_object(
    'id', it ->> 'id',
    'sectionId', it ->> 'sectionId',
    'sectionTitle', it ->> 'sectionTitle',
    'text', btrim(it ->> 'text'),
    'result', case when jsonb_typeof(it -> 'result') = 'string' then it -> 'result' else 'null'::jsonb end,
    'note', coalesce(it ->> 'note', ''),
    'photo', 'null'::jsonb,
    'issueId', case when jsonb_typeof(it -> 'issueId') = 'string' then it -> 'issueId' else 'null'::jsonb end,
    'assignee', a,
    'updatedAt', 'null'::jsonb,
    'updatedById', 'null'::jsonb,
    'rev', 0
  );
  if coalesce(it ->> 'hint', '') <> '' then out := out || jsonb_build_object('hint', it ->> 'hint'); end if;
  if jsonb_typeof(it -> 'custom') = 'boolean' and (it ->> 'custom')::boolean then out := out || jsonb_build_object('custom', true); end if;
  return out;
end $$;

-- What a person changes on a task. Two tasks with the same values here are the same.
create or replace function private.checklist_item_values(it jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('result', it -> 'result', 'note', coalesce(it ->> 'note', ''), 'assignee', coalesce(it -> 'assignee', 'null'::jsonb), 'issueId', coalesce(it -> 'issueId', 'null'::jsonb))
$$;

-- May this person sign this checklist in this role? Admins sign any role; otherwise the role on
-- the project team, and for PM also the project's named PM.
create or replace function private.checklist_role_holder(pid text, role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_active() and (
    private.is_admin()
    or exists (
      select 1 from public.project_members m
      where m.project_id = pid and m.user_id = (select auth.uid()) and m.data ->> 'role' = role
    )
    or (role = 'pm' and exists (select 1 from public.projects p where p.id = pid and p.data ->> 'pmId' = (select auth.uid())::text))
  )
$$;

-- ---------------------------------------------------------------- the guard
create or replace function private.checklist_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  now_iso text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  items jsonb := new.data -> 'items';
  removed jsonb := new.data -> 'removedItemIds';
  out_items jsonb := '[]'::jsonb;
  old_by_id jsonb := '{}'::jsonb;
  seen text[] := '{}';
  it jsonb;
  old_it jsonb;
  clean jsonb;
  merged jsonb;
  tid text;
  results_changed boolean := false;
  signoffs jsonb;
  s jsonb;
  r text;
  loc text;
begin
  if jsonb_typeof(new.data) is distinct from 'object' then raise exception 'data must be an object'; end if;
  if jsonb_typeof(items) is distinct from 'array' then raise exception 'A checklist needs its tasks'; end if;
  if jsonb_array_length(items) > 400 then raise exception 'A checklist can have at most 400 tasks'; end if;
  if jsonb_typeof(removed) is distinct from 'array' then removed := '[]'::jsonb; end if;

  if tg_op = 'INSERT' then
    if jsonb_array_length(items) = 0 then raise exception 'A checklist needs at least one task'; end if;
    for it in select value from jsonb_array_elements(items) loop
      clean := private.checklist_clean_item(it);
      tid := clean ->> 'id';
      if tid = any(seen) then raise exception 'Checklist task % is listed twice', tid; end if;
      seen := seen || tid;
      if jsonb_typeof(clean -> 'result') <> 'null' or jsonb_typeof(clean -> 'issueId') <> 'null' then
        raise exception 'A new checklist starts with every task open';
      end if;
      out_items := out_items || jsonb_build_array(clean);
    end loop;
    if (new.data ->> 'category') is null or (new.data ->> 'category') not in ('Pre-commissioning', 'Network', 'Video', 'Audio', 'Lighting', 'Control', 'Computer setup') then
      raise exception 'Checklist discipline is not valid';
    end if;
    if length(btrim(coalesce(new.data ->> 'name', ''))) not between 1 and 200 then raise exception 'Checklist name is missing or too long'; end if;
    if length(coalesce(new.data ->> 'scope', '')) > 200 then raise exception 'Checklist scope is too long'; end if;
    if coalesce(new.data ->> 'templateId', '') !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'Checklist template is not valid'; end if;
    loc := case when jsonb_typeof(new.data -> 'locationId') = 'string' then new.data ->> 'locationId' end;
    if loc is not null and not exists (select 1 from public.locations l where l.id = loc and l.project_id = new.project_id) then
      raise exception 'That room is not on this project';
    end if;
    new.data := jsonb_build_object(
      'templateId', new.data ->> 'templateId',
      'name', btrim(new.data ->> 'name'),
      'category', new.data ->> 'category',
      'locationId', case when loc is null then 'null'::jsonb else to_jsonb(loc) end,
      'scope', btrim(coalesce(new.data ->> 'scope', '')),
      'items', out_items,
      'signoffs', '[]'::jsonb,
      'removedItemIds', '[]'::jsonb,
      'createdAt', now_iso,
      'updatedAt', now_iso
    );
    return new;
  end if;

  -- ---------- UPDATE: merge task by task with what is saved
  select coalesce(jsonb_object_agg(e.value ->> 'id', e.value), '{}'::jsonb) into old_by_id
  from jsonb_array_elements(old.data -> 'items') e;

  for it in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(it) is distinct from 'object' then raise exception 'A checklist task must be an object'; end if;
    tid := it ->> 'id';
    if tid is null then raise exception 'Checklist task id is missing'; end if;
    if tid = any(seen) then raise exception 'Checklist task % is listed twice', tid; end if;
    seen := seen || tid;
    old_it := old_by_id -> tid;

    if old_it is null then
      -- A task added on site
      clean := private.checklist_clean_item(it);
      if not coalesce((clean ->> 'custom')::boolean, false) then raise exception 'Only tasks added on site can be added to a checklist'; end if;
      if jsonb_typeof(clean -> 'issueId') <> 'null' then raise exception 'A new task cannot be on the punch list yet'; end if;
      if jsonb_typeof(clean -> 'result') <> 'null' or clean ->> 'note' <> '' or jsonb_typeof(clean -> 'assignee') <> 'null' then
        clean := clean || jsonb_build_object('updatedAt', now_iso, 'updatedById', me::text);
      end if;
      results_changed := true;
      out_items := out_items || jsonb_build_array(clean);
    elsif jsonb_typeof(it -> 'rev') = 'number' and (it ->> 'rev')::numeric < coalesce((old_it ->> 'rev')::numeric, 0) then
      -- A stale copy from before someone else's change: keep what is saved
      out_items := out_items || jsonb_build_array(old_it);
    else
      clean := private.checklist_clean_item(it);
      merged := old_it || jsonb_build_object('result', clean -> 'result', 'note', clean -> 'note', 'assignee', clean -> 'assignee');
      if jsonb_typeof(old_it -> 'issueId') = 'string' then
        merged := merged || jsonb_build_object('issueId', old_it -> 'issueId');
      elsif jsonb_typeof(clean -> 'issueId') = 'string' then
        if clean ->> 'result' is distinct from 'fail' then raise exception 'Only a task marked Problem goes on the punch list'; end if;
        if not exists (select 1 from public.issues i where i.id = clean ->> 'issueId' and i.project_id = new.project_id) then
          raise exception 'That issue is not on this project';
        end if;
        merged := merged || jsonb_build_object('issueId', clean -> 'issueId');
      else
        merged := merged || jsonb_build_object('issueId', 'null'::jsonb);
      end if;
      if private.checklist_item_values(merged) is distinct from private.checklist_item_values(old_it) then
        if (merged -> 'result') is distinct from (old_it -> 'result') then results_changed := true; end if;
        merged := merged || jsonb_build_object('rev', coalesce((old_it ->> 'rev')::int, 0) + 1, 'updatedAt', now_iso, 'updatedById', me::text);
        out_items := out_items || jsonb_build_array(merged);
      else
        out_items := out_items || jsonb_build_array(old_it);
      end if;
    end if;
  end loop;

  -- Saved tasks the browser did not send stay, unless it removed a task added on site
  for old_it in select value from jsonb_array_elements(old.data -> 'items') loop
    tid := old_it ->> 'id';
    if tid = any(seen) then continue; end if;
    if removed ? tid and coalesce((old_it ->> 'custom')::boolean, false) and jsonb_typeof(old_it -> 'issueId') is distinct from 'string' then
      continue;
    end if;
    out_items := out_items || jsonb_build_array(old_it);
  end loop;
  if jsonb_array_length(out_items) > 400 then raise exception 'A checklist can have at most 400 tasks'; end if;

  -- ---------- sign offs
  if results_changed then
    signoffs := '[]'::jsonb;
  else
    signoffs := coalesce(old.data -> 'signoffs', '[]'::jsonb);
    if jsonb_typeof(new.data -> 'signoffs') = 'array' then
      for s in select value from jsonb_array_elements(new.data -> 'signoffs') loop
        r := s ->> 'role';
        if exists (select 1 from jsonb_array_elements(signoffs) e where e.value ->> 'role' = r) then continue; end if;
        if r is null or r not in ('lead', 'de', 'pm') then raise exception 'Sign off role is not valid'; end if;
        if (s ->> 'userId') is distinct from me::text then raise exception 'You can only sign for yourself'; end if;
        if exists (select 1 from jsonb_array_elements(out_items) e where jsonb_typeof(e.value -> 'result') = 'null'
                    or (e.value ->> 'result' = 'fail' and jsonb_typeof(e.value -> 'issueId') <> 'string')) then
          raise exception 'Every task needs a result and every problem must be on the punch list before sign off';
        end if;
        if r in ('de', 'pm') and not exists (select 1 from jsonb_array_elements(signoffs) e where e.value ->> 'role' = 'lead') then
          raise exception 'Waiting on the install lead';
        end if;
        if r = 'pm' and not exists (select 1 from jsonb_array_elements(signoffs) e where e.value ->> 'role' = 'de') then
          raise exception 'Waiting on the design engineer';
        end if;
        if not private.checklist_role_holder(new.project_id, r) then raise exception 'Only that role on the project team can sign'; end if;
        signoffs := signoffs || jsonb_build_array(jsonb_build_object('role', r, 'userId', me::text, 'at', now_iso));
      end loop;
    end if;
  end if;

  -- Name, discipline, room, template and creation stay as they were
  new.data := old.data || jsonb_build_object('items', out_items, 'signoffs', signoffs, 'removedItemIds', '[]'::jsonb, 'updatedAt', now_iso);
  return new;
end $$;

-- ---------------------------------------------------------------- triggers
create trigger a_checklist_guard before insert or update on public.checklists for each row execute function private.checklist_guard();
create trigger a_project_fixed before update on public.checklists for each row execute function private.project_fixed();
create trigger b_stamp_data before insert or update on public.checklists for each row execute function private.stamp_data('createdById', '');
create trigger stamp before insert or update on public.checklists for each row execute function private.stamp();

-- History rows about a checklist take its project, never the browser's. Runs as the caller: a
-- checklist they cannot see leaves project_id empty and the insert is refused.
create or replace function private.project_from_checklist() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.data ->> 'entity' = 'checklist' then
    new.project_id := (select c.project_id from public.checklists c where c.id = new.data ->> 'entityId');
  end if;
  return new;
end $$;
create trigger a_project_from_checklist before insert on public.activity for each row execute function private.project_from_checklist();

-- ---------------------------------------------------------------- row level security
alter table public.checklists enable row level security;
revoke all on public.checklists from anon;

create policy checklists_read on public.checklists for select to authenticated using (private.can_view(project_id));
create policy checklists_insert on public.checklists for insert to authenticated with check (private.can_edit(project_id));
create policy checklists_update on public.checklists for update to authenticated
  using (private.can_edit(project_id)) with check (private.can_edit(project_id));
create policy checklists_delete on public.checklists for delete to authenticated using (
  private.can_edit(project_id) and (
    private.is_admin()
    or (created_by = (select auth.uid()) and not exists (
      select 1 from jsonb_array_elements(data -> 'items') e where jsonb_typeof(e.value -> 'result') = 'string'
    ))
  )
);
create policy active_only on public.checklists as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

-- ---------------------------------------------------------------- notices
-- Other features add notice kinds too: keep every kind already allowed and add these two
do $$
declare
  kinds text[];
begin
  select array_agg(distinct m[1]) into kinds
  from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
  where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check';
  kinds := array(select distinct k from unnest(coalesce(kinds, '{}') || array['checklist_problem', 'checklist_signed']) k order by k);
  alter table public.notifications drop constraint notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

-- The project's PMs: the named PM and anyone with the PM role on the team
create or replace function private.project_pms(pid text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.project_members m where m.project_id = pid and m.data ->> 'role' = 'pm'
  union
  select pr.id from public.projects p join public.profiles pr on pr.id::text = p.data ->> 'pmId' where p.id = pid
$$;

create or replace function private.checklist_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  it jsonb;
  was text;
  who text;
  name text := left(coalesce(new.data ->> 'name', 'Checklist'), 120);
  link text := '/projects/' || new.project_id || '/checklists/' || new.id;
  pm uuid;
  signer uuid;
  sent uuid[] := '{}';
begin
  if me is null then return null; end if;
  who := private.person_name(me);
  -- A task newly marked Problem tells the PM
  for it in select value from jsonb_array_elements(new.data -> 'items') loop
    if it ->> 'result' = 'fail' then
      select e.value ->> 'result' into was from jsonb_array_elements(old.data -> 'items') e where e.value ->> 'id' = it ->> 'id';
      if was is distinct from 'fail' then
        for pm in select private.project_pms(new.project_id) loop
          perform private.add_notice('checklist_problem', pm, me, new.project_id, null, new.id,
            who || ' found a problem on ' || name,
            left(it ->> 'text', 400),
            nullif(left(coalesce(it ->> 'note', ''), 400), ''),
            link || '#line-' || (it ->> 'id'));
        end loop;
      end if;
    end if;
  end loop;
  -- All three signatures: tell the PM and the people who signed
  if jsonb_array_length(coalesce(new.data -> 'signoffs', '[]'::jsonb)) = 3 and jsonb_array_length(coalesce(old.data -> 'signoffs', '[]'::jsonb)) < 3 then
    for pm in select private.project_pms(new.project_id)
              union select (e.value ->> 'userId')::uuid from jsonb_array_elements(new.data -> 'signoffs') e loop
      if pm = any(sent) then continue; end if;
      sent := sent || pm;
      perform private.add_notice('checklist_signed', pm, me, new.project_id, null, new.id,
        name || ' is signed off', 'Install lead, DE and PM have signed. ' || who || ' signed last.', null, link);
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'could not add checklist notices: %', sqlerrm;
  return null;
end $$;
create trigger checklist_notices after update on public.checklists for each row execute function private.checklist_notices();

revoke all on function private.checklist_clean_item(jsonb) from public, anon;
grant execute on function private.checklist_clean_item(jsonb) to authenticated;
revoke all on function private.checklist_item_values(jsonb) from public, anon;
grant execute on function private.checklist_item_values(jsonb) to authenticated;
revoke all on function private.checklist_role_holder(text, text) from public, anon;
grant execute on function private.checklist_role_holder(text, text) to authenticated;
revoke all on function private.checklist_guard() from public, anon, authenticated;
revoke all on function private.project_from_checklist() from public, anon, authenticated;
revoke all on function private.project_pms(text) from public, anon, authenticated;
revoke all on function private.checklist_notices() from public, anon, authenticated;
