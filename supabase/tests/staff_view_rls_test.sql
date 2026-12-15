-- Every Diversified staff member sees every project; only the team and leads change it
-- (staff_see_all_projects). Runs after the other tests: a admin, e schedule team lead (t-1).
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

-- s1 staff on the team, s2 staff on no team, s3 deactivated staff, x1 an outside client, x2 a client
-- on the team, x3 someone whose sign in email only looks like Diversified
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'sv.team@onediversified.com'),
  ('00000000-0000-0000-0000-0000000005a2', 'sv.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000005a3', 'sv.gone@onediversified.com'),
  ('00000000-0000-0000-0000-0000000005b1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000005b2', 'client.rep@example.com'),
  ('00000000-0000-0000-0000-0000000005b3', 'sv@onediversified.com.example.com');
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000005a3';

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values ('p-sv', '{"number":"HOWATLAN-0099100","name":"Staff view"}');
insert into public.project_members (id, data) values
  ('p-sv:s1', '{"projectId":"p-sv","userId":"00000000-0000-0000-0000-0000000005a1","role":"de"}'),
  ('p-sv:x2', '{"projectId":"p-sv","userId":"00000000-0000-0000-0000-0000000005b2","role":"client"}');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000005a1');
insert into public.issues (id, project_id, data) values ('i-sv1', 'p-sv', '{"seq":1,"title":"Stage box label"}');
insert into public.issue_comments (id, data) values ('c-sv1', '{"issueId":"i-sv1","body":"Checked on site"}');
insert into public.issue_people (id, data) values ('ip-sv1', '{"issueId":"i-sv1","personId":"00000000-0000-0000-0000-0000000005a1","personKind":"user","role":"watcher"}');
insert into public.locations (id, project_id, data) values ('loc-sv1', 'p-sv', '{"name":"FOH"}');
insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-sv/i-sv1/at-sv1.jpg');
insert into public.issue_attachments (id, data) values ('at-sv1', '{"issueId":"i-sv1","name":"Box.jpg"}');
insert into public.activity (id, data) values ('a-sv1', '{"entity":"issue","entityId":"i-sv1","projectId":"p-sv","action":"created"}');
select pg_temp.expect((select count(*) from public.activity where id = 'a-sv1') = 1, 'team member writes history');
reset role;

-- ---------- staff on no team: sees everything about the project
select pg_temp.as_user('00000000-0000-0000-0000-0000000005a2');
select pg_temp.expect((select count(*) from public.projects where id = 'p-sv') = 1, 'staff sees a project they are not on');
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-sv') = 2, 'staff sees its team');
select pg_temp.expect((select count(*) from public.issues where id = 'i-sv1') = 1, 'staff sees its issues');
select pg_temp.expect((select count(*) from public.issue_comments where id = 'c-sv1') = 1, 'staff sees issue updates');
select pg_temp.expect((select count(*) from public.issue_people where id = 'ip-sv1') = 1, 'staff sees issue people');
select pg_temp.expect((select count(*) from public.locations where id = 'loc-sv1') = 1, 'staff sees locations');
select pg_temp.expect((select count(*) from public.issue_attachments where id = 'at-sv1') = 1, 'staff sees photo rows');
select pg_temp.expect((select count(*) from storage.objects where name = 'p-sv/i-sv1/at-sv1.jpg') = 1, 'staff sees photos');
select pg_temp.expect((select count(*) from public.activity where project_id = 'p-sv') > 0, 'staff sees project history');
-- ...and changes nothing
select pg_temp.expect_fail($$insert into public.issues (id, project_id, data) values ('i-sv9', 'p-sv', '{"seq":9,"title":"x"}')$$, 'staff off the team adds an issue');
update public.issues set data = data || '{"title":"Changed"}' where id = 'i-sv1';
select pg_temp.expect_fail($$insert into public.issue_comments (id, data) values ('c-sv9', '{"issueId":"i-sv1","body":"x"}')$$, 'staff off the team adds an update');
select pg_temp.expect_fail($$insert into public.issue_people (id, data) values ('ip-sv9', '{"issueId":"i-sv1","personId":"00000000-0000-0000-0000-0000000005a2","personKind":"user","role":"watcher"}')$$, 'staff off the team adds issue people');
delete from public.issue_people where id = 'ip-sv1';
select pg_temp.expect_fail($$insert into public.locations (id, project_id, data) values ('loc-sv9', 'p-sv', '{"name":"x"}')$$, 'staff off the team adds a location');
delete from public.locations where id = 'loc-sv1';
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-sv/i-sv1/at-sv9.jpg')$$, 'staff off the team uploads a photo');
select pg_temp.expect_fail($$insert into public.issue_attachments (id, data) values ('at-sv9', '{"issueId":"i-sv1","name":"x.jpg"}')$$, 'staff off the team adds a photo row');
select pg_temp.expect_fail($$insert into public.lookups (id, project_id, data) values ('lk-sv9', 'p-sv', '{"list":"system","value":"x"}')$$, 'staff off the team edits project lists');
select pg_temp.expect_fail($$insert into public.activity (id, data) values ('a-sv9', '{"entity":"issue","entityId":"i-sv1","projectId":"p-sv","action":"x"}')$$, 'staff off the team writes project history');
update public.projects set data = data || '{"name":"Renamed"}' where id = 'p-sv';
select pg_temp.expect_fail($$insert into public.project_members (id, data) values ('p-sv:s2', '{"projectId":"p-sv","userId":"00000000-0000-0000-0000-0000000005a2","role":"pm"}')$$, 'staff off the team joins it');
reset role;
select pg_temp.expect((select data ->> 'title' from public.issues where id = 'i-sv1') = 'Stage box label', 'staff off the team cannot edit an issue');
select pg_temp.expect((select count(*) from public.issue_people where id = 'ip-sv1') = 1, 'staff off the team cannot remove issue people');
select pg_temp.expect((select count(*) from public.locations where id = 'loc-sv1') = 1, 'staff off the team cannot remove a location');
select pg_temp.expect((select data ->> 'name' from public.projects where id = 'p-sv') = 'Staff view', 'staff off the team cannot edit project details');

