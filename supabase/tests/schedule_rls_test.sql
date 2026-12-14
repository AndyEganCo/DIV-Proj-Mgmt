-- Team schedule row level security tests. Runs after rls_test.sql (projects p-a and p-b exist,
-- member b is on p-a). Any failed check raises and stops.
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

-- d director, e team lead, f engineer on e's team, h engineer on no team, g an outside client
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000d', 'director@onediversified.com'),
  ('00000000-0000-0000-0000-00000000000e', 'lead@onediversified.com'),
  ('00000000-0000-0000-0000-00000000000f', 'engineer@onediversified.com'),
  ('00000000-0000-0000-0000-000000000001', 'other@onediversified.com'),
  ('00000000-0000-0000-0000-000000000009', 'client@example.com');

-- ---------- admin sets up people and a team
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.profiles set data = data || '{"title":"Director of Engineering"}' where id = '00000000-0000-0000-0000-00000000000d';
update public.profiles set data = data || '{"title":"Lead DE","teamId":"t-1"}' where id = '00000000-0000-0000-0000-00000000000e';
update public.profiles set data = data || '{"title":"Design Engineer","teamId":"t-1"}' where id = '00000000-0000-0000-0000-00000000000f';
update public.profiles set data = data || '{"title":"Design Engineer"}' where id = '00000000-0000-0000-0000-000000000001';
-- A client with a director title is still not staff
update public.profiles set data = data || '{"title":"Director of Facilities"}' where id = '00000000-0000-0000-0000-000000000009';
insert into public.teams (id, data) values ('t-1', '{"name":"Team 1","leadId":"00000000-0000-0000-0000-00000000000e","sortOrder":0}');
select pg_temp.expect((select lead_id from public.teams where id = 't-1') = '00000000-0000-0000-0000-00000000000e', 'team lead column from record');
select pg_temp.expect_fail($$insert into public.teams (id, data) values ('t-x', '{"name":""}')$$, 'team without a name');
select pg_temp.expect((select count(*) from public.project_directory) = 2, 'directory has existing projects');
insert into public.projects (id, data) values ('p-c', '{"number":"HOWATLAN-0020999","name":"Chapel"}');
select pg_temp.expect((select name from public.project_directory where id = 'p-c') = 'Chapel', 'directory follows new projects');
update public.projects set data = data || '{"name":"Chapel AV"}' where id = 'p-c';
select pg_temp.expect((select name from public.project_directory where id = 'p-c') = 'Chapel AV', 'directory follows renames');
insert into public.organizations (id, data) values ('org-c', '{"name":"Grace Church","kind":"client"}');
update public.projects set data = data || '{"clientOrgId":"org-c"}' where id = 'p-c';
select pg_temp.expect((select client_name from public.project_directory where id = 'p-c') = 'Grace Church', 'directory has client name');
update public.organizations set data = data || '{"name":"Grace Community Church"}' where id = 'org-c';
select pg_temp.expect((select client_name from public.project_directory where id = 'p-c') = 'Grace Community Church', 'directory follows client renames');
-- Holidays are company wide and admin only
insert into public.time_off (id, data) values ('h-x', '{"userId":null,"holidaySet":"US","type":"Holiday","label":"Extra","start":"2027-02-15","end":"2027-02-15"}');
reset role;

-- ---------- nobody writes the directory
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_fail($$insert into public.project_directory (id, number, name) values ('p-a', 'X', 'Y')$$, 'admin writes the directory');
select pg_temp.expect_fail($$update public.project_directory set name = 'Hacked' where id = 'p-a'$$, 'admin edits the directory');
reset role;

