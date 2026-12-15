-- Meeting minutes (meeting_minutes): staff read, the team and leads write, drafts only deleted,
-- history about minutes lands on the right project, publishing tells the team only.
-- Runs after the other tests: a is an admin.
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

-- t1 and t2 staff on the team, s1 staff on no team, g1 deactivated team member, o1 an outsider
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000009a1', 'mm.team1@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009a2', 'mm.team2@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009a3', 'mm.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009a4', 'mm.gone@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009b1', 'mm.owner@example.com');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values
  ('p-mm', '{"number":"HOWATLAN-0099720","name":"Minutes"}'),
  ('p-mm2', '{"number":"HOWATLAN-0099721","name":"Other"}');
insert into public.project_members (id, data) values
  ('p-mm:t1', '{"projectId":"p-mm","userId":"00000000-0000-0000-0000-0000000009a1","role":"pm"}'),
  ('p-mm:t2', '{"projectId":"p-mm","userId":"00000000-0000-0000-0000-0000000009a2","role":"de"}'),
  ('p-mm:g1', '{"projectId":"p-mm","userId":"00000000-0000-0000-0000-0000000009a4","role":"de"}');
reset role;
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000009a4';

-- ---------- the team writes minutes
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
insert into public.meeting_minutes (id, project_id, data) values
  ('mm-1', 'p-mm', '{"title":"Weekly project call","date":"2026-12-15","status":"draft","createdById":"someone else","attendeeIds":[]}');
select pg_temp.expect((select data ->> 'createdById' from public.meeting_minutes where id = 'mm-1') = '00000000-0000-0000-0000-0000000009a1', 'server stamps the author');
select pg_temp.expect((select data ->> 'projectId' from public.meeting_minutes where id = 'mm-1') = 'p-mm', 'record project follows the column');
update public.meeting_minutes set data = data || '{"notes":"Rack 2 walk"}' where id = 'mm-1';
select pg_temp.expect((select data ->> 'notes' from public.meeting_minutes where id = 'mm-1') = 'Rack 2 walk', 'team member edits minutes');
select pg_temp.expect_fail($$update public.meeting_minutes set project_id = 'p-mm2' where id = 'mm-1'$$, 'minutes move to another project');
select pg_temp.expect_fail($$insert into public.meeting_minutes (id, project_id, data) values ('mm-x', 'p-mm2', '{"title":"x"}')$$, 'team member writes minutes on a project they are not on');
-- History about minutes takes the project from the minutes row, not from the browser
insert into public.activity (id, data) values ('a-mm1', '{"entity":"minutes","entityId":"mm-1","projectId":"p-mm2","action":"created"}');
select pg_temp.expect((select project_id from public.activity where id = 'a-mm1') = 'p-mm', 'minutes history lands on the minutes project');
select pg_temp.expect_fail($$insert into public.activity (id, data) values ('a-mm9', '{"entity":"minutes","entityId":"mm-none","action":"created"}')$$, 'history about unknown minutes');
reset role;

-- ---------- staff off the team read, and change nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a3');
select pg_temp.expect((select count(*) from public.meeting_minutes where id = 'mm-1') = 1, 'staff off the team read minutes');
select pg_temp.expect_fail($$insert into public.meeting_minutes (id, project_id, data) values ('mm-s', 'p-mm', '{"title":"x"}')$$, 'staff off the team add minutes');
update public.meeting_minutes set data = data || '{"notes":"changed"}' where id = 'mm-1';
delete from public.meeting_minutes where id = 'mm-1';
select pg_temp.expect_fail($$insert into public.activity (id, data) values ('a-mm8', '{"entity":"minutes","entityId":"mm-1","action":"x"}')$$, 'staff off the team write minutes history');
reset role;
select pg_temp.expect((select data ->> 'notes' from public.meeting_minutes where id = 'mm-1') = 'Rack 2 walk', 'staff off the team cannot edit minutes');

-- ---------- outsiders and deactivated people see nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000009b1');
select pg_temp.expect((select count(*) from public.meeting_minutes) = 0, 'outsider sees no minutes');
select pg_temp.expect_fail($$insert into public.meeting_minutes (id, project_id, data) values ('mm-o', 'p-mm', '{"title":"x"}')$$, 'outsider adds minutes');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a4');
select pg_temp.expect((select count(*) from public.meeting_minutes) = 0, 'deactivated team member sees no minutes');
select pg_temp.expect_fail($$insert into public.meeting_minutes (id, project_id, data) values ('mm-g', 'p-mm', '{"title":"x"}')$$, 'deactivated team member adds minutes');
reset role;
set role anon;
select pg_temp.expect_fail($$select count(*) from public.meeting_minutes$$, 'signed out visitor reads minutes');
reset role;

-- ---------- publishing tells attendees and owners on the team, never the publisher or outsiders
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
update public.meeting_minutes set data = data || jsonb_build_object(
  'status', 'published', 'publishedAt', '2026-12-15T15:00:00Z', 'decisions', jsonb_build_array('Move rack 2 to FOH'),
  'attendeeIds', jsonb_build_array('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-0000000009a3', '00000000-0000-0000-0000-0000000009b1', 'not-a-uuid'),
  'actionItems', jsonb_build_array(jsonb_build_object('id', 'ai-1', 'text', 'Order rack fans', 'ownerId', '00000000-0000-0000-0000-0000000009a2')))
where id = 'mm-1';
reset role;
select pg_temp.expect((select count(*) from public.notifications where kind = 'minutes' and ref_id = 'mm-1') = 1, 'one notice: the action owner on the team');
select pg_temp.expect((select user_id from public.notifications where kind = 'minutes' and ref_id = 'mm-1') = '00000000-0000-0000-0000-0000000009a2', 'notice goes to the team member');
select pg_temp.expect((select link from public.notifications where kind = 'minutes' and ref_id = 'mm-1') = '/projects/p-mm/meeting/minutes/mm-1', 'notice links to the minutes');
select pg_temp.expect((select detail from public.notifications where kind = 'minutes' and ref_id = 'mm-1') like 'Decisions: Move rack 2 to FOH%', 'notice carries the decisions');
-- An edit that does not publish again tells nobody
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
update public.meeting_minutes set data = data || '{"notes":"typo fixed"}' where id = 'mm-1';
reset role;
select pg_temp.expect((select count(*) from public.notifications where kind = 'minutes' and ref_id = 'mm-1') = 1, 'plain edit adds no notice');

-- ---------- only drafts are deleted
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
delete from public.meeting_minutes where id = 'mm-1';
insert into public.meeting_minutes (id, project_id, data) values ('mm-2', 'p-mm', '{"title":"Draft","status":"draft"}');
delete from public.meeting_minutes where id = 'mm-2';
reset role;
select pg_temp.expect((select count(*) from public.meeting_minutes where id = 'mm-1') = 1, 'published minutes cannot be deleted');
select pg_temp.expect((select count(*) from public.meeting_minutes where id = 'mm-2') = 0, 'a draft can be deleted');

select 'meeting minutes rls ok';
