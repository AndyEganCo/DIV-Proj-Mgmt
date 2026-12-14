-- Deactivated people get nothing, even with a token that still works. Runs after the other tests
-- (a admin, b member on p-a with issue i-a1).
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

-- ---------- before: b sees their project
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect((select count(*) from public.projects) > 0, 'active member sees projects');
reset role;

-- ---------- b cannot deactivate or reactivate themself
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-00000000000b'$$, 'member sets their own deactivated flag');
reset role;

-- ---------- admin deactivates b (the Edge Function does this with the service role)
update public.profiles set data = data || '{"deactivated":true,"signInOff":true}' where id = '00000000-0000-0000-0000-00000000000b';

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect((select count(*) from public.projects) = 0, 'deactivated sees no projects');
select pg_temp.expect((select count(*) from public.issues) = 0, 'deactivated sees no issues');
select pg_temp.expect((select count(*) from public.profiles) = 0, 'deactivated sees no people');
select pg_temp.expect((select count(*) from public.contacts) = 0, 'deactivated sees no contacts');
select pg_temp.expect((select count(*) from public.organizations) = 0, 'deactivated sees no clients');
select pg_temp.expect((select count(*) from public.notification_prefs) = 0, 'deactivated sees no own settings');
select pg_temp.expect((select count(*) from storage.objects) = 0, 'deactivated sees no files');
select pg_temp.expect_fail($$insert into public.issues (id, project_id, data) values ('i-x9', 'p-a', '{"title":"x"}')$$, 'deactivated adds an issue');
select pg_temp.expect_fail($$insert into public.contacts (id, data) values ('c-x9', '{"name":"x"}')$$, 'deactivated adds a contact');
update public.profiles set data = data - 'deactivated' where id = '00000000-0000-0000-0000-00000000000b';
reset role;
select pg_temp.expect((select data ->> 'deactivated' from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'true', 'deactivated cannot reactivate themself');

-- History stays, and the admin still sees their name
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.issues where project_id = 'p-a') > 0, 'admin still sees the project issues');
select pg_temp.expect((select data ->> 'deactivated' from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'true', 'admin sees who is deactivated');
reset role;

-- A deactivated admin is no admin
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-00000000000f';
update public.profiles set app_role = 'admin' where id = '00000000-0000-0000-0000-00000000000f';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect((select count(*) from public.admin_audit) = 0, 'deactivated admin reads no log');
select pg_temp.expect((select count(*) from public.teams) = 0, 'deactivated admin sees no teams');
select pg_temp.expect_fail($$insert into public.teams (id, data) values ('t-x9', '{"name":"X"}')$$, 'deactivated admin adds a team');
reset role;
update public.profiles set app_role = 'member', data = data - 'deactivated' where id = '00000000-0000-0000-0000-00000000000f';

-- ---------- reactivated: b is back
update public.profiles set data = data - 'deactivated' where id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect((select count(*) from public.projects) > 0, 'reactivated member sees projects again');
reset role;

-- ---------- email allowlist changes are logged
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.email_allowed (user_id) values ('00000000-0000-0000-0000-00000000000b');
delete from public.email_allowed where user_id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.expect((select count(*) from public.admin_audit where table_name = 'email_allowed' and row_id = '00000000-0000-0000-0000-00000000000b') = 2, 'email allowlist changes are logged');
reset role;

select 'All deactivate RLS checks passed' as result;
