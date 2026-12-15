-- Install and commissioning checklists (checklists migration). Runs after the other tests:
-- a is an admin. Lead l, DE d and PM p are on the project team; s is staff on no team; x an
-- outsider; g a deactivated team member.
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
-- One task of a checklist, as saved
create or replace function pg_temp.task(cid text, tid text) returns jsonb language sql as $$
  select e.value from public.checklists c, jsonb_array_elements(c.data -> 'items') e where c.id = cid and e.value ->> 'id' = tid
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000006a1', 'cl.lead@onediversified.com'),
  ('00000000-0000-0000-0000-0000000006a2', 'cl.de@onediversified.com'),
  ('00000000-0000-0000-0000-0000000006a3', 'cl.pm@onediversified.com'),
  ('00000000-0000-0000-0000-0000000006a4', 'cl.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000006a5', 'cl.gone@onediversified.com'),
  ('00000000-0000-0000-0000-0000000006b1', 'cl.outsider@example.com');
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000006a5';

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values
  ('p-cl', '{"number":"HOWATLAN-0099730","name":"Checklist project"}'),
  ('p-cl2', '{"number":"HOWATLAN-0099731","name":"Other project"}');
insert into public.project_members (id, data) values
  ('p-cl:l', '{"projectId":"p-cl","userId":"00000000-0000-0000-0000-0000000006a1","role":"lead"}'),
  ('p-cl:d', '{"projectId":"p-cl","userId":"00000000-0000-0000-0000-0000000006a2","role":"de"}'),
  ('p-cl:p', '{"projectId":"p-cl","userId":"00000000-0000-0000-0000-0000000006a3","role":"pm"}'),
  ('p-cl:g', '{"projectId":"p-cl","userId":"00000000-0000-0000-0000-0000000006a5","role":"installer"}');
insert into public.locations (id, project_id, data) values ('loc-cl2', 'p-cl2', '{"room":"Elsewhere"}');
insert into public.issues (id, project_id, data) values ('i-cl2', 'p-cl2', '{"seq":1,"title":"Other project issue"}');
reset role;

-- ---------- starting a checklist
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
insert into public.checklists (id, project_id, data) values ('cl-1', 'p-cl', '{
  "templateId":"tpl-video","name":"Video","category":"Video","locationId":null,"scope":"",
  "createdById":"00000000-0000-0000-0000-0000000006a3",
  "items":[
    {"id":"t1","sectionId":"s1","sectionTitle":"Displays","text":"Power on every display","result":null,"note":"","photo":null,"issueId":null,"assignee":null},
    {"id":"t2","sectionId":"s1","sectionTitle":"Displays","text":"Check EDID","result":null,"note":"","photo":{"name":"x.jpg","url":"data:image/jpeg;base64,AAAA"},"issueId":null,"assignee":null}
  ],
  "signoffs":[{"role":"pm","userId":"00000000-0000-0000-0000-0000000006a3","at":"2020-01-01T00:00:00Z"}]
}');
select pg_temp.expect((select data ->> 'createdById' from public.checklists where id = 'cl-1') = '00000000-0000-0000-0000-0000000006a1', 'the server stamps who started it');
select pg_temp.expect((select jsonb_array_length(data -> 'signoffs') from public.checklists where id = 'cl-1') = 0, 'a new checklist has no signatures');
select pg_temp.expect(jsonb_typeof(pg_temp.task('cl-1', 't2') -> 'photo') = 'null', 'photos are never stored');
select pg_temp.expect((select data ->> 'projectId' from public.checklists where id = 'cl-1') = 'p-cl', 'the record follows the project column');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x1', 'p-cl', '{"templateId":"t","name":"V","category":"Video","items":[{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"x","result":"pass"}]}')$$, 'a new checklist with results');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x2', 'p-cl', '{"templateId":"t","name":"V","category":"Hacking","items":[{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"x"}]}')$$, 'a made up discipline');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x3', 'p-cl', '{"templateId":"t","name":"V","category":"Video","items":[]}')$$, 'a checklist with no tasks');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x4', 'p-cl', '{"templateId":"t","name":"V","category":"Video","locationId":"loc-cl2","items":[{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"x"}]}')$$, 'a room from another project');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x5', 'p-cl', '{"templateId":"t","name":"V","category":"Video","items":[{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"x"},{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"y"}]}')$$, 'the same task twice');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x6', 'p-cl', jsonb_build_object('templateId','t','name','V','category','Video','items',jsonb_build_array(jsonb_build_object('id','t1','sectionId','s1','sectionTitle','S','text',repeat('x',600)))))$$, 'a task that is too long');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x7', 'p-cl2', '{"templateId":"t","name":"V","category":"Video","items":[{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"x"}]}')$$, 'a project the lead is not on');
reset role;

