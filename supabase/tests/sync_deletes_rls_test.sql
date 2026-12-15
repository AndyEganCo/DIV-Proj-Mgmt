-- The delete log the app's refresh reads (sync_deletes migration): triggers write it, staff read
-- it, nobody writes it from the browser, outsiders read nothing.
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
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005d1', 'sync.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000005d2', 'sync.client@example.com');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values ('p-sync', '{"number":"HOWATLAN-0098765","name":"Sync"}');
insert into public.locations (id, project_id, data) values ('loc-sync', 'p-sync', '{"projectId":"p-sync","name":"FOH"}');
delete from public.locations where id = 'loc-sync';
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000005d1');
select pg_temp.expect((select count(*) from public.sync_deletes where table_name = 'locations' and row_id = 'loc-sync') = 1, 'a delete is logged and staff read it');
select pg_temp.expect_fail($$insert into public.sync_deletes (table_name, row_id) values ('issues', 'x')$$, 'staff cannot write the log');
select pg_temp.expect_fail($$delete from public.sync_deletes$$, 'staff cannot clear the log');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000005d2');
select pg_temp.expect((select count(*) from public.sync_deletes) = 0, 'outsiders read nothing of the log');
reset role;

-- A task soft deleted is logged like a delete
insert into public.issues (id, project_id, data) values ('iss-sync', 'p-sync', '{"projectId":"p-sync","title":"Rack power"}');
update public.issues set deleted_at = now() where id = 'iss-sync';
select pg_temp.expect((select count(*) from public.sync_deletes where table_name = 'issues' and row_id = 'iss-sync') = 1, 'soft delete is logged');

-- Old entries are dropped
update public.sync_deletes set deleted_at = now() - interval '8 days' where row_id = 'loc-sync';
insert into public.locations (id, project_id, data) values ('loc-sync2', 'p-sync', '{"projectId":"p-sync","name":"Stage"}');
delete from public.locations where id = 'loc-sync2';
select pg_temp.expect((select count(*) from public.sync_deletes where row_id = 'loc-sync') = 0, 'entries older than 7 days are pruned');

select 'sync deletes RLS tests passed';
