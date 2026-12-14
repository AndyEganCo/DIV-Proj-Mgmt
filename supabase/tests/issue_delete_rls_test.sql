-- Deleting issues: who may delete, restore and purge, and what a deleted issue hides.
-- Runs after the other RLS tests. Uses its own project and people.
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

-- People: a PM, the person who logs issues, another member, an outsider. Admin a is from rls_test.sql.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'del.pm@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000d2', 'del.logger@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000d3', 'del.member@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000d4', 'del.outsider@onediversified.com');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values ('p-del', '{"number":"HOWATLAN-0099001","name":"Delete test"}');
insert into public.project_members (id, data) values
  ('p-del:d1', '{"projectId":"p-del","userId":"00000000-0000-0000-0000-0000000000d1","role":"pm"}'),
  ('p-del:d2', '{"projectId":"p-del","userId":"00000000-0000-0000-0000-0000000000d2","role":"installer"}'),
  ('p-del:d3', '{"projectId":"p-del","userId":"00000000-0000-0000-0000-0000000000d3","role":"installer"}');
reset role;

-- The logger logs two issues, with an update, a watcher and a photo on the second; the other member logs one
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
insert into public.issues (id, project_id, data) values
  ('i-d1', 'p-del', '{"seq":1,"title":"Rack fan noise"}'),
  ('i-d3', 'p-del', '{"seq":3,"title":"Lobby display dead pixel"}');
insert into public.issue_comments (id, data) values ('c-d3', '{"issueId":"i-d3","body":"Photo attached"}');
insert into public.issue_people (id, data) values ('ip-d3', '{"issueId":"i-d3","personId":"00000000-0000-0000-0000-0000000000d2","personKind":"user","role":"watcher"}');
insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-del/i-d3/at-d3.jpg');
insert into public.issue_attachments (id, data) values ('at-d3', '{"issueId":"i-d3","name":"Pixel.jpg"}');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
insert into public.issues (id, project_id, data) values ('i-d2', 'p-del', '{"seq":2,"title":"FOH snake label"}');
reset role;

-- An email still waiting for i-d1
insert into private.email_jobs (kind, recipient_id, actor_id, project_id, issue_id)
values ('assigned', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', 'p-del', 'i-d1');

-- ---------- anon can call nothing
set role anon;
select pg_temp.expect_fail($$select public.delete_issues(array['i-d1'])$$, 'anon deletes');
select pg_temp.expect_fail($$select public.restore_issues(array['i-d1'])$$, 'anon restores');
select pg_temp.expect_fail($$select public.deleted_issues()$$, 'anon lists deleted issues');
select pg_temp.expect_fail($$select public.purge_issue('i-d1')$$, 'anon purges');
reset role;

-- ---------- outsider cannot delete
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d4');
select pg_temp.expect_fail($$select public.delete_issues(array['i-d1'])$$, 'outsider deletes');
select pg_temp.expect((select public.deleted_issues()) = '[]'::jsonb, 'outsider lists nothing');
select pg_temp.expect_fail($$select public.delete_issues(array['no-such-issue'])$$, 'unknown id answers like a refusal');
reset role;

-- ---------- another member (not the logger, not the PM) cannot delete, even naming themself PM on the issue
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
update public.issues set data = data || '{"ownerPmId":"00000000-0000-0000-0000-0000000000d3"}' where id = 'i-d1';
select pg_temp.expect_fail($$select public.delete_issues(array['i-d1'])$$, 'member deletes an issue they did not log');
select pg_temp.expect_fail($$update public.issues set deleted_at = now() where id = 'i-d1'$$, 'member sets deleted_at directly');
select pg_temp.expect_fail($$update public.issues set deleted_by = '00000000-0000-0000-0000-0000000000d3' where id = 'i-d1'$$, 'member sets deleted_by directly');
select pg_temp.expect((select count(*) from public.issues where id = 'i-d1') = 1, 'issue still there');
-- All or nothing: one issue they may not delete refuses the batch
select pg_temp.expect_fail($$select public.delete_issues(array['i-d2', 'i-d1'])$$, 'batch with an issue they may not delete');
select pg_temp.expect((select count(*) from public.issues where id = 'i-d2') = 1, 'nothing in the refused batch was deleted');
-- A new issue cannot arrive already deleted
insert into public.issues (id, project_id, deleted_at, deleted_by, data) values ('i-d9', 'p-del', now(), '00000000-0000-0000-0000-0000000000d1', '{"seq":9,"title":"Sneaky"}');
reset role;
select pg_temp.expect((select deleted_at is null and deleted_by is null from public.issues where id = 'i-d9'), 'insert cannot set delete columns');
delete from public.issues where id = 'i-d9';
update public.issues set data = data || '{"ownerPmId":"00000000-0000-0000-0000-0000000000d1"}' where id = 'i-d1';

-- ---------- the logger deletes their issue
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((select public.delete_issues(array['i-d1'])) = 1, 'logger deletes their issue');
select pg_temp.expect((select public.delete_issues(array['i-d1'])) = 0, 'deleting again changes nothing');
select pg_temp.expect((select count(*) from public.issues where id = 'i-d1') = 0, 'logger no longer sees it');
select pg_temp.expect((select count(*) from public.activity where data ->> 'entityId' = 'i-d1' and data ->> 'action' = 'deleted' and data ->> 'actorId' = '00000000-0000-0000-0000-0000000000d2') = 1, 'delete is in the history, by the logger');
update public.issues set data = data || '{"title":"Edited"}' where id = 'i-d1';
reset role;
select pg_temp.expect((select data ->> 'title' from public.issues where id = 'i-d1') = 'Rack fan noise', 'a deleted issue cannot be edited');
select pg_temp.expect((select deleted_by from public.issues where id = 'i-d1') = '00000000-0000-0000-0000-0000000000d2', 'deleted_by stamped');
select pg_temp.expect((select state from private.email_jobs where issue_id = 'i-d1') = 'skipped', 'waiting email for a deleted issue is skipped');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.issues where id = 'i-d1') = 0, 'admins do not see deleted issues in lists either');
reset role;

