-- Client and contractor portal (outside_portal). People outside Diversified read no table at all;
-- the portal functions give them client safe views of the projects they were invited to.
-- Runs after the other tests: a admin.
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
-- Rows the signed in person can read in every public table and in storage
create or replace function pg_temp.rows_seen() returns bigint language plpgsql as $$
declare t text; n bigint; total bigint := 0;
begin
  for t in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'public' and c.relkind = 'r' and c.relname <> 'profiles'
  loop
    execute format('select count(*) from public.%I', t) into n;
    total := total + n;
  end loop;
  select count(*) into n from storage.objects;
  return total + n;
end $$;
grant execute on function pg_temp.rows_seen() to authenticated;

-- s1 PM on the team, s2 staff on no team, v1 staff viewer on the team, cl client invited to p-op,
-- cl2 client invited only to p-op2, co contractor (Ridgeline) on p-op, co2 contractor (Other Co) on
-- p-op, rnd an outside account with no portal access, gone a deactivated client
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000008a1', 'op.pm@onediversified.com'),
  ('00000000-0000-0000-0000-0000000008a2', 'op.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000008a3', 'op.viewer@onediversified.com'),
  ('00000000-0000-0000-0000-0000000008b1', 'owner.op@example.com'),
  ('00000000-0000-0000-0000-0000000008b2', 'owner.other@example.com'),
  ('00000000-0000-0000-0000-0000000008c1', 'sparky@ridgeline.example.com'),
  ('00000000-0000-0000-0000-0000000008c2', 'gc@otherco.example.com'),
  ('00000000-0000-0000-0000-0000000008d1', 'random@example.com'),
  ('00000000-0000-0000-0000-0000000008d2', 'gone@example.com');
update public.profiles set data = data || '{"name":"Pat Moore","title":"Project Manager"}' where id = '00000000-0000-0000-0000-0000000008a1';
update public.profiles set data = data || '{"name":"Olive Owner"}' where id = '00000000-0000-0000-0000-0000000008b1';
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000008d2';

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values
  ('p-op', '{"number":"HOWATLAN-0099300","name":"Portal church","siteAddress":"1 Main St","pmId":"00000000-0000-0000-0000-0000000008a1","d365":{"contractId":"SECRET-1"}}'),
  ('p-op2', '{"number":"HOWATLAN-0099301","name":"Other church"}');
insert into public.project_members (id, data) values
  ('p-op:pm', '{"projectId":"p-op","userId":"00000000-0000-0000-0000-0000000008a1","role":"pm"}'),
  ('p-op:v', '{"projectId":"p-op","userId":"00000000-0000-0000-0000-0000000008a3","role":"viewer"}');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000008a1');
insert into public.issues (id, project_id, data) values
  ('i-op1', 'p-op', '{"seq":1,"title":"Shared with client","clientVisible":true,"status":"Open"}'),
  ('i-op2', 'p-op', '{"seq":2,"title":"Internal only","clientVisible":false,"status":"Open"}'),
  ('i-op3', 'p-op', '{"seq":3,"title":"Ridgeline pull","assigneeId":"00000000-0000-0000-0000-0000000008c1","status":"Open"}');
insert into public.issue_comments (id, data) values
  ('c-op1', '{"issueId":"i-op1","body":"Shared update","clientVisible":true}'),
  ('c-op2', '{"issueId":"i-op1","body":"Internal note about cost"}');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.issues (id, project_id, data) values ('i-op4', 'p-op2', '{"seq":1,"title":"Other project shared","clientVisible":true,"status":"Open"}');
reset role;

-- Access is given by the portal-access function with the service role: here, as the owner
insert into public.portal_members (id, project_id, user_id, audience, data, created_by) values
  ('p-op|00000000-0000-0000-0000-0000000008b1', 'p-op', '00000000-0000-0000-0000-0000000008b1', 'client', '{"company":"Portal church"}', '00000000-0000-0000-0000-0000000008a1'),
  ('p-op2|00000000-0000-0000-0000-0000000008b2', 'p-op2', '00000000-0000-0000-0000-0000000008b2', 'client', '{"company":"Other church"}', '00000000-0000-0000-0000-00000000000a'),
  ('p-op|00000000-0000-0000-0000-0000000008c1', 'p-op', '00000000-0000-0000-0000-0000000008c1', 'contractor', '{"company":"Ridgeline Electric"}', '00000000-0000-0000-0000-0000000008a1'),
  ('p-op|00000000-0000-0000-0000-0000000008c2', 'p-op', '00000000-0000-0000-0000-0000000008c2', 'contractor', '{"company":"Other Co"}', '00000000-0000-0000-0000-0000000008a1'),
  ('p-op|00000000-0000-0000-0000-0000000008d2', 'p-op', '00000000-0000-0000-0000-0000000008d2', 'client', '{}', '00000000-0000-0000-0000-0000000008a1');