-- ---------- who sees and who changes
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a4');
select pg_temp.expect((select count(*) from public.checklists where id = 'cl-1') = 1, 'staff off the team sees the checklist');
select pg_temp.expect_fail($$insert into public.checklists (id, project_id, data) values ('cl-x8', 'p-cl', '{"templateId":"t","name":"V","category":"Video","items":[{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"x"}]}')$$, 'staff off the team starts a checklist');
update public.checklists set data = jsonb_set(data, '{items,0,result}', '"pass"') where id = 'cl-1';
delete from public.checklists where id = 'cl-1';
reset role;
select pg_temp.expect(jsonb_typeof(pg_temp.task('cl-1', 't1') -> 'result') = 'null', 'staff off the team cannot tick a task');
select pg_temp.expect((select count(*) from public.checklists where id = 'cl-1') = 1, 'staff off the team cannot delete it');

select pg_temp.as_user('00000000-0000-0000-0000-0000000006b1');
select pg_temp.expect((select count(*) from public.checklists) = 0, 'an outsider sees no checklists');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a5');
select pg_temp.expect((select count(*) from public.checklists) = 0, 'a deactivated team member sees nothing');
update public.checklists set data = jsonb_set(data, '{items,0,result}', '"pass"') where id = 'cl-1';
reset role;
select pg_temp.expect(jsonb_typeof(pg_temp.task('cl-1', 't1') -> 'result') = 'null', 'a deactivated team member changes nothing');
set role anon;
select pg_temp.expect_fail('select * from public.checklists', 'anon reads checklists');
reset role;

-- ---------- working the list
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
update public.checklists set data = jsonb_set(jsonb_set(data, '{items,0,result}', '"pass"'), '{items,0,updatedById}', '"00000000-0000-0000-0000-0000000006a3"') where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 't1') ->> 'result' = 'pass', 'a team member ticks a task');
select pg_temp.expect(pg_temp.task('cl-1', 't1') ->> 'updatedById' = '00000000-0000-0000-0000-0000000006a1', 'the server stamps who ticked it');
select pg_temp.expect((pg_temp.task('cl-1', 't1') ->> 'rev')::int = 1, 'the task revision goes up');
-- Template wording cannot change
update public.checklists set data = jsonb_set(data, '{items,1,text}', '"Skip EDID"') where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 't2') ->> 'text' = 'Check EDID', 'template wording stays');
-- Name and discipline cannot change
update public.checklists set data = data || '{"name":"Renamed","category":"Audio"}' where id = 'cl-1';
select pg_temp.expect((select data ->> 'name' from public.checklists where id = 'cl-1') = 'Video', 'name stays');
select pg_temp.expect_fail($$update public.checklists set project_id = 'p-cl2' where id = 'cl-1'$$, 'moving it to another project');
reset role;

