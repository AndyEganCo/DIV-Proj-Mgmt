-- Issue photos: Storage bucket policies and the issue_attachments table. Runs after rls_test.sql,
-- which leaves projects p-a (members b and c) and p-b, issue i-a1 on A and i-b1 on B.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'other@example.com');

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

-- The bucket is private, JPEG only, 1 MB at most
select pg_temp.expect((select not public and file_size_limit = 1048576 and allowed_mime_types = array['image/jpeg'] from storage.buckets where id = 'issue-photos'), 'bucket private with limits');

-- ---------- anon: nothing
set role anon;
select pg_temp.expect_fail('select * from public.issue_attachments', 'anon reads photo rows');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-a1/at-anon.jpg')$$, 'anon uploads');
reset role;

-- ---------- member b uploads to their project
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-a1/at-1.jpg');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-b/i-b1/at-x.jpg')$$, 'upload into project B');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-b1/at-x.jpg')$$, 'upload under project A for a project B issue');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-a1/../x.jpg')$$, 'odd path');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-a1/at-2.png')$$, 'not .jpg');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-a1/sub/at-2.jpg')$$, 'deeper path');
update storage.objects set name = 'p-a/i-a1/at-renamed.jpg' where name = 'p-a/i-a1/at-1.jpg';
select pg_temp.expect((select count(*) from storage.objects where name = 'p-a/i-a1/at-1.jpg') = 1, 'photo cannot be overwritten or renamed');

-- The row: server fills in project, path, uploader; it must point at an uploaded photo
insert into public.issue_attachments (id, project_id, data) values ('at-1', 'p-b', '{"issueId":"i-a1","name":"Rack.jpg","url":"data:image/jpeg;base64,AAAA","path":"p-b/x/y.jpg","uploadedById":"00000000-0000-0000-0000-00000000000a"}');
select pg_temp.expect((select project_id from public.issue_attachments where id = 'at-1') = 'p-a', 'photo project from its issue');
select pg_temp.expect((select data ->> 'path' from public.issue_attachments where id = 'at-1') = 'p-a/i-a1/at-1.jpg', 'path set by the server');
select pg_temp.expect((select data ->> 'uploadedById' from public.issue_attachments where id = 'at-1') = '00000000-0000-0000-0000-00000000000b', 'uploader cannot be faked');
select pg_temp.expect((select data ->> 'url' from public.issue_attachments where id = 'at-1') = '', 'no image data in the row');
select pg_temp.expect_fail($$insert into public.issue_attachments (id, data) values ('at-9', '{"issueId":"i-a1","name":"x"}')$$, 'row without an uploaded photo');
select pg_temp.expect_fail($$insert into public.issue_attachments (id, data) values ('at-1x', '{"issueId":"i-b1","name":"x"}')$$, 'row on a project B issue');
select pg_temp.expect_fail($$insert into public.issue_attachments (id, data) values ('bad/id', '{"issueId":"i-a1","name":"x"}')$$, 'unsafe id');
select pg_temp.expect_fail($$update public.issue_attachments set data = data || '{"name":"changed"}' where id = 'at-1'$$, 'photo row changed');
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'issue-photos') = 1, 'member sees the photo');
reset role;

-- ---------- outsider d sees nothing and removes nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect((select count(*) from storage.objects) = 0, 'outsider sees no photos');
select pg_temp.expect((select count(*) from public.issue_attachments) = 0, 'outsider sees no photo rows');
delete from storage.objects where name = 'p-a/i-a1/at-1.jpg';
delete from public.issue_attachments where id = 'at-1';
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-a1/at-d.jpg')$$, 'outsider uploads');
reset role;
select pg_temp.expect((select count(*) from storage.objects where name = 'p-a/i-a1/at-1.jpg') = 1, 'outsider cannot delete the photo');
select pg_temp.expect((select count(*) from public.issue_attachments where id = 'at-1') = 1, 'outsider cannot delete the row');

-- ---------- member c (not uploader, not PM) cannot remove; becomes PM, then can
-- Only Diversified staff touch tables since outside_portal: c joins Diversified for the rest of this file
update auth.users set email = 'installer.c@onediversified.com' where id = '00000000-0000-0000-0000-00000000000c';
set session_replication_role = replica;
update public.profiles set email = 'installer.c@onediversified.com' where id = '00000000-0000-0000-0000-00000000000c';
set session_replication_role = origin;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect((select count(*) from public.issue_attachments) = 1, 'other member sees the photo row');
delete from storage.objects where name = 'p-a/i-a1/at-1.jpg';
delete from public.issue_attachments where id = 'at-1';
reset role;
select pg_temp.expect((select count(*) from storage.objects where name = 'p-a/i-a1/at-1.jpg') = 1, 'another member cannot delete the photo');
select pg_temp.expect((select count(*) from public.issue_attachments where id = 'at-1') = 1, 'another member cannot delete the row');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.issues set data = data || '{"ownerPmId":"00000000-0000-0000-0000-00000000000c"}' where id = 'i-a1';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
delete from storage.objects where name = 'p-a/i-a1/at-1.jpg';
delete from public.issue_attachments where id = 'at-1';
reset role;
select pg_temp.expect((select count(*) from storage.objects where name = 'p-a/i-a1/at-1.jpg') = 0, 'issue PM removes the photo');
select pg_temp.expect((select count(*) from public.issue_attachments where id = 'at-1') = 0, 'issue PM removes the row');

-- ---------- uploader removes their own; admin reads project B photos
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-a/i-a1/at-2.jpg');
insert into public.issue_attachments (id, data) values ('at-2', '{"issueId":"i-a1","name":"Plate.jpg"}');
delete from public.issue_attachments where id = 'at-2';
delete from storage.objects where name = 'p-a/i-a1/at-2.jpg';
select pg_temp.expect((select count(*) from storage.objects) = 0, 'uploader removes their photo');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-b/i-b1/at-3.jpg');
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'issue-photos') = 1, 'admin works on any project');
reset role;

select 'All photo RLS checks passed' as result;
