-- Row level security tests. Run with scripts/test-rls.sh. Any failed check raises and stops.
\set ON_ERROR_STOP on

-- People: an admin, a member of project A, and an outsider
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@onediversified.com'),
  ('00000000-0000-0000-0000-00000000000b', 'member@onediversified.com'),
  ('00000000-0000-0000-0000-00000000000c', 'outsider@example.com');
update public.profiles set app_role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';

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

-- Profiles came from the auth trigger
select pg_temp.expect((select count(*) from public.profiles) = 3, 'profile per auth user');
select pg_temp.expect((select data ->> 'name' from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'Member', 'profile name from email');

-- ---------- anon sees and does nothing
set role anon;
select pg_temp.expect_fail('select * from public.issues', 'anon reads issues');
select pg_temp.expect_fail('select * from public.profiles', 'anon reads profiles');
select pg_temp.expect_fail($$insert into public.projects (id, data) values ('p-x', '{"number":"HOWATLAN-0000001"}')$$, 'anon adds a project');
reset role;

-- ---------- admin sets up project A with the member, and project B without
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values ('p-a', '{"number":"howatlan-0020648","name":"A"}'), ('p-b', '{"number":"HOWATLAN-0020424","name":"B"}');
select pg_temp.expect((select number from public.projects where id = 'p-a') = 'HOWATLAN-0020648', 'number upper cased');
select pg_temp.expect((select created_by from public.projects where id = 'p-a') = '00000000-0000-0000-0000-00000000000a', 'created_by stamped');
insert into public.project_members (id, data) values ('p-a:b', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-00000000000b","role":"pm"}');
select pg_temp.expect_fail($$insert into public.projects (id, data) values ('p-bad', '{"number":"NOT-AN-ID"}')$$, 'bad D365 id');
select pg_temp.expect_fail($$insert into public.projects (id, data) values ('p-dup', '{"number":"HOWATLAN-0020648"}')$$, 'duplicate D365 id');
insert into public.issues (id, project_id, data) values ('i-b1', 'p-b', '{"seq":1,"title":"Secret B issue"}');
reset role;

-- ---------- member works on A only
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
-- b is Diversified staff, so b sees every project (staff_see_all_projects) but edits only A
select pg_temp.expect((select count(*) from public.projects) = 2, 'staff member sees every project');
select pg_temp.expect((select count(*) from public.issues where project_id = 'p-b') = 1, 'staff member sees project B issues');
select pg_temp.expect_fail($$insert into public.issues (id, project_id, data) values ('i-bx', 'p-b', '{"seq":9,"title":"x"}')$$, 'staff member adds an issue to B');
insert into public.issues (id, project_id, data) values ('i-a1', 'p-a', '{"seq":1,"title":"Rack door","createdById":"00000000-0000-0000-0000-00000000000a","projectId":"p-b"}');
select pg_temp.expect((select data ->> 'createdById' from public.issues where id = 'i-a1') = '00000000-0000-0000-0000-00000000000b', 'author cannot be faked');
select pg_temp.expect((select data ->> 'projectId' from public.issues where id = 'i-a1') = 'p-a', 'projectId in data follows the column');
select pg_temp.expect_fail($$insert into public.issues (id, project_id, data) values ('i-a2', 'p-a', '{"seq":1,"title":"Same number"}')$$, 'duplicate issue number');
select pg_temp.expect_fail($$insert into public.issues (id, project_id, data) values ('i-x', 'p-b', '{"seq":2,"title":"Sneak into B"}')$$, 'member writes into project B');
select pg_temp.expect_fail($$update public.issues set project_id = 'p-b' where id = 'i-a1'$$, 'member moves an issue to project B');
update public.issues set data = data || '{"title":"Edited"}' where id = 'i-b1';
reset role;
select pg_temp.expect((select data ->> 'title' from public.issues where id = 'i-b1') = 'Secret B issue', 'member cannot edit project B issue');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');

-- Comments and people under an issue take its project
insert into public.issue_comments (id, project_id, data) values ('c-1', 'p-b', '{"issueId":"i-a1","authorId":"00000000-0000-0000-0000-00000000000a","body":"hi"}');
select pg_temp.expect((select project_id from public.issue_comments where id = 'c-1') = 'p-a', 'comment project from its issue');
select pg_temp.expect((select data ->> 'authorId' from public.issue_comments where id = 'c-1') = '00000000-0000-0000-0000-00000000000b', 'comment author stamped');
select pg_temp.expect_fail($$insert into public.issue_comments (id, data) values ('c-2', '{"issueId":"i-b1","body":"sneak"}')$$, 'comment on a project B issue');
select pg_temp.expect_fail($$insert into public.issue_people (id, data) values ('ip-x', '{"issueId":"i-b1","personId":"x","personKind":"user","role":"watcher"}')$$, 'watch a project B issue');
insert into public.issue_people (id, data) values ('ip-1', '{"issueId":"i-a1","personId":"00000000-0000-0000-0000-00000000000b","personKind":"user","role":"watcher"}');

-- History is append only
insert into public.activity (id, data) values ('a-1', '{"entity":"issue","entityId":"i-a1","action":"created","actorId":"x"}');
select pg_temp.expect((select data ->> 'actorId' from public.activity where id = 'a-1') = '00000000-0000-0000-0000-00000000000b', 'activity actor stamped');
update public.activity set data = data || '{"action":"tampered"}' where id = 'a-1';
delete from public.activity where id = 'a-1';
select pg_temp.expect((select data ->> 'action' from public.activity where id = 'a-1') = 'created', 'activity cannot be edited or deleted');

-- Members cannot manage projects, members or roles
select pg_temp.expect_fail($$insert into public.projects (id, data) values ('p-m', '{"number":"HOWATLAN-0000009"}')$$, 'member adds a project');
select pg_temp.expect_fail($$insert into public.project_members (id, data) values ('p-b:b', '{"projectId":"p-b","userId":"00000000-0000-0000-0000-00000000000b","role":"pm"}')$$, 'member adds themself to project B');
select pg_temp.expect_fail($$update public.profiles set app_role = 'admin' where id = '00000000-0000-0000-0000-00000000000b'$$, 'member makes themself admin');
select pg_temp.expect((select app_role from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'member', 'member cannot make themself admin');
select pg_temp.expect_fail($$insert into public.lookups (id, data) values ('lk-x', '{"list":"system","value":"x"}')$$, 'member edits company pick lists');
select pg_temp.expect_fail($$insert into public.lookups (id, data) values ('lk-dx', '{"list":"department","value":"x"}')$$, 'member adds a department');
select pg_temp.expect((select count(*) from public.lookups where data ->> 'list' = 'department') = 6, 'member reads the departments');
update public.lookups set data = data || '{"value":"Hacked"}' where id = 'lk-department-0';
select pg_temp.expect((select data ->> 'value' from public.lookups where id = 'lk-department-0') = 'Engineers', 'member cannot rename a department');
select pg_temp.expect_fail($$insert into public.lookups (id, data) values ('lk-vx', '{"list":"division","value":"x"}')$$, 'member adds a division');
select pg_temp.expect((select count(*) from public.lookups where data ->> 'list' = 'division') = 3, 'member reads the divisions');
update public.lookups set data = data || '{"units":["HOW","SLE"]}' where id = 'lk-division-1';
select pg_temp.expect((select data -> 'units' from public.lookups where id = 'lk-division-1') = '["SLE"]'::jsonb, 'member cannot change a division');
reset role;

-- Contacts: the creator may remove one (undoing an import), nobody else but an admin
insert into public.contacts (id, data) values ('ct-1', '{"name":"Owner Rep","email":"rep@example.com"}');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
delete from public.contacts where id = 'ct-1';
reset role;
select pg_temp.expect((select count(*) from public.contacts where id = 'ct-1') = 1, 'another person cannot delete my contact');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
delete from public.contacts where id = 'ct-1';
reset role;
select pg_temp.expect((select count(*) from public.contacts where id = 'ct-1') = 0, 'creator deletes their contact');

-- ---------- outsider sees no project data
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect((select count(*) from public.projects) = 0, 'outsider sees no projects');
select pg_temp.expect((select count(*) from public.issues) = 0, 'outsider sees no issues');
select pg_temp.expect((select count(*) from public.issue_comments) = 0, 'outsider sees no comments');
select pg_temp.expect((select count(*) from public.activity) = 0, 'outsider sees no history');
select pg_temp.expect((select count(*) from public.project_members) = 0, 'outsider sees no members');
delete from public.issues;
reset role;
select pg_temp.expect((select count(*) from public.issues) = 2, 'outsider cannot delete');

-- ---------- issue delete: creator or admin only
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.project_members (id, data) values ('p-a:c', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-00000000000c","role":"installer"}');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
delete from public.issues where id = 'i-a1';
reset role;
select pg_temp.expect((select count(*) from public.issues where id = 'i-a1') = 1, 'another member cannot delete my issue');

select 'All RLS checks passed' as result;