-- Two people at once: the DE saves a stale copy of t1 (rev 0) with their own change to t2
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a2');
update public.checklists set data = jsonb_set(jsonb_set(data, '{items,0}', (data -> 'items' -> 0) || '{"result":null,"rev":0}'), '{items,1,note}', '"EDID set to 4K"') where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 't1') ->> 'result' = 'pass', 'a stale copy does not undo a tick');
select pg_temp.expect(pg_temp.task('cl-1', 't2') ->> 'note' = 'EDID set to 4K', 'the other change still saves');
-- A browser that never saw a task still keeps it
update public.checklists set data = jsonb_set(data, '{items}', jsonb_build_array(data -> 'items' -> 0)) where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 't2') is not null, 'tasks the browser did not send are kept');
-- Template tasks cannot be removed; tasks added on site can
update public.checklists set data = jsonb_set(data, '{items}', jsonb_build_array(data -> 'items' -> 0)) || '{"removedItemIds":["t2"]}' where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 't2') is not null, 'template tasks cannot be removed');
update public.checklists set data = jsonb_set(data, '{items}', (data -> 'items') || '[{"id":"c1","sectionId":"other","sectionTitle":"Other","text":"Label the rack","custom":true}]') where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 'c1') ->> 'text' = 'Label the rack', 'a task added on site');
select pg_temp.expect_fail($$update public.checklists set data = jsonb_set(data, '{items}', (data -> 'items') || '[{"id":"c2","sectionId":"s1","sectionTitle":"S","text":"Sneaky"}]') where id = 'cl-1'$$, 'adding a task that is not marked as added on site');
update public.checklists set data = data || '{"removedItemIds":["c1"]}' where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 'c1') is not null, 'a task still sent is not removed');
update public.checklists set data = jsonb_set(data, '{items}', (select jsonb_agg(e.value) from jsonb_array_elements(data -> 'items') e where e.value ->> 'id' <> 'c1')) || '{"removedItemIds":["c1"]}' where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 'c1') is null, 'a task added on site is removed');

-- Punch list links stay on the project
update public.checklists set data = jsonb_set(data, '{items,1}', (data -> 'items' -> 1) || '{"result":"fail"}') where id = 'cl-1';
select pg_temp.expect_fail($$update public.checklists set data = jsonb_set(data, '{items,1,issueId}', '"i-cl2"') where id = 'cl-1'$$, 'linking an issue from another project');
reset role;

