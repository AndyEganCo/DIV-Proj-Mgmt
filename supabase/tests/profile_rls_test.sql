-- Profile page tests. Runs after schedule_rls_test.sql (a admin, d director, f engineer on
-- team t-1, 9 an outside client). Any failed check raises and stops.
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

-- ---------- a person edits their own name, phone, photo and holiday calendar
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
update public.profiles set data = data || '{"name":"Frank Engineer","phone":"555 0100","holidaySet":"IN","photoPath":"00000000-0000-0000-0000-00000000000f/p1.jpg"}'
  where id = '00000000-0000-0000-0000-00000000000f';
reset role;
select pg_temp.expect((select data ->> 'name' from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 'Frank Engineer', 'own name');
select pg_temp.expect((select data ->> 'phone' from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = '555 0100', 'own phone');
select pg_temp.expect((select data ->> 'holidaySet' from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 'IN', 'own holiday calendar');

-- ---------- but nothing that carries rights, and nobody else's profile
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"title":"Vice President"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own title');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"teamId":"t-2"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own team');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"departmentId":"lk-department-1"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own department');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"divisionId":"lk-division-1"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own division');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"signInOff":false}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own sign in');
select pg_temp.expect_fail($$update public.profiles set data = data - 'title' where id = '00000000-0000-0000-0000-00000000000f'$$, 'remove own title');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"region":"Corporate"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own region');
select pg_temp.expect_fail($$update public.profiles set app_role = 'admin' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own role');
select pg_temp.expect_fail($$update public.profiles set email = 'x@onediversified.com' where id = '00000000-0000-0000-0000-00000000000f'$$, 'own email');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"name":""}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'blank name');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"holidaySet":"UK"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'unknown holidays');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"photoPath":"00000000-0000-0000-0000-00000000000d/p.jpg"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'photo in someone else''s folder');
select pg_temp.expect_fail($$update public.profiles set data = data || '{"photoPath":"00000000-0000-0000-0000-00000000000f/../x.jpg"}' where id = '00000000-0000-0000-0000-00000000000f'$$, 'photo path escapes folder');
update public.profiles set data = data || '{"name":"Hacked"}' where id = '00000000-0000-0000-0000-00000000000d';
reset role;
select pg_temp.expect((select data ->> 'name' from public.profiles where id = '00000000-0000-0000-0000-00000000000d') <> 'Hacked', 'cannot edit someone else');
select pg_temp.expect((select data ->> 'title' from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 'Design Engineer', 'title unchanged');
select pg_temp.expect((select data ->> 'teamId' from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 't-1', 'team unchanged');

-- ---------- admins edit anyone, title included
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.profiles set data = data || '{"title":"Senior Design Engineer","phone":"555 0101"}' where id = '00000000-0000-0000-0000-00000000000f';
reset role;
select pg_temp.expect((select data ->> 'title' from public.profiles where id = '00000000-0000-0000-0000-00000000000f') = 'Senior Design Engineer', 'admin sets title');

-- ---------- photos: own folder only, staff read
insert into storage.buckets (id, name, public) values ('other', 'other', false) on conflict do nothing;
select pg_temp.expect((select public from storage.buckets where id = 'avatars') = false, 'avatars bucket is private');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-00000000000f/p1.jpg');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-00000000000d/p1.jpg')$$, 'photo into someone else''s folder');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('avatars', 'p1.jpg')$$, 'photo outside any folder');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-00000000000d/p2.jpg');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
delete from storage.objects where bucket_id = 'avatars' and name like '00000000-0000-0000-0000-00000000000d/%';
reset role;
select pg_temp.expect((select count(*) from storage.objects where name = '00000000-0000-0000-0000-00000000000d/p2.jpg') = 1, 'cannot delete someone else''s photo');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'avatars') = 2, 'staff see photos');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000009');
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'avatars') = 0, 'client sees no photos');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
delete from storage.objects where name = '00000000-0000-0000-0000-00000000000f/p1.jpg';
reset role;
select pg_temp.expect((select count(*) from storage.objects where name = '00000000-0000-0000-0000-00000000000f/p1.jpg') = 0, 'delete own photo');

select 'All profile RLS checks passed' as result;
