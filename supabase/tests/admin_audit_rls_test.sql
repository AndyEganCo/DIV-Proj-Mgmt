-- Admin area checks. Runs after the other RLS tests (a is admin, b a member, f an engineer).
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

-- ---------- earlier admin changes are logged, with who made them
select pg_temp.expect((select count(*) from public.admin_audit where table_name = 'teams' and action = 'insert') >= 1, 'team added is logged');
select pg_temp.expect((select count(*) from public.admin_audit where table_name = 'project_members') >= 1, 'project team change is logged');
select pg_temp.expect((select count(*) from public.admin_audit where table_name = 'time_off' and new_row ->> 'user_id' is not null) = 0, 'personal time off is not logged');

-- ---------- admin makes someone an admin and back; the log names the admin
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.profiles set app_role = 'admin' where id = '00000000-0000-0000-0000-00000000000f';
select pg_temp.expect((select app_role from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 'admin', 'admin makes an admin');
select pg_temp.expect((select actor_id from public.admin_audit where table_name = 'profiles' and row_id = '00000000-0000-0000-0000-00000000000f' order by id desc limit 1) = '00000000-0000-0000-0000-00000000000a', 'log names the admin');
select pg_temp.expect((select count(*) from public.admin_audit) > 0, 'admin reads the log');
select pg_temp.expect_fail($$update public.profiles set app_role = 'member' where id = '00000000-0000-0000-0000-00000000000a'$$, 'admin changes their own role');
select pg_temp.expect_fail($$insert into public.admin_audit (table_name, row_id, action) values ('profiles', 'x', 'update')$$, 'admin writes the log');
select pg_temp.expect_fail($$update public.admin_audit set table_name = 'x'$$, 'admin changes the log');
select pg_temp.expect_fail($$delete from public.admin_audit$$, 'admin deletes the log');
reset role;
select pg_temp.expect((select count(*) from public.admin_audit where table_name = 'x') = 0, 'admin cannot change the log');
select pg_temp.expect((select count(*) from public.admin_audit) > 0, 'admin cannot delete the log');

-- The new admin can demote the first one, but not themselves
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_fail($$update public.profiles set app_role = 'member' where id = '00000000-0000-0000-0000-00000000000f'$$, 'new admin demotes themself');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.profiles set app_role = 'member' where id = '00000000-0000-0000-0000-00000000000f';
reset role;
select pg_temp.expect((select app_role from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 'member', 'admin removes an admin');

-- ---------- members and engineers see nothing in the log and cannot write it
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect((select count(*) from public.admin_audit) = 0, 'member reads no log');
select pg_temp.expect_fail($$insert into public.admin_audit (table_name, row_id, action) values ('profiles', 'x', 'update')$$, 'member writes the log');
select pg_temp.expect_fail($$update public.profiles set app_role = 'admin' where id = '00000000-0000-0000-0000-00000000000b'$$, 'member makes themself admin');
reset role;
select pg_temp.expect((select app_role from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'member', 'member still cannot make themself admin');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect((select count(*) from public.admin_audit) = 0, 'former admin reads no log');
reset role;

select 'All admin RLS checks passed' as result;