-- ---------- the PM deletes an issue someone else logged; what hangs off it hides
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect((select public.delete_issues(array['i-d3'])) = 1, 'PM deletes any issue on their project');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((select count(*) from public.issue_comments where data ->> 'issueId' = 'i-d3') = 0, 'updates of a deleted issue hidden');
select pg_temp.expect((select count(*) from public.issue_people where data ->> 'issueId' = 'i-d3') = 0, 'people of a deleted issue hidden');
select pg_temp.expect((select count(*) from public.issue_attachments where data ->> 'issueId' = 'i-d3') = 0, 'photo rows of a deleted issue hidden');
select pg_temp.expect((select count(*) from storage.objects where name like 'p-del/i-d3/%') = 0, 'photos of a deleted issue hidden');
select pg_temp.expect_fail($$insert into public.issue_comments (id, data) values ('c-d3b', '{"issueId":"i-d3","body":"late"}')$$, 'update on a deleted issue');
select pg_temp.expect_fail($$insert into public.issue_people (id, data) values ('ip-d3b', '{"issueId":"i-d3","personId":"x","personKind":"user","role":"watcher"}')$$, 'watch a deleted issue');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('issue-photos', 'p-del/i-d3/at-late.jpg')$$, 'photo on a deleted issue');
-- The deleted issue keeps its number: a new issue that asks for 3 gets the next free one
insert into public.issues (id, project_id, data) values ('i-d4', 'p-del', '{"seq":3,"title":"Next one"}');
select pg_temp.expect((select (data ->> 'seq')::int from public.issues where id = 'i-d4') = 4, 'new issue skips a deleted number');
-- Deleted issues the logger can restore: both of theirs
select pg_temp.expect((select jsonb_array_length(public.deleted_issues())) = 2, 'logger lists their deleted issues');
select pg_temp.expect((select (e ->> 'photoCount')::int from jsonb_array_elements(public.deleted_issues()) e where e -> 'issue' ->> 'id' = 'i-d3') = 1, 'photo count shown');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d3');
select pg_temp.expect((select public.deleted_issues()) = '[]'::jsonb, 'another member lists none');
select pg_temp.expect_fail($$select public.restore_issues(array['i-d1'])$$, 'another member restores');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from storage.objects where name like 'p-del/i-d3/%') = 1, 'admin still reaches the photo');
reset role;

-- ---------- restore
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect((select public.restore_issues(array['i-d1'])) = 1, 'logger restores');
select pg_temp.expect((select count(*) from public.issues where id = 'i-d1') = 1, 'restored issue is back');
select pg_temp.expect((select count(*) from public.activity where data ->> 'entityId' = 'i-d1' and data ->> 'action' = 'restored') = 1, 'restore is in the history');
reset role;

-- ---------- purge: admin only, photos first, history stays
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.expect_fail($$select public.purge_issue('i-d3')$$, 'PM purges');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_fail($$select public.purge_issue('i-d1')$$, 'purge an issue that is not deleted');
select pg_temp.expect_fail($$select public.purge_issue('i-d3')$$, 'purge while photos remain');
delete from storage.objects where name = 'p-del/i-d3/at-d3.jpg';
select public.purge_issue('i-d3');
reset role;
select pg_temp.expect((select count(*) from public.issues where id = 'i-d3') = 0, 'purged issue gone');
select pg_temp.expect((select count(*) from public.issue_comments where data ->> 'issueId' = 'i-d3') = 0, 'its updates gone');
select pg_temp.expect((select count(*) from public.issue_people where data ->> 'issueId' = 'i-d3') = 0, 'its people gone');
select pg_temp.expect((select count(*) from public.issue_attachments where data ->> 'issueId' = 'i-d3') = 0, 'its photo rows gone');
select pg_temp.expect((select count(*) from public.activity where data ->> 'entityId' = 'i-d3' and data ->> 'action' in ('deleted', 'purged')) = 2, 'history of the purged issue stays');

-- ---------- a deactivated logger can do nothing
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000000d2';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.expect_fail($$select public.delete_issues(array['i-d1'])$$, 'deactivated person deletes');
select pg_temp.expect((select public.deleted_issues()) = '[]'::jsonb, 'deactivated person lists nothing');
reset role;
update public.profiles set data = data - 'deactivated' where id = '00000000-0000-0000-0000-0000000000d2';

select 'All issue delete RLS checks passed' as result;
