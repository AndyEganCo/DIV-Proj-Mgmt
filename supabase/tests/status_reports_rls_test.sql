-- Weekly status reports (status_reports migration). Staff see them, the team writes them, a
-- published report is frozen and stamped by the server.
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

reset role;
-- r1 PM on the team, r2 DE on the team, r3 viewer on the team, r4 staff off the team,
-- r5 deactivated team member, r6 outside client, r7 client on the team
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000007a1', 'sr.pm@onediversified.com'),
  ('00000000-0000-0000-0000-0000000007a2', 'sr.de@onediversified.com'),
  ('00000000-0000-0000-0000-0000000007a3', 'sr.viewer@onediversified.com'),
  ('00000000-0000-0000-0000-0000000007a4', 'sr.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000007a5', 'sr.gone@onediversified.com'),
  ('00000000-0000-0000-0000-0000000007b1', 'sr.owner@example.com'),
  ('00000000-0000-0000-0000-0000000007b2', 'sr.client@example.com');
update public.profiles set data = data || '{"name":"Pat Manager"}' where id = '00000000-0000-0000-0000-0000000007a1';

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values ('p-sr', '{"number":"HOWATLAN-0099200","name":"Status reports"}'), ('p-sr2', '{"number":"HOWATLAN-0099201","name":"Other"}');
insert into public.project_members (id, data) values
  ('p-sr:pm', '{"projectId":"p-sr","userId":"00000000-0000-0000-0000-0000000007a1","role":"pm"}'),
  ('p-sr:de', '{"projectId":"p-sr","userId":"00000000-0000-0000-0000-0000000007a2","role":"de"}'),
  ('p-sr:vw', '{"projectId":"p-sr","userId":"00000000-0000-0000-0000-0000000007a3","role":"viewer"}'),
  ('p-sr:gone', '{"projectId":"p-sr","userId":"00000000-0000-0000-0000-0000000007a5","role":"de"}'),
  ('p-sr:cl', '{"projectId":"p-sr","userId":"00000000-0000-0000-0000-0000000007b2","role":"client"}');
reset role;
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000007a5';

-- ---------- the PM starts a draft: the server stamps the author, ignores a faked publish stamp
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a1');
insert into public.status_reports (id, project_id, data) values ('sr-1', 'p-sr',
  '{"weekOf":"2026-12-14","status":"draft","createdById":"00000000-0000-0000-0000-0000000007a2","publishedById":"00000000-0000-0000-0000-0000000007a2","publishedAt":"2020-01-01T00:00:00.000Z","snapshot":{"x":1},"narrative":{"summary":"Racks set"},"health":{"overall":"On track"}}');
select pg_temp.expect((select data ->> 'createdById' from public.status_reports where id = 'sr-1') = '00000000-0000-0000-0000-0000000007a1', 'server stamps who started it');
select pg_temp.expect((select data -> 'publishedById' from public.status_reports where id = 'sr-1') = 'null'::jsonb, 'a draft has no publisher');
select pg_temp.expect((select data -> 'snapshot' from public.status_reports where id = 'sr-1') = 'null'::jsonb, 'a draft keeps no frozen data');
select pg_temp.expect((select data ->> 'projectId' from public.status_reports where id = 'sr-1') = 'p-sr', 'record project follows the column');
-- One open draft per project
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-dup', 'p-sr', '{"weekOf":"2026-12-14","status":"draft"}')$$, 'second draft on the project');
-- Bad rows
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-bad', 'p-sr2', '{"weekOf":"soon","status":"draft"}')$$, 'week is not a date');
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-bad', 'p-sr2', '{"weekOf":"2026-12-14","status":"sent"}')$$, 'unknown status');
reset role;