-- ---------- anon and outside clients see nothing
set role anon;
select pg_temp.expect_fail('select * from public.assignments', 'anon reads bookings');
select pg_temp.expect_fail('select * from public.project_directory', 'anon reads the directory');
select pg_temp.expect_fail('select * from public.teams', 'anon reads teams');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select pg_temp.expect((select count(*) from public.project_directory) = 0, 'client sees no project names');
select pg_temp.expect((select count(*) from public.teams) = 0, 'client sees no teams');
select pg_temp.expect((select count(*) from public.time_off) = 0, 'client sees no time off');
select pg_temp.expect_fail($$insert into public.assignments (id, data) values ('as-g', '{"userId":"00000000-0000-0000-0000-00000000000f","projectId":"p-a","start":"2027-01-04","end":"2027-01-08","allocation":50}')$$, 'client with a director title books someone');
reset role;

-- ---------- the director books anyone, on any project, including ones they are not on
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect((select count(*) from public.project_directory) = 3, 'staff see every project name');
select pg_temp.expect((select count(*) from public.projects) = 3, 'and, as staff, the projects themselves');
insert into public.assignments (id, data) values
  ('as-1', '{"userId":"00000000-0000-0000-0000-00000000000f","projectId":"p-b","title":"B - CD DI","workType":"CD DI","start":"2027-01-04","end":"2027-01-15","allocation":50,"status":"Planned","percentComplete":0}'),
  ('as-2', '{"userId":"00000000-0000-0000-0000-000000000001","projectId":null,"title":"Training","workType":"Training","start":"2027-01-04","end":"2027-01-08","allocation":100,"status":"Planned","percentComplete":0}');
select pg_temp.expect((select project_id from public.assignments where id = 'as-1') = 'p-b', 'booking project column from record');
select pg_temp.expect((select user_id from public.assignments where id = 'as-2') = '00000000-0000-0000-0000-000000000001', 'booking person column from record');
select pg_temp.expect_fail($$insert into public.assignments (id, data) values ('as-bad', '{"userId":"00000000-0000-0000-0000-00000000000f","start":"2027-01-08","end":"2027-01-04","allocation":50}')$$, 'end before start');
select pg_temp.expect_fail($$insert into public.assignments (id, data) values ('as-bad', '{"userId":"00000000-0000-0000-0000-00000000000f","start":"2027-01-04","end":"2027-01-08","allocation":500}')$$, 'allocation over 100');
select pg_temp.expect_fail($$insert into public.time_off (id, data) values ('h-y', '{"userId":null,"holidaySet":"US","type":"Holiday","label":"Day off for all","start":"2027-02-16","end":"2027-02-16"}')$$, 'director adds a company holiday');
-- Linking an existing booking to a project puts the person on that team too
update public.assignments set data = data || '{"projectId":"p-c"}' where id = 'as-2';
select pg_temp.expect_fail($$insert into public.teams (id, data) values ('t-2', '{"name":"Team 2"}')$$, 'director adds a team');
reset role;
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-c' and user_id = '00000000-0000-0000-0000-000000000001') = 1, 'linking a booking to a project adds the person');
select pg_temp.expect((select data ->> 'role' from public.project_members where project_id = 'p-b' and user_id = '00000000-0000-0000-0000-00000000000f') = 'de', 'booked engineer joins the project team as a DE');
select pg_temp.expect((select count(*) from public.project_members where user_id = '00000000-0000-0000-0000-00000000000d') = 0, 'booking someone else does not add the booker');

-- ---------- the team lead manages their team and themself only
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
update public.assignments set data = data || '{"start":"2027-01-11","end":"2027-01-22"}' where id = 'as-1';
select pg_temp.expect((select data ->> 'start' from public.assignments where id = 'as-1') = '2027-01-11', 'lead moves their engineer');
insert into public.assignments (id, data) values ('as-3', '{"userId":"00000000-0000-0000-0000-00000000000e","projectId":"p-a","title":"A - BOM","workType":"BOM Review","start":"2027-01-04","end":"2027-01-08","allocation":25,"status":"Planned","percentComplete":0}');
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-00000000000e') = 0, 'booking yourself never puts you on the team');
select pg_temp.expect_fail($$insert into public.assignments (id, data) values ('as-x', '{"userId":"00000000-0000-0000-0000-000000000001","start":"2027-01-04","end":"2027-01-08","allocation":50}')$$, 'lead books someone off their team');
update public.assignments set data = data || '{"allocation":10}' where id = 'as-2';
select pg_temp.expect_fail($$update public.assignments set data = data || '{"userId":"00000000-0000-0000-0000-000000000001"}' where id = 'as-1'$$, 'lead hands a booking to someone off their team');
delete from public.assignments where id = 'as-2';
reset role;
select pg_temp.expect((select (data ->> 'allocation')::int from public.assignments where id = 'as-2') = 100, 'lead cannot edit a booking off their team');
select pg_temp.expect((select count(*) from public.assignments where id = 'as-2') = 1, 'lead cannot delete a booking off their team');

