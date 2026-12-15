-- Assigning an issue never puts the person on the project team (Andy, Dec 15). The assignee, or a
-- person responsible on it, may still change that one issue and post updates. Runs after the other tests:
-- admin a, member b on p-a, c staff on no project, g an outside client, k a deactivated engineer.
\set ON_ERROR_STOP on

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  execute 'set role authenticated';
end $$;

create or replace function pg_temp.expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAILED: %', label; end if;
end $$;

create or replace function pg_temp.on_team(pid text, uid text) returns boolean language sql as $$
  select exists (select 1 from public.project_members where project_id = pid and user_id = uid::uuid)
$$;

reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'assignee@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'watcher@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'gc@example.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'gone@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000a5', 'later@onediversified.com');
update public.profiles set data = data || '{"title":"Programmer"}' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000000a4';

-- Member b assigns a new issue to someone in the company who is not on p-a
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.issues (id, project_id, data) values ('i-as1', 'p-a', '{"seq":901,"title":"Assigned out","assigneeId":"00000000-0000-0000-0000-0000000000a1"}');
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000a1'), 'assignee does not join the project team');

-- The assignee opens and works that issue, and only that one
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.issues (id, project_id, data) values ('i-as3', 'p-a', '{"seq":903,"title":"Not theirs"}');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect((select count(*) from public.issues where id = 'i-as1') = 1, 'assignee opens the issue');
update public.issues set data = data || '{"status":"In Progress"}' where id = 'i-as1';
insert into public.issue_comments (id, data) values ('cm-as1', '{"issueId":"i-as1","body":"On it"}');
update public.issues set data = data || '{"status":"In Progress"}' where id = 'i-as3';
do $$ begin
  insert into public.issue_comments (id, data) values ('cm-as2', '{"issueId":"i-as3","body":"Not mine"}');
  raise exception 'FAILED: assignee posts on an issue that is not theirs';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  insert into public.issue_people (id, data) values ('ip-as9', '{"issueId":"i-as1","personId":"00000000-0000-0000-0000-0000000000a5","personKind":"user","role":"watcher"}');
  raise exception 'FAILED: assignee off the team changes the issue people';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  insert into public.project_members (id, project_id, user_id, data) values ('p-a|00000000-0000-0000-0000-0000000000a1', 'p-a', '00000000-0000-0000-0000-0000000000a1', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-0000000000a1","role":"de"}');
  raise exception 'FAILED: assignee off the team adds themself';
exception when insufficient_privilege then null;
end $$;
reset role;
select pg_temp.expect((select data ->> 'status' from public.issues where id = 'i-as1') = 'In Progress', 'assignee updates their issue');
select pg_temp.expect((select count(*) from public.issue_comments where id = 'cm-as1') = 1, 'assignee posts an update on their issue');
select pg_temp.expect((select data ->> 'status' from public.issues where id = 'i-as3') is distinct from 'In Progress', 'assignee cannot change another issue');

-- Reassigning to a client or a deactivated person brings no one in
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000a3"}' where id = 'i-as1';
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000a4"}' where id = 'i-as1';
update public.issues set data = data || '{"assigneeId":"not-a-uuid"}' where id = 'i-as1';
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000a3'), 'an outside client is not added');
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000a4'), 'a deactivated person is not added');

-- Adding someone to the issue's people does not bring them in either
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.issue_people (id, data) values ('ip-as1', '{"issueId":"i-as1","personId":"00000000-0000-0000-0000-0000000000a2","personKind":"user","role":"watcher"}');
insert into public.issue_people (id, data) values ('ip-as2', '{"issueId":"i-as1","personId":"ct-1","personKind":"contact","role":"consulted"}');
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000a2'), 'a watcher does not join the project team');

-- Someone who is not on the project cannot use an issue to get anyone in, themselves included
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
do $$ begin
  insert into public.issues (id, project_id, data) values ('i-as2', 'p-a', '{"seq":902,"title":"Sneak","assigneeId":"00000000-0000-0000-0000-0000000000a5"}');
exception when others then null;
end $$;
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000a5'), 'an outsider cannot assign their way in');

-- A client on the project cannot bring staff in either
insert into public.project_members (id, project_id, user_id, data) values ('p-a|00000000-0000-0000-0000-0000000000a3', 'p-a', '00000000-0000-0000-0000-0000000000a3', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-0000000000a3","role":"client"}');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000a5"}' where id = 'i-as1';
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000a5'), 'a client cannot bring someone onto the team');

\echo 'issue assignee tests passed'