-- ---------- the DE edits the draft, cannot move it to another project
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a2');
update public.status_reports set data = data || '{"narrative":{"summary":"Racks set in FOH"}}' where id = 'sr-1';
select pg_temp.expect_fail($$update public.status_reports set project_id = 'p-sr2' where id = 'sr-1'$$, 'move a report to another project');
reset role;
select pg_temp.expect((select data #>> '{narrative,summary}' from public.status_reports where id = 'sr-1') = 'Racks set in FOH', 'team member edits a draft');
select pg_temp.expect((select data ->> 'createdById' from public.status_reports where id = 'sr-1') = '00000000-0000-0000-0000-0000000007a1', 'author survives an edit');

-- ---------- staff off the team: sees, changes nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a4');
select pg_temp.expect((select count(*) from public.status_reports where id = 'sr-1') = 1, 'staff sees a report on a project they are not on');
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-x', 'p-sr2', '{"weekOf":"2026-12-14","status":"draft"}')$$, 'staff off the team starts a report');
update public.status_reports set data = data || '{"weekOf":"2026-12-07"}' where id = 'sr-1';
delete from public.status_reports where id = 'sr-1';
reset role;
select pg_temp.expect((select data ->> 'weekOf' from public.status_reports where id = 'sr-1') = '2026-12-14', 'staff off the team cannot edit a report');
select pg_temp.expect((select count(*) from public.status_reports where id = 'sr-1') = 1, 'staff off the team cannot delete a report');

-- ---------- outsiders and deactivated people see nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000007b1');
select pg_temp.expect((select count(*) from public.status_reports) = 0, 'outside client sees no reports');
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-x', 'p-sr', '{"weekOf":"2026-12-14","status":"draft"}')$$, 'outside client starts a report');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a5');
select pg_temp.expect((select count(*) from public.status_reports) = 0, 'deactivated member sees no reports');
update public.status_reports set data = data || '{"weekOf":"2026-12-07"}' where id = 'sr-1';
reset role;
select pg_temp.expect((select data ->> 'weekOf' from public.status_reports where id = 'sr-1') = '2026-12-14', 'deactivated member cannot edit');
set role anon;
select pg_temp.expect_fail($$select count(*) from public.status_reports$$, 'signed out visitor reads reports');
reset role;

-- ---------- publishing: stamped by the server, frozen after, the team hears about it
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a1');
update public.status_reports set data = data || '{"status":"published","publishedById":"00000000-0000-0000-0000-0000000007a2","publishedAt":"2020-01-01T00:00:00.000Z","snapshot":{"asOf":"2026-12-15"}}' where id = 'sr-1';
reset role;
select pg_temp.expect((select published_by from public.status_reports where id = 'sr-1') = '00000000-0000-0000-0000-0000000007a1', 'server stamps the publisher');
select pg_temp.expect((select data ->> 'publishedById' from public.status_reports where id = 'sr-1') = '00000000-0000-0000-0000-0000000007a1', 'record names the real publisher');
select pg_temp.expect((select (data ->> 'publishedAt')::timestamptz > now() - interval '1 minute' from public.status_reports where id = 'sr-1'), 'publish time is the server time');
select pg_temp.expect((select data -> 'snapshot' ->> 'asOf' from public.status_reports where id = 'sr-1') = '2026-12-15', 'published report keeps its frozen data');
select pg_temp.expect((select count(*) from public.notifications where kind = 'status_report' and ref_id = 'sr-1' and user_id = '00000000-0000-0000-0000-0000000007a2') = 1, 'the DE hears the report went out');
select pg_temp.expect((select count(*) from public.notifications where kind = 'status_report' and ref_id = 'sr-1' and user_id = '00000000-0000-0000-0000-0000000007a1') = 0, 'the publisher is not told');
select pg_temp.expect((select count(*) from public.notifications where kind = 'status_report' and ref_id = 'sr-1' and user_id = '00000000-0000-0000-0000-0000000007a3') = 0, 'viewers are not told');
select pg_temp.expect((select count(*) from public.notifications where kind = 'status_report' and ref_id = 'sr-1' and user_id = '00000000-0000-0000-0000-0000000007a5') = 0, 'deactivated members are not told');
select pg_temp.expect((select link from public.notifications where kind = 'status_report' and ref_id = 'sr-1' limit 1) = '/projects/p-sr/status/sr-1', 'notice links to the report');

select pg_temp.as_user('00000000-0000-0000-0000-0000000007a1');
update public.status_reports set data = data || '{"narrative":{"summary":"Rewritten"}}' where id = 'sr-1';
update public.status_reports set data = data || '{"status":"draft"}' where id = 'sr-1';
-- An upsert over a published report is refused outright
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-1', 'p-sr', '{"weekOf":"2026-12-14","status":"draft"}') on conflict (id) do update set data = excluded.data$$, 'upsert over a published report');
delete from public.status_reports where id = 'sr-1';
-- A new draft can start once the last one went out
insert into public.status_reports (id, project_id, data) values ('sr-2', 'p-sr', '{"weekOf":"2026-12-21","status":"draft"}');
delete from public.status_reports where id = 'sr-2';
reset role;
select pg_temp.expect((select data #>> '{narrative,summary}' from public.status_reports where id = 'sr-1') = 'Racks set in FOH', 'team member cannot edit a published report');
select pg_temp.expect((select data ->> 'status' from public.status_reports where id = 'sr-1') = 'published', 'team member cannot reopen a published report');
select pg_temp.expect((select count(*) from public.status_reports where id = 'sr-1') = 1, 'nobody deletes a published report');
select pg_temp.expect((select count(*) from public.status_reports where id = 'sr-2') = 0, 'team member deletes a draft');

-- Even an admin cannot change a published report through the API
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.status_reports set data = data || '{"weekOf":"2026-12-07"}' where id = 'sr-1';
delete from public.status_reports where id = 'sr-1';
reset role;
select pg_temp.expect((select data ->> 'weekOf' from public.status_reports where id = 'sr-1') = '2026-12-14', 'admin cannot edit a published report');
select pg_temp.expect((select count(*) from public.status_reports where id = 'sr-1') = 1, 'admin cannot delete a published report');

-- ---------- a client on the team sees what went out, never a draft
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a1');
insert into public.status_reports (id, project_id, data) values ('sr-3', 'p-sr', '{"weekOf":"2026-12-21","status":"draft"}');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000007b2');
-- Since outside_portal, people outside Diversified read no table: a client sees reports only through the portal
select pg_temp.expect((select count(*) from public.status_reports where id = 'sr-1') = 0, 'client on the team reads no reports table');
select pg_temp.expect((select count(*) from public.status_reports where id = 'sr-3') = 0, 'client on the team does not see a draft');
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-x', 'p-sr2', '{"weekOf":"2026-12-14","status":"draft"}')$$, 'client starts a report on another project');
update public.status_reports set data = data || '{"weekOf":"2026-12-28"}' where id = 'sr-3';
select pg_temp.expect_fail($$insert into public.status_reports (id, project_id, data) values ('sr-x', 'p-sr', '{"weekOf":"2026-12-28","status":"published"}')$$, 'client on the team publishes a report');
reset role;
select pg_temp.expect((select data ->> 'weekOf' from public.status_reports where id = 'sr-3') = '2026-12-21', 'client on the team cannot edit a draft');

-- Status report activity rows carry their project and follow the project's rules
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a1');
insert into public.activity (id, project_id, data) values ('a-sr1', 'p-sr', '{"entity":"statusReport","entityId":"sr-1","action":"published"}');
reset role;
select pg_temp.expect((select project_id from public.activity where id = 'a-sr1') = 'p-sr', 'report history keeps its project');
select pg_temp.as_user('00000000-0000-0000-0000-0000000007a4');
select pg_temp.expect_fail($$insert into public.activity (id, project_id, data) values ('a-sr2', 'p-sr', '{"entity":"statusReport","entityId":"sr-1","action":"published"}')$$, 'staff off the team writes report history');
select pg_temp.expect((select count(*) from public.activity where id = 'a-sr1') = 1, 'staff sees report history');
reset role;