-- ---------- an engineer updates progress on their own booking, nothing else
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect((select count(*) from public.assignments) = 3, 'staff see the whole schedule');
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-b' and user_id = '00000000-0000-0000-0000-00000000000f') = 1, 'booked engineer is on the team of the project they are booked on');
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-00000000000f') = 0, 'but not on other teams');
update public.assignments set data = data || '{"percentComplete":40,"status":"In Progress"}' where id = 'as-1';
select pg_temp.expect_fail($$update public.assignments set data = data || '{"end":"2027-02-26"}' where id = 'as-1'$$, 'engineer moves their own booking');
select pg_temp.expect_fail($$update public.assignments set data = data || '{"percentComplete":40,"allocation":10}' where id = 'as-1'$$, 'engineer sneaks a change in with progress');
select pg_temp.expect_fail($$insert into public.assignments (id, data) values ('as-f', '{"userId":"00000000-0000-0000-0000-00000000000f","start":"2027-01-04","end":"2027-01-08","allocation":50}')$$, 'engineer books themself');
delete from public.assignments where id = 'as-1';
update public.assignments set data = data || '{"percentComplete":90}' where id = 'as-2';
reset role;
select pg_temp.expect((select (data ->> 'percentComplete')::int from public.assignments where id = 'as-1') = 40, 'engineer updates their own progress');
select pg_temp.expect((select count(*) from public.assignments where id = 'as-1') = 1, 'engineer cannot delete their booking');
select pg_temp.expect((select (data ->> 'percentComplete')::int from public.assignments where id = 'as-2') = 0, 'engineer cannot touch someone else''s booking');

-- ---------- time off: own PTO yes, someone else's or a holiday no
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
insert into public.time_off (id, data) values ('to-f', '{"userId":"00000000-0000-0000-0000-00000000000f","type":"PTO","label":"PTO","start":"2027-03-01","end":"2027-03-05"}');
select pg_temp.expect_fail($$insert into public.time_off (id, data) values ('to-x', '{"userId":"00000000-0000-0000-0000-000000000001","type":"PTO","label":"PTO","start":"2027-03-01","end":"2027-03-05"}')$$, 'engineer adds PTO for someone else');
select pg_temp.expect_fail($$insert into public.time_off (id, data) values ('to-y', '{"userId":null,"holidaySet":"US","type":"Holiday","label":"Mine","start":"2027-03-08","end":"2027-03-08"}')$$, 'engineer adds a holiday');
select pg_temp.expect_fail($$insert into public.time_off (id, data) values ('to-z', '{"userId":"00000000-0000-0000-0000-00000000000f","type":"Holiday","label":"Mine","start":"2027-03-08","end":"2027-03-08"}')$$, 'engineer adds a personal holiday');
delete from public.time_off where id = 'h-x';
reset role;
select pg_temp.expect((select count(*) from public.time_off where id = 'h-x') = 1, 'engineer cannot delete a holiday');
select pg_temp.expect((select count(*) from public.time_off where id like 'h-US-2027-%') = 7, 'holidays seeded');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
delete from public.time_off where id = 'to-f';
reset role;
select pg_temp.expect((select count(*) from public.time_off where id = 'to-f') = 0, 'engineer removes their own PTO');