select pg_temp.expect_fail($$insert into public.portal_members (id, project_id, user_id, audience) values ('x|00000000-0000-0000-0000-0000000008b1', 'p-op', '00000000-0000-0000-0000-0000000008b1', 'client')$$, 'id must be project and person');
select pg_temp.expect((select count(*) from public.admin_audit where table_name = 'portal_members') >= 5, 'portal access changes are audited');

-- ---------- notification kinds: ours added, every other kind kept
select pg_temp.expect((select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check') like '%portal_message%', 'portal_message kind');
select pg_temp.expect((select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check') like '%booking_changed%', 'other kinds kept');
select pg_temp.expect((select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check') like '%move_declined%', 'other kinds kept 2');

-- ---------- every table is staff only
select pg_temp.expect(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'profiles'
    and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
                    and p.policyname = 'staff_only' and p.permissive = 'RESTRICTIVE')
), 'every public table has a restrictive staff_only policy');
select pg_temp.expect(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'staff_or_self' and permissive = 'RESTRICTIVE'), 'profiles are staff or self');
select pg_temp.expect(exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'staff_only' and permissive = 'RESTRICTIVE'), 'storage is staff only');

-- ---------- outsiders read nothing from any table
select pg_temp.as_user('00000000-0000-0000-0000-0000000008b1');
select pg_temp.expect(pg_temp.rows_seen() = 0, 'client reads no row of any table');
select pg_temp.expect((select count(*) from public.profiles) = 1, 'client reads only their own profile');
update public.profiles set data = data || '{"name":"Olive O. Owner"}' where id = '00000000-0000-0000-0000-0000000008b1';
select pg_temp.expect((select data ->> 'name' from public.profiles) = 'Olive O. Owner', 'client renames themself');
select pg_temp.expect_fail($$insert into public.portal_members (id, project_id, user_id, audience) values ('p-op2|00000000-0000-0000-0000-0000000008b1', 'p-op2', '00000000-0000-0000-0000-0000000008b1', 'client')$$, 'client gives themself access');
select pg_temp.expect_fail($$insert into public.portal_messages (project_id, author_id, body) values ('p-op', '00000000-0000-0000-0000-0000000008b1', 'hi')$$, 'client writes the table directly');
select pg_temp.expect_fail($$insert into public.contacts (id, data) values ('ct-op', '{"name":"x"}')$$, 'client adds a contact');
select pg_temp.expect_fail($$insert into public.issues (id, project_id, data) values ('i-opx', 'p-op', '{"seq":9,"title":"x"}')$$, 'client adds an issue directly');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000008b1/me.jpg')$$, 'client uploads a file');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000008d1');
select pg_temp.expect(pg_temp.rows_seen() = 0, 'outside account with no access reads nothing');
select pg_temp.expect((select (public.portal_me() ->> 'portal')::boolean) = false, 'no access: no portal');
select pg_temp.expect(jsonb_array_length(public.portal_projects()) = 0, 'no access: no projects');
select pg_temp.expect_fail($$select public.portal_project('p-op')$$, 'no access: project refused');
select pg_temp.expect_fail($$select public.portal_messages_for('p-op')$$, 'no access: messages refused');
select pg_temp.expect_fail($$select public.portal_send_message('p-op', 'hello')$$, 'no access: cannot write');
reset role;

-- ---------- a client sees their project, client safe
select pg_temp.as_user('00000000-0000-0000-0000-0000000008b1');
select pg_temp.expect((public.portal_me() ->> 'portal')::boolean and not (public.portal_me() ->> 'staff')::boolean, 'client is portal, not staff');
select pg_temp.expect(jsonb_array_length(public.portal_projects()) = 1, 'client sees one project');
select pg_temp.expect(public.portal_projects() -> 0 ->> 'id' = 'p-op', 'client sees their project');
select pg_temp.expect((public.portal_projects() -> 0 ->> 'openItems')::int = 1, 'client counts shared open items');
select pg_temp.expect_fail($$select public.portal_project('p-op2')$$, 'client opens another project');
select pg_temp.expect_fail($$select public.portal_messages_for('p-op2')$$, 'client reads another project messages');
select pg_temp.expect_fail($$select public.portal_access('p-op')$$, 'client reads the access list');
select pg_temp.expect(not public.portal_can_manage('p-op'), 'client cannot manage access');
create temp table cv as select public.portal_project('p-op') j;
select pg_temp.expect((select jsonb_array_length(j -> 'items') from cv) = 1, 'client sees only client visible items');
select pg_temp.expect((select j -> 'items' -> 0 ->> 'id' from cv) = 'i-op1', 'the shared item');
select pg_temp.expect((select j -> 'items' -> 0 ->> 'number' from cv) = 'T-0001', 'item number');
select pg_temp.expect((select jsonb_array_length(j -> 'items' -> 0 -> 'updates') from cv) = 1, 'only shared updates');
select pg_temp.expect((select j::text not like '%Internal note%' and j::text not like '%Internal only%' from cv), 'no internal notes or items');
select pg_temp.expect((select j::text not like '%SECRET-1%' from cv), 'no D365 details');
select pg_temp.expect((select jsonb_array_length(j -> 'team') from cv) = 1, 'team lists staff, not viewers or outsiders');
select pg_temp.expect((select (j -> 'team' -> 0 ->> 'pm')::boolean and j -> 'team' -> 0 ->> 'email' = 'op.pm@onediversified.com' from cv), 'PM with work email');
select pg_temp.expect((select jsonb_array_length(j -> 'people') from cv) = 3, 'a client sees everyone active on the outside');
select pg_temp.expect((select j::text not like '%example.com%' from cv), 'no outside emails');
select pg_temp.expect(jsonb_array_length(public.portal_send_message('p-op', '  Can we move the walk through to Friday?  ')) = 1, 'client writes a message');
select pg_temp.expect((public.portal_messages_for('p-op') -> 0 ->> 'body') = 'Can we move the walk through to Friday?', 'message trimmed');
select pg_temp.expect((public.portal_messages_for('p-op') -> 0 ->> 'mine')::boolean, 'own message is mine');
select pg_temp.expect_fail($$select public.portal_send_message('p-op', '   ')$$, 'empty message');
select pg_temp.expect_fail($$select public.portal_send_message('p-op', repeat('x', 4001))$$, 'too long a message');
select pg_temp.expect_fail($$select public.portal_send_message('p-op2', 'hello')$$, 'client writes on another project');
reset role;
select pg_temp.expect((select count(*) from public.notifications where kind = 'portal_message' and user_id = '00000000-0000-0000-0000-0000000008a1') = 1, 'PM gets a notice');
select pg_temp.expect((select count(*) from public.notifications where kind = 'portal_message' and user_id = '00000000-0000-0000-0000-0000000008a3') = 0, 'viewer gets no notice');
select pg_temp.expect((select count(*) from public.notifications where kind = 'portal_message' and user_id = '00000000-0000-0000-0000-0000000008b1') = 0, 'the writer gets no notice');

-- ---------- a contractor sees only what is assigned to them, and their own company
select pg_temp.as_user('00000000-0000-0000-0000-0000000008c1');
select pg_temp.expect(pg_temp.rows_seen() = 0, 'contractor reads no row of any table');
create temp table co as select public.portal_project('p-op') j;
select pg_temp.expect((select j ->> 'audience' from co) = 'contractor', 'contractor side');
select pg_temp.expect((select jsonb_array_length(j -> 'items') from co) = 1 and (select j -> 'items' -> 0 ->> 'id' from co) = 'i-op3', 'contractor sees only their item');
select pg_temp.expect((select jsonb_array_length(j -> 'people') from co) = 1, 'contractor sees only their own company');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000008c2');
select pg_temp.expect((select jsonb_array_length(public.portal_project('p-op') -> 'items')) = 0, 'other contractor sees no items');
reset role;

-- ---------- deactivated outsider: nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000008d2');
select pg_temp.expect(jsonb_array_length(public.portal_projects()) = 0, 'deactivated client sees no projects');
select pg_temp.expect_fail($$select public.portal_project('p-op')$$, 'deactivated client opens a project');
reset role;

-- ---------- staff
select pg_temp.as_user('00000000-0000-0000-0000-0000000008a1');
select pg_temp.expect(public.portal_can_manage('p-op'), 'PM manages access');
select pg_temp.expect(jsonb_array_length(public.portal_access('p-op')) = 4, 'PM sees who has access');
select pg_temp.expect((select count(*) from public.portal_members where project_id = 'p-op') = 4, 'PM reads portal members');
select pg_temp.expect_fail($$select public.portal_project('p-op')$$, 'staff do not use the outside view');
select pg_temp.expect(jsonb_array_length(public.portal_send_message('p-op', 'Friday works.')) = 2, 'PM answers');
select pg_temp.expect_fail($$insert into public.portal_members (id, project_id, user_id, audience) values ('p-op|00000000-0000-0000-0000-0000000008d1', 'p-op', '00000000-0000-0000-0000-0000000008d1', 'client')$$, 'staff add access only through the function');
select pg_temp.expect_fail($$delete from public.portal_messages$$, 'staff cannot delete messages');
reset role;
select pg_temp.expect((select count(*) from public.portal_messages) = 2, 'messages kept');
select pg_temp.as_user('00000000-0000-0000-0000-0000000008a2');
select pg_temp.expect(not public.portal_can_manage('p-op'), 'staff off the team cannot manage access');
select pg_temp.expect(jsonb_array_length(public.portal_messages_for('p-op')) = 2, 'staff off the team read the conversation');
select pg_temp.expect_fail($$select public.portal_send_message('p-op', 'hi')$$, 'staff off the team cannot write');
reset role;

-- ---------- anon gets nothing
set role anon;
select pg_temp.expect_fail($$select public.portal_me()$$, 'anon portal_me');
select pg_temp.expect_fail($$select public.portal_projects()$$, 'anon projects');
select pg_temp.expect_fail($$select public.portal_project('p-op')$$, 'anon project');
reset role;

select 'All outside portal RLS checks passed' as result;
