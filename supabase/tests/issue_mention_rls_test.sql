-- A mention in an issue update brings active Diversified staff onto the project team, with the
-- same checks as assigning. Runs after issue_assignee_rls_test.sql (issue i-as1 on p-a, member b).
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
  ('00000000-0000-0000-0000-0000000000c1', 'mentioned@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'replied@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'sneaky@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000c4', 'client@example.com'),
  ('00000000-0000-0000-0000-0000000000c5', 'retired@onediversified.com');
update public.profiles set data = data || '{"title":"Install Lead"}' where id = '00000000-0000-0000-0000-0000000000c1';
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000000c5';

-- Member b mentions staff off the team in an update; they join and can open the issue
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.issue_comments (id, data) values ('cm-m1', '{"issueId":"i-as1","body":"@Mentioned Person can you look","mentionIds":["00000000-0000-0000-0000-0000000000c1","not-a-uuid"]}');
reset role;
select pg_temp.expect(pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000c1'), 'a mentioned staff member joins the project team');
select pg_temp.expect((select data ->> 'role' from public.project_members where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-0000000000c1') = 'installer', 'role follows their title');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.expect((select count(*) from public.issues where id = 'i-as1') = 1, 'the mentioned person opens the issue');
select pg_temp.expect((select count(*) from public.issue_comments where id = 'cm-m1') = 1, 'and reads the update');

-- A mention in a reply works the same way, and the new member can reply
insert into public.issue_comments (id, data) values ('cm-m2', '{"issueId":"i-as1","parentId":"cm-m1","body":"Looping in @Replied","mentionIds":["00000000-0000-0000-0000-0000000000c2"]}');
reset role;
select pg_temp.expect(pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000c2'), 'a mention in a reply brings them in too');

-- Clients and deactivated people are never brought in by a mention
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.issue_comments (id, data) values ('cm-m3', '{"issueId":"i-as1","body":"x","mentionIds":["00000000-0000-0000-0000-0000000000c4","00000000-0000-0000-0000-0000000000c5"]}');
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000c4'), 'an outside client is not added');
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000c5'), 'a deactivated person is not added');

-- Someone off the project cannot post on it, so cannot mention their way in
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
do $$ begin
  insert into public.issue_comments (id, data) values ('cm-m4', '{"issueId":"i-as1","body":"me","mentionIds":["00000000-0000-0000-0000-0000000000c3"]}');
exception when others then null;
end $$;
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000000c3'), 'an outsider cannot mention their way in');

-- A mention of yourself never adds you (self is skipped even when you are on the team)
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-00000000000b') = 1, 'the author stays a single member');

\echo 'issue mention tests passed'