-- ---------- move requests
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
insert into public.move_requests (id, data) values ('mr-1', '{"assignmentId":"as-1","userId":"00000000-0000-0000-0000-000000000001","requestedById":"00000000-0000-0000-0000-00000000000d","start":"2027-02-01","end":"2027-02-12","note":"","status":"Approved"}');
select pg_temp.expect((select user_id from public.move_requests where id = 'mr-1') = '00000000-0000-0000-0000-00000000000f', 'move request person from the booking');
select pg_temp.expect((select data ->> 'requestedById' from public.move_requests where id = 'mr-1') = '00000000-0000-0000-0000-00000000000f', 'requester stamped');
select pg_temp.expect((select data ->> 'status' from public.move_requests where id = 'mr-1') = 'Pending', 'new request is pending');
select pg_temp.expect_fail($$insert into public.move_requests (id, data) values ('mr-x', '{"assignmentId":"as-2","start":"2027-02-01","end":"2027-02-12"}')$$, 'engineer asks to move someone else''s booking');
update public.move_requests set data = data || '{"status":"Approved"}' where id = 'mr-1';
reset role;
select pg_temp.expect((select data ->> 'status' from public.move_requests where id = 'mr-1') = 'Pending', 'requester cannot approve their own move');
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select pg_temp.expect((select count(*) from public.move_requests) = 0, 'others do not see my move request');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select pg_temp.expect_fail($$update public.move_requests set data = data || '{"status":"Approved","start":"2020-01-01"}' where id = 'mr-1'$$, 'manager rewrites the request');
update public.move_requests set data = data || '{"status":"Approved","decidedById":"00000000-0000-0000-0000-00000000000d"}' where id = 'mr-1';
select pg_temp.expect((select data ->> 'decidedById' from public.move_requests where id = 'mr-1') = '00000000-0000-0000-0000-00000000000e', 'decider stamped');
select pg_temp.expect_fail($$update public.move_requests set data = data || '{"status":"Declined"}' where id = 'mr-1'$$, 'decide twice');
reset role;

-- ---------- booking requests: project members ask, managers decide
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.assignment_requests (id, data) values ('ar-1', '{"projectId":"p-a","workType":"CD DI","start":null,"end":null,"allocation":50,"notes":"","status":"Approved"}');
select pg_temp.expect((select data ->> 'status' from public.assignment_requests where id = 'ar-1') = 'Pending', 'booking request starts pending');
select pg_temp.expect_fail($$insert into public.assignment_requests (id, data) values ('ar-x', '{"projectId":"p-b","workType":"CD DI","allocation":50,"status":"Pending"}')$$, 'ask for a booking on a project I am not on');
update public.assignment_requests set data = data || '{"status":"Approved"}' where id = 'ar-1';
reset role;
select pg_temp.expect((select data ->> 'status' from public.assignment_requests where id = 'ar-1') = 'Pending', 'requester cannot approve');
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select pg_temp.expect((select count(*) from public.assignment_requests) = 0, 'unrelated engineer does not see booking requests');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
update public.assignment_requests set data = data || '{"status":"Approved"}' where id = 'ar-1';
reset role;
select pg_temp.expect((select data ->> 'status' from public.assignment_requests where id = 'ar-1') = 'Pending', 'a team lead does not decide booking requests');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
update public.assignment_requests set data = data || '{"status":"Approved","projectId":"p-b","assignedUserId":"00000000-0000-0000-0000-00000000000f"}' where id = 'ar-1';
select pg_temp.expect((select project_id from public.assignment_requests where id = 'ar-1') = 'p-b', 'director approves and moves the request to another project');
select pg_temp.expect((select data ->> 'decidedById' from public.assignment_requests where id = 'ar-1') = '00000000-0000-0000-0000-00000000000d', 'decider stamped on booking request');
reset role;

