-- The private Realtime channel "schedule" (live_schedule_channel): only active Diversified staff
-- may join it. Realtime checks by reading or writing realtime.messages as the person, with
-- realtime.topic set to the channel's topic.
\set ON_ERROR_STOP on

create or replace function pg_temp.as_user(uid text, topic text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  perform set_config('realtime.topic', topic, false);
  execute 'set role authenticated';
end $$;
create or replace function pg_temp.expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAILED: %', label; end if;
end $$;
create or replace function pg_temp.can_write(ext text) returns boolean language plpgsql as $$
begin
  insert into realtime.messages (topic, extension, payload) values (realtime.topic(), ext, '{}');
  return true;
exception when others then
  return false;
end $$;

-- l1 staff, l2 deactivated staff, l3 a client, l4 an address that only looks like Diversified
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000711', 'live.staff@onediversified.com'),
  ('00000000-0000-0000-0000-000000000712', 'live.gone@onediversified.com'),
  ('00000000-0000-0000-0000-000000000721', 'live.client@example.com'),
  ('00000000-0000-0000-0000-000000000722', 'live@onediversified.com.example.com');
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-000000000712';

-- Rows like the ones Realtime writes and rolls back when it checks access. Realtime decides by the
-- topic being joined (realtime.topic()), as these policies do
insert into realtime.messages (topic, extension, payload) values ('schedule', 'presence', '{}'), ('schedule', 'broadcast', '{}'), ('schedule', 'postgres_changes', '{}');

-- Staff: read and write presence and broadcast on "schedule", nothing else
select pg_temp.as_user('00000000-0000-0000-0000-000000000711', 'schedule');
select pg_temp.expect((select count(*) from realtime.messages) = 2, 'staff see schedule presence and broadcast only');
select pg_temp.expect(pg_temp.can_write('presence'), 'staff show themselves on the schedule');
select pg_temp.expect(pg_temp.can_write('broadcast'), 'staff send a schedule nudge');
select pg_temp.expect(not pg_temp.can_write('postgres_changes'), 'staff cannot use other extensions');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000711', 'other');
select pg_temp.expect((select count(*) from realtime.messages) = 0, 'staff cannot join another topic');
select pg_temp.expect(not pg_temp.can_write('broadcast'), 'staff cannot send on another topic');
reset role;

-- Deactivated staff, clients and look alike addresses: nothing
select pg_temp.as_user('00000000-0000-0000-0000-000000000712', 'schedule');
select pg_temp.expect((select count(*) from realtime.messages) = 0, 'deactivated staff cannot join');
select pg_temp.expect(not pg_temp.can_write('presence'), 'deactivated staff cannot show themselves');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000721', 'schedule');
select pg_temp.expect((select count(*) from realtime.messages) = 0, 'clients cannot join');
select pg_temp.expect(not pg_temp.can_write('broadcast'), 'clients cannot send');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000722', 'schedule');
select pg_temp.expect((select count(*) from realtime.messages) = 0, 'look alike addresses cannot join');
reset role;

-- Not signed in: nothing
set role anon;
select pg_temp.expect((select count(*) from realtime.messages) = 0, 'anon cannot join');
reset role;

delete from realtime.messages;
select 'live_schedule_rls_test passed';
