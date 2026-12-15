-- Editing checklist lines (Andy, Dec 15): move lines up and down and between groups, delete any
-- line, add to the bottom of any group, assign. Changes private.checklist_guard only; who can do
-- it is unchanged (the project team and leads, private.can_edit on public.checklists).
--
--   * A line may move to another group of the same checklist, or to Other. Its group is a tracked
--     value like the result, so it counts up the line's rev and a stale copy cannot move it back.
--     Wording stays as it was.
--   * Order: the checklist keeps an orderRev. A save that changes the order counts it up. A save
--     from a browser holding an older orderRev keeps the saved order (its ticks still apply), so
--     someone ticking a stale copy never undoes someone else's reordering.
--   * Any line may be deleted (data.removedItemIds), template lines too, except a line already on
--     the punch list: close its issue instead. Deleting a line clears the sign offs.
--   * A line added on site may go in any existing group or Other.
--   * New discipline: Installer punch list (the workbook's Punchlist tab).

create or replace function private.checklist_item_values(it jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'result', it -> 'result',
    'note', coalesce(it ->> 'note', ''),
    'assignee', coalesce(it -> 'assignee', 'null'::jsonb),
    'issueId', coalesce(it -> 'issueId', 'null'::jsonb),
    'sectionId', it -> 'sectionId'
  )
$$;

create or replace function private.checklist_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  now_iso text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  items jsonb := new.data -> 'items';
  removed jsonb := new.data -> 'removedItemIds';
  out_items jsonb := '[]'::jsonb;
  old_by_id jsonb := '{}'::jsonb;
  sections jsonb := jsonb_build_object('other', 'Other');
  seen text[] := '{}';
  it jsonb;
  old_it jsonb;
  clean jsonb;
  merged jsonb;
  tid text;
  sid text;
  results_changed boolean := false;
  order_rev int := coalesce((old.data ->> 'orderRev')::int, 0);
  stale_order boolean;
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
    if (new.data ->> 'category') is null or (new.data ->> 'category') not in ('Pre-commissioning', 'Network', 'Video', 'Audio', 'Lighting', 'Control', 'Computer setup', 'Installer punch list') then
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
      'orderRev', 0,
      'createdAt', now_iso,
      'updatedAt', now_iso
    );
    return new;
  end if;

  -- ---------- UPDATE: merge task by task with what is saved
  select coalesce(jsonb_object_agg(e.value ->> 'id', e.value), '{}'::jsonb) into old_by_id
  from jsonb_array_elements(old.data -> 'items') e;
  -- The groups a line may be in: those the checklist has, and Other
  select sections || coalesce(jsonb_object_agg(e.value ->> 'sectionId', e.value ->> 'sectionTitle'), '{}'::jsonb) into sections
  from jsonb_array_elements(old.data -> 'items') e;
  stale_order := coalesce((new.data ->> 'orderRev')::numeric, 0) < order_rev;

  for it in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(it) is distinct from 'object' then raise exception 'A checklist task must be an object'; end if;
    tid := it ->> 'id';
    if tid is null then raise exception 'Checklist task id is missing'; end if;
    if tid = any(seen) then raise exception 'Checklist task % is listed twice', tid; end if;
    seen := seen || tid;
    old_it := old_by_id -> tid;
    sid := it ->> 'sectionId';

    if old_it is null then
      -- A task added on site, in any group the checklist has
      clean := private.checklist_clean_item(it);
      if not coalesce((clean ->> 'custom')::boolean, false) then raise exception 'Only tasks added on site can be added to a checklist'; end if;
      if not sections ? sid then raise exception 'That group is not on this checklist'; end if;
      clean := clean || jsonb_build_object('sectionTitle', sections -> sid);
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
      if not sections ? sid then raise exception 'That group is not on this checklist'; end if;
      merged := old_it || jsonb_build_object('result', clean -> 'result', 'note', clean -> 'note', 'assignee', clean -> 'assignee',
        'sectionId', sid, 'sectionTitle', sections -> sid);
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

  -- Saved tasks the browser did not send stay, unless it deleted them on purpose. A task on the
  -- punch list is never deleted.
  for old_it in select value from jsonb_array_elements(old.data -> 'items') loop
    tid := old_it ->> 'id';
    if tid = any(seen) then continue; end if;
    if removed ? tid and jsonb_typeof(old_it -> 'issueId') is distinct from 'string' then
      -- The signatures covered that task, so they no longer match the list
      results_changed := true;
      continue;
    end if;
    out_items := out_items || jsonb_build_array(old_it);
  end loop;
  if jsonb_array_length(out_items) > 400 then raise exception 'A checklist can have at most 400 tasks'; end if;

  -- ---------- order
  if stale_order then
    -- Keep the saved order; tasks it does not have (new ones) follow at the end
    select coalesce(jsonb_agg(o.value order by coalesce(p.pos, 1000000 + o.ord)), '[]'::jsonb) into out_items
    from jsonb_array_elements(out_items) with ordinality o(value, ord)
    left join (select e.value ->> 'id' as id, e.ord as pos from jsonb_array_elements(old.data -> 'items') with ordinality e(value, ord)) p
      on p.id = o.value ->> 'id';
  elsif (select coalesce(jsonb_agg(e.value ->> 'id'), '[]'::jsonb) from jsonb_array_elements(out_items) e)
        is distinct from (select coalesce(jsonb_agg(e.value ->> 'id'), '[]'::jsonb) from jsonb_array_elements(old.data -> 'items') e) then
    order_rev := order_rev + 1;
  end if;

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
  new.data := old.data || jsonb_build_object('items', out_items, 'signoffs', signoffs, 'removedItemIds', '[]'::jsonb,
    'orderRev', order_rev, 'updatedAt', now_iso);
  return new;
end $$;

revoke all on function private.checklist_item_values(jsonb) from public, anon;
grant execute on function private.checklist_item_values(jsonb) to authenticated;
revoke all on function private.checklist_guard() from public, anon, authenticated;