-- ---------- a schedule team lead who is not on the team leads the work: can edit
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
update public.issues set data = data || '{"status":"In progress"}' where id = 'i-sv1';
insert into public.issues (id, project_id, data) values ('i-sv2', 'p-sv', '{"seq":2,"title":"Lead logs one"}');
insert into public.issue_comments (id, data) values ('c-sv2', '{"issueId":"i-sv1","body":"Lead note"}');
update public.projects set data = data || '{"name":"Renamed"}' where id = 'p-sv';
reset role;
select pg_temp.expect((select data ->> 'status' from public.issues where id = 'i-sv1') = 'In progress', 'lead edits an issue');
select pg_temp.expect((select count(*) from public.issues where id = 'i-sv2') = 1, 'lead adds an issue');
select pg_temp.expect((select data ->> 'name' from public.projects where id = 'p-sv') = 'Staff view', 'project details stay admin only');

-- ---------- outside client and look alike email: nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b1');
select pg_temp.expect((select count(*) from public.projects) = 0, 'outside client sees no projects');
select pg_temp.expect((select count(*) from public.issues) = 0, 'outside client sees no issues');
select pg_temp.expect((select count(*) from public.project_members) = 0, 'outside client sees no teams');
select pg_temp.expect((select count(*) from public.activity) = 0, 'outside client sees no history');
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'issue-photos') = 0, 'outside client sees no photos');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b3');
select pg_temp.expect((select count(*) from public.projects) = 0, 'look alike email sees no projects');
select pg_temp.expect((select count(*) from public.issues) = 0, 'look alike email sees no issues');
reset role;

-- ---------- a client put on a project team still reads no tables (outside_portal): the portal
-- functions are the only way in for people outside Diversified
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b2');
select pg_temp.expect((select count(*) from public.projects) = 0, 'client on a team reads no projects table');
select pg_temp.expect((select count(*) from public.issues) = 0, 'client on a team reads no issues table');
reset role;

-- ---------- deactivated staff: nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000005a3');
select pg_temp.expect((select count(*) from public.projects) = 0, 'deactivated staff sees no projects');
select pg_temp.expect((select count(*) from public.issues) = 0, 'deactivated staff sees no issues');
select pg_temp.expect((select count(*) from public.project_members) = 0, 'deactivated staff sees no teams');
select pg_temp.expect((select count(*) from storage.objects) = 0, 'deactivated staff sees no photos');
reset role;

-- ---------- nobody makes themself staff by changing their email
select pg_temp.as_user('00000000-0000-0000-0000-0000000005b1');
select pg_temp.expect_fail($$update public.profiles set email = 'owner@onediversified.com' where id = '00000000-0000-0000-0000-0000000005b1'$$, 'client changes their email to a Diversified one');
reset role;
