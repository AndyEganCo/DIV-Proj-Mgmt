-- Editing checklist lines (checklist_line_editing migration): move between groups, reorder,
-- delete any line not on the punch list, add to any group, Installer punch list discipline.
-- Runs after checklists_rls_test.sql and reuses its people and projects.
\set ON_ERROR_STOP on

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  execute 'set role authenticated';
end $$;
create or replace function pg_temp.expect_fail(stmt text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    return;
  end;
  raise exception 'SHOULD HAVE FAILED: %', label;
end $$;
create or replace function pg_temp.expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAILED: %', label; end if;
end $$;
create or replace function pg_temp.task(cid text, tid text) returns jsonb language sql as $$
  select e.value from public.checklists c, jsonb_array_elements(c.data -> 'items') e where c.id = cid and e.value ->> 'id' = tid
$$;
create or replace function pg_temp.ids(cid text) returns text language sql as $$
  select string_agg(e.value ->> 'id', ',' order by e.ord) from public.checklists c, jsonb_array_elements(c.data -> 'items') with ordinality e(value, ord) where c.id = cid
$$;
-- The checklist's items with one line changed
create or replace function pg_temp.with_task(cid text, tid text, patch jsonb) returns jsonb language sql as $$
  select jsonb_agg(case when e.value ->> 'id' = tid then e.value || patch else e.value end order by e.ord)
  from public.checklists c, jsonb_array_elements(c.data -> 'items') with ordinality e(value, ord) where c.id = cid
$$;

-- The lead (on the team of p-cl) starts an Installer punch list
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
insert into public.checklists (id, project_id, data) values ('cl-e1', 'p-cl', '{
  "templateId":"tpl-punch","name":"Installer punch list","category":"Installer punch list","items":[
    {"id":"a1","sectionId":"ra","sectionTitle":"Racks and cable","text":"Rack screws"},
    {"id":"a2","sectionId":"ra","sectionTitle":"Racks and cable","text":"Cables dressed"},
    {"id":"b1","sectionId":"dv","sectionTitle":"Devices and rooms","text":"Devices mounted"},
    {"id":"b2","sectionId":"dv","sectionTitle":"Devices and rooms","text":"Plates labeled"}
  ]}');
select pg_temp.expect((select data ->> 'category' from public.checklists where id = 'cl-e1') = 'Installer punch list', 'the Installer punch list discipline');
select pg_temp.expect((select (data ->> 'orderRev')::int from public.checklists where id = 'cl-e1') = 0, 'a new checklist starts at order 0');

-- Move b1 into Racks and cable, before a2
update public.checklists set data = jsonb_set(data, '{items}', (select jsonb_build_array(
  data -> 'items' -> 0, (data -> 'items' -> 2) || '{"sectionId":"ra","sectionTitle":"Made up title"}', data -> 'items' -> 1, data -> 'items' -> 3))) where id = 'cl-e1';
select pg_temp.expect(pg_temp.ids('cl-e1') = 'a1,b1,a2,b2', 'a line moves up');
select pg_temp.expect(pg_temp.task('cl-e1', 'b1') ->> 'sectionId' = 'ra', 'a line moves to another group');
select pg_temp.expect(pg_temp.task('cl-e1', 'b1') ->> 'sectionTitle' = 'Racks and cable', 'the group title comes from the checklist');
select pg_temp.expect(pg_temp.task('cl-e1', 'b1') ->> 'text' = 'Devices mounted', 'its wording stays');
select pg_temp.expect((select (data ->> 'orderRev')::int from public.checklists where id = 'cl-e1') = 1, 'a new order counts up');
select pg_temp.expect_fail($$update public.checklists set data = jsonb_set(data, '{items}', pg_temp.with_task('cl-e1', 'b2', '{"sectionId":"made-up"}')) where id = 'cl-e1'$$, 'moving a line to a group the checklist does not have');
-- To Other
update public.checklists set data = jsonb_set(data, '{items}', pg_temp.with_task('cl-e1', 'b2', '{"sectionId":"other"}')) where id = 'cl-e1';
select pg_temp.expect(pg_temp.task('cl-e1', 'b2') ->> 'sectionTitle' = 'Other', 'a line moves to Other');
reset role;

-- The DE ticks a2 from a copy holding the old order: the tick saves, the order stays
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a2');
update public.checklists set data = data || jsonb_build_object('orderRev', 0, 'items', (select jsonb_build_array(
  pg_temp.task('cl-e1', 'a1'), pg_temp.task('cl-e1', 'a2') || '{"result":"pass"}', pg_temp.task('cl-e1', 'b1'), pg_temp.task('cl-e1', 'b2')))) where id = 'cl-e1';
select pg_temp.expect(pg_temp.task('cl-e1', 'a2') ->> 'result' = 'pass', 'a tick from a stale order saves');
select pg_temp.expect(pg_temp.ids('cl-e1') = 'a1,b1,a2,b2', 'a stale order does not undo a reorder');
-- A stale copy of b1 (rev 0) cannot move it back
update public.checklists set data = jsonb_set(data, '{items}', pg_temp.with_task('cl-e1', 'b1', '{"sectionId":"dv","rev":0}')) where id = 'cl-e1';
select pg_temp.expect(pg_temp.task('cl-e1', 'b1') ->> 'sectionId' = 'ra', 'a stale copy does not move a line back');

-- Adding to a group, and only to one the checklist has
update public.checklists set data = jsonb_set(data, '{items}', (data -> 'items') || '[{"id":"n1","sectionId":"ra","sectionTitle":"x","text":"Fan tray reseated","custom":true}]') where id = 'cl-e1';
select pg_temp.expect(pg_temp.task('cl-e1', 'n1') ->> 'sectionTitle' = 'Racks and cable', 'a line added to the bottom of a group');
select pg_temp.expect_fail($$update public.checklists set data = jsonb_set(data, '{items}', (data -> 'items') || '[{"id":"n2","sectionId":"zz","sectionTitle":"x","text":"Elsewhere","custom":true}]') where id = 'cl-e1'$$, 'adding to a group the checklist does not have');

-- Deleting: template lines too, never a line on the punch list
update public.checklists set data = jsonb_set(data, '{items}', (select jsonb_agg(e.value) from jsonb_array_elements(data -> 'items') e where e.value ->> 'id' <> 'a1')) || '{"removedItemIds":["a1"]}' where id = 'cl-e1';
select pg_temp.expect(pg_temp.task('cl-e1', 'a1') is null, 'a template line is deleted');
-- Deleting a line clears the sign offs: set one by hand as the owner would see it, then delete
reset role;
set session_replication_role = replica;
update public.checklists set data = jsonb_set(data, '{signoffs}', '[{"role":"lead","userId":"x","at":"2026-12-15T00:00:00.000Z"}]') where id = 'cl-e1';
set session_replication_role = origin;
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a2');
update public.checklists set data = jsonb_set(data, '{items}', (select jsonb_agg(e.value) from jsonb_array_elements(data -> 'items') e where e.value ->> 'id' <> 'n1')) || '{"removedItemIds":["n1"]}' where id = 'cl-e1';
select pg_temp.expect(jsonb_array_length((select data -> 'signoffs' from public.checklists where id = 'cl-e1')) = 0, 'deleting a line clears the sign offs');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
insert into public.issues (id, project_id, data) values ('i-ce1', 'p-cl', '{"seq":2,"title":"Plate missing"}');
update public.checklists set data = jsonb_set(data, '{items}', pg_temp.with_task('cl-e1', 'b2', '{"result":"fail"}')) where id = 'cl-e1';
update public.checklists set data = jsonb_set(data, '{items}', pg_temp.with_task('cl-e1', 'b2', '{"issueId":"i-ce1"}')) where id = 'cl-e1';
update public.checklists set data = jsonb_set(data, '{items}', (select jsonb_agg(e.value) from jsonb_array_elements(data -> 'items') e where e.value ->> 'id' <> 'b2')) || '{"removedItemIds":["b2"]}' where id = 'cl-e1';
select pg_temp.expect(pg_temp.task('cl-e1', 'b2') ->> 'issueId' = 'i-ce1', 'a line on the punch list is not deleted');
reset role;

-- Staff off the team still change nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a4');
update public.checklists set data = jsonb_set(data, '{items}', (select jsonb_agg(e.value) from jsonb_array_elements(data -> 'items') e where e.value ->> 'id' <> 'a2')) || '{"removedItemIds":["a2"]}' where id = 'cl-e1';
reset role;
select pg_temp.expect(pg_temp.task('cl-e1', 'a2') is not null, 'staff off the team cannot delete a line');

\echo 'checklist editing tests passed'