-- The PM heard about the problem
select pg_temp.expect((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000006a3' and kind = 'checklist_problem') = 1, 'the PM is told about a problem');
select pg_temp.expect((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000006a2' and kind = 'checklist_problem') = 0, 'nobody else is');

select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
insert into public.issues (id, project_id, data) values ('i-cl1', 'p-cl', '{"seq":1,"title":"EDID wrong on display 2"}');
update public.checklists set data = jsonb_set(data, '{items,1,issueId}', '"i-cl1"') where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 't2') ->> 'issueId' = 'i-cl1', 'a problem goes on the punch list');
update public.checklists set data = jsonb_set(data, '{items,1,issueId}', 'null') where id = 'cl-1';
select pg_temp.expect(pg_temp.task('cl-1', 't2') ->> 'issueId' = 'i-cl1', 'the punch list link never changes once set');

-- ---------- sign off
select pg_temp.expect_fail($$update public.checklists set data = data || '{"signoffs":[{"role":"lead","userId":"00000000-0000-0000-0000-0000000006a2"}]}' where id = 'cl-1'$$, 'signing for someone else');
select pg_temp.expect_fail($$update public.checklists set data = data || '{"signoffs":[{"role":"de","userId":"00000000-0000-0000-0000-0000000006a1"}]}' where id = 'cl-1'$$, 'signing a role you do not hold');
update public.checklists set data = data || '{"signoffs":[{"role":"lead","userId":"00000000-0000-0000-0000-0000000006a1","at":"1999-01-01T00:00:00Z"}]}' where id = 'cl-1';
select pg_temp.expect((select data -> 'signoffs' -> 0 ->> 'role' from public.checklists where id = 'cl-1') = 'lead', 'the lead signs');
select pg_temp.expect((select data -> 'signoffs' -> 0 ->> 'at' from public.checklists where id = 'cl-1') > '2020', 'the server stamps when');
-- Removing a signature without changing a result does nothing
update public.checklists set data = data || '{"signoffs":[]}' where id = 'cl-1';
select pg_temp.expect((select jsonb_array_length(data -> 'signoffs') from public.checklists where id = 'cl-1') = 1, 'signatures cannot be wiped');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000006a3');
select pg_temp.expect_fail($$update public.checklists set data = data || jsonb_build_object('signoffs', (data -> 'signoffs') || '[{"role":"pm","userId":"00000000-0000-0000-0000-0000000006a3"}]') where id = 'cl-1'$$, 'the PM signs before the DE');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a2');
update public.checklists set data = data || jsonb_build_object('signoffs', (data -> 'signoffs') || '[{"role":"de","userId":"00000000-0000-0000-0000-0000000006a2"}]') where id = 'cl-1';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a3');
update public.checklists set data = data || jsonb_build_object('signoffs', (data -> 'signoffs') || '[{"role":"pm","userId":"00000000-0000-0000-0000-0000000006a3"}]') where id = 'cl-1';
select pg_temp.expect((select jsonb_array_length(data -> 'signoffs') from public.checklists where id = 'cl-1') = 3, 'lead, DE and PM signed');
reset role;
select pg_temp.expect((select count(*) from public.notifications where kind = 'checklist_signed' and user_id in ('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-0000000006a2')) = 2, 'the signers hear it is signed off');
select pg_temp.expect((select count(*) from public.notifications where kind = 'checklist_signed' and user_id = '00000000-0000-0000-0000-0000000006a3') = 0, 'the PM who signed last is not told about their own signature');

-- Changing a result clears every signature
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
update public.checklists set data = jsonb_set(data, '{items,0,result}', '"na"') where id = 'cl-1';
select pg_temp.expect((select jsonb_array_length(data -> 'signoffs') from public.checklists where id = 'cl-1') = 0, 'a changed result clears the signatures');

-- Sign off needs every task checked
insert into public.checklists (id, project_id, data) values ('cl-2', 'p-cl', '{"templateId":"tpl-audio","name":"Audio","category":"Audio","items":[{"id":"t1","sectionId":"s1","sectionTitle":"S","text":"Ring out the PA"}]}');
select pg_temp.expect_fail($$update public.checklists set data = data || '{"signoffs":[{"role":"lead","userId":"00000000-0000-0000-0000-0000000006a1"}]}' where id = 'cl-2'$$, 'signing with tasks open');

-- History rows take the checklist's project
insert into public.activity (id, data) values ('a-cl1', '{"entity":"checklist","entityId":"cl-1","projectId":"p-cl2","action":"updated"}');
select pg_temp.expect((select project_id from public.activity where id = 'a-cl1') = 'p-cl', 'checklist history takes the checklist project');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a4');
select pg_temp.expect_fail($$insert into public.activity (id, data) values ('a-cl2', '{"entity":"checklist","entityId":"cl-1","action":"updated"}')$$, 'staff off the team writes checklist history');
reset role;

-- ---------- deleting
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a2');
delete from public.checklists where id = 'cl-2';
select pg_temp.expect((select count(*) from public.checklists where id = 'cl-2') = 1, 'only whoever started it deletes it');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000006a1');
delete from public.checklists where id = 'cl-1';
select pg_temp.expect((select count(*) from public.checklists where id = 'cl-1') = 1, 'a checklist with results is not deleted by its starter');
delete from public.checklists where id = 'cl-2';
select pg_temp.expect((select count(*) from public.checklists where id = 'cl-2') = 0, 'an untouched checklist is deleted by its starter');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.checklists where id = 'cl-1';
select pg_temp.expect((select count(*) from public.checklists where id = 'cl-1') = 0, 'an admin deletes any checklist');
reset role;

select pg_temp.expect((select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check') like '%move_declined%' and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check') like '%checklist_signed%', 'notice kinds from before are kept');
\echo 'checklist tests passed'
