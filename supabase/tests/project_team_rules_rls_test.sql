-- Project team rules (project_team_rules, Andy Dec 15): the team, admins and leads manage a
-- project's team from the project page; staff only, staff roles only. Runs after the other tests:
-- a admin, b member of p-a.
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
create or replace function pg_temp.on_team(pid text, uid text) returns boolean language sql as $$
  select exists (select 1 from public.project_members where project_id = pid and user_id = uid::uuid)
$$;

reset role;
-- t1 staff to add, t2 staff off every team, t3 an outside client, t4 deactivated staff
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000009c1', 'tr.add@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009c2', 'tr.off@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009c3', 'tr.client@example.com'),
  ('00000000-0000-0000-0000-0000000009c4', 'tr.gone@onediversified.com');
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000009c4';

-- Member b (on the p-a team) adds staff, sets roles and the EOR mark, and removes them
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.project_members (id, project_id, user_id, data) values ('p-a|00000000-0000-0000-0000-0000000009c1', 'p-a', '00000000-0000-0000-0000-0000000009c1', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-0000000009c1","role":"pc"}');
update public.project_members set data = data || '{"role":"de","eor":true}' where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-0000000009c1';
reset role;
select pg_temp.expect((select data ->> 'role' from public.project_members where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-0000000009c1') = 'de', 'team member adds staff and changes their role');
select pg_temp.expect((select (data ->> 'eor')::boolean from public.project_members where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-0000000009c1'), 'team member marks the EOR');
select pg_temp.expect((select count(*) from public.admin_audit where table_name = 'project_members' and row_id = 'p-a|00000000-0000-0000-0000-0000000009c1') >= 2, 'team changes by members are audited');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_fail($$insert into public.project_members (id, project_id, user_id, data) values ('p-a|00000000-0000-0000-0000-0000000009c3', 'p-a', '00000000-0000-0000-0000-0000000009c3', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-0000000009c3","role":"viewer"}')$$, 'team member adds an outside person');
select pg_temp.expect_fail($$insert into public.project_members (id, project_id, user_id, data) values ('p-a|00000000-0000-0000-0000-0000000009c4', 'p-a', '00000000-0000-0000-0000-0000000009c4', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-0000000009c4","role":"de"}')$$, 'team member adds a deactivated person');
select pg_temp.expect_fail($$insert into public.project_members (id, project_id, user_id, data) values ('p-a|00000000-0000-0000-0000-0000000009c2', 'p-a', '00000000-0000-0000-0000-0000000009c2', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-0000000009c2","role":"client"}')$$, 'team member gives a client role');
select pg_temp.expect_fail($$update public.project_members set data = data || '{"role":"contractor"}' where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-0000000009c1'$$, 'team member changes a role to contractor');
delete from public.project_members where project_id = 'p-a' and user_id = '00000000-0000-0000-0000-0000000009c1';
reset role;
select pg_temp.expect(not pg_temp.on_team('p-a', '00000000-0000-0000-0000-0000000009c1'), 'team member removes someone');

-- Staff off the team cannot change it, even to add themselves
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c2');
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-a') >= 1, 'staff off the team can see the team');
select pg_temp.expect_fail($$insert into public.project_members (id, project_id, user_id, data) values ('p-a|00000000-0000-0000-0000-0000000009c2', 'p-a', '00000000-0000-0000-0000-0000000009c2', '{"projectId":"p-a","userId":"00000000-0000-0000-0000-0000000009c2","role":"pm"}')$$, 'staff off the team adds themself');
update public.project_members set data = data || '{"role":"viewer"}' where project_id = 'p-a';
delete from public.project_members where project_id = 'p-a';
reset role;
select pg_temp.expect(pg_temp.on_team('p-a', '00000000-0000-0000-0000-00000000000b'), 'staff off the team cannot remove anyone');
select pg_temp.expect((select count(*) from public.project_members where project_id = 'p-a' and data ->> 'role' = 'viewer' and user_id = '00000000-0000-0000-0000-00000000000b') = 0, 'staff off the team cannot change roles');

-- Nothing adds people on its own any more
select pg_temp.expect(not exists (select 1 from pg_trigger where tgname in ('z_booking_member', 'z_booking_member_moved', 'z_issue_assignee_member', 'z_issue_assignee_member_changed', 'z_issue_people_member', 'y_comment_mention_members')), 'auto add triggers are gone');

-- Issue emails can reach staff who are not on the team; never an outsider off the team
insert into public.email_allowed (user_id) values ('00000000-0000-0000-0000-0000000009c2'), ('00000000-0000-0000-0000-0000000009c3') on conflict do nothing;
select pg_temp.expect(private.email_can_receive('00000000-0000-0000-0000-0000000009c2', 'p-a'), 'staff off the team can get an issue email');
select pg_temp.expect(not private.email_can_receive('00000000-0000-0000-0000-0000000009c3', 'p-a'), 'an outsider off the team gets no issue email');

\echo 'project team rules tests passed'