-- ---------- view settings and teams: admins only
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_fail($$insert into public.view_scopes (id, data) values ('vs-1', '{"role":"pm","userId":null,"scope":"everyone","canSeeAll":true}')$$, 'director changes view settings');
update public.teams set data = data || '{"leadId":"00000000-0000-0000-0000-00000000000d"}' where id = 't-1';
reset role;
select pg_temp.expect((select lead_id from public.teams where id = 't-1') = '00000000-0000-0000-0000-00000000000e', 'director cannot change team leads');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"title":"Director"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'engineer edits own title');
reset role;
select pg_temp.expect((select data ->> 'title' from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 'Design Engineer', 'engineer cannot make themself a director');

-- ---------- schedule history
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
insert into public.activity (id, data) values ('a-s1', '{"entity":"assignment","entityId":"as-1","projectId":"p-b","action":"moved","actorId":"x"}');
select pg_temp.expect_fail($$insert into public.activity (id, data) values ('a-s2', '{"entity":"project","entityId":"p-b","action":"renamed"}')$$, 'other history with no project');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
select pg_temp.expect((select count(*) from public.activity where id = 'a-s1') = 1, 'staff read schedule history');
select pg_temp.expect((select count(*) from public.activity where id = 'a-1') = 1, 'and, as staff, project history');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select pg_temp.expect((select count(*) from public.activity) = 0, 'client sees no schedule history');
reset role;


-- ---------- people without email (schedule import)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_fail($$select public.add_person_without_email('Sam Nomail')$$, 'admin cannot call add_person_without_email through the API');
select pg_temp.expect_fail($$select public.set_person_email('00000000-0000-0000-0000-00000000000f', 'x@onediversified.com')$$, 'admin cannot call set_person_email through the API');
reset role;
set role anon;
select pg_temp.expect_fail($$select public.add_person_without_email('Sam Nomail')$$, 'anon cannot add people');
reset role;
set role service_role;
create temp table nomail as select public.add_person_without_email('  Sam Nomail ') as id;
reset role;
select pg_temp.expect((select email = '' and data ->> 'name' = 'Sam Nomail' and (data ->> 'signInOff')::boolean from public.profiles where id = (select id from nomail)), 'no-email person has an empty email and sign in off');
select pg_temp.expect((select email is null and banned_until > now() + interval '50 years' from auth.users where id = (select id from nomail)), 'no-email account has no email and cannot sign in');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_fail($$update public.profiles set email = 'sam@onediversified.com' where id = (select id from nomail)$$, 'admin cannot set an email through the API');
reset role;
set role service_role;
select pg_temp.expect_fail($$select public.set_person_email((select id from nomail), 'sam@example.com')$$, 'only Diversified emails');
select pg_temp.expect_fail($$select public.set_person_email((select id from nomail), 'director@onediversified.com')$$, 'email already taken');
select public.set_person_email((select id from nomail), ' Sam@OneDiversified.com ');
-- The schedule-people function updates profiles as the service role (deactivate, sign in, details)
update public.profiles set app_role = 'member', data = data || '{"deactivated": true}' where id = (select id from nomail);
update public.profiles set data = data - 'deactivated' where id = (select id from nomail);
select pg_temp.expect_fail($$select public.set_person_email((select id from nomail), 'sam2@onediversified.com')$$, 'email set only once');
select pg_temp.expect_fail($$select public.set_person_email('00000000-0000-0000-0000-00000000000f', 'f2@onediversified.com')$$, 'never replaces a real email');
reset role;
select pg_temp.expect((select p.email = 'sam@onediversified.com' and u.email = 'sam@onediversified.com' and u.banned_until > now() + interval '50 years' and (p.data ->> 'signInOff')::boolean
  from public.profiles p join auth.users u on u.id = p.id where p.id = (select id from nomail)), 'email added, sign in still off');
select pg_temp.expect((select count(*) from auth.identities where user_id = (select id from nomail)) = 1, 'email identity added');

select 'All schedule RLS checks passed' as result;
