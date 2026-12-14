-- Issue email notification tests. Run with scripts/test-rls.sh after the other tests.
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
-- Jobs for one issue, as "kind:recipient letter" sorted, such as {assigned:f,created:a}
create or replace function pg_temp.jobs(iid text) returns text language sql as $$
  select coalesce(string_agg(kind || ':' || right(recipient_id::text, 1), ',' order by kind, recipient_id), '')
  from private.email_jobs where issue_id = iid
$$;

-- People: admin 1, PM 2, DE 3 (members of the project), outsider 4, sign in off 5 and banned 6 (members)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'admin.e@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000e2', 'pm.e@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000e3', 'de.e@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000e4', 'out.e@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000e5', 'off.e@onediversified.com');
insert into auth.users (id, email, banned_until) values ('00000000-0000-0000-0000-0000000000e6', 'ban.e@onediversified.com', now() + interval '100 years');
-- e7 is a project member nobody turned email on for
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e7', 'noemail.e@onediversified.com');
update public.profiles set app_role = 'admin' where id = '00000000-0000-0000-0000-0000000000e1';
update public.profiles set data = data || '{"signInOff": true}' where id = '00000000-0000-0000-0000-0000000000e5';

select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
insert into public.projects (id, data) values ('p-e', '{"number":"HOWATLAN-0020777","name":"Email test"}');
insert into public.project_members (id, data) values
  ('p-e:2', '{"projectId":"p-e","userId":"00000000-0000-0000-0000-0000000000e2"}'),
  ('p-e:3', '{"projectId":"p-e","userId":"00000000-0000-0000-0000-0000000000e3"}'),
  ('p-e:5', '{"projectId":"p-e","userId":"00000000-0000-0000-0000-0000000000e5"}'),
  ('p-e:6', '{"projectId":"p-e","userId":"00000000-0000-0000-0000-0000000000e6"}'),
  ('p-e:7', '{"projectId":"p-e","userId":"00000000-0000-0000-0000-0000000000e7"}');
-- Rollout guard: only people an admin turned email on for get any
insert into public.email_allowed (user_id) values
  ('00000000-0000-0000-0000-0000000000e1'), ('00000000-0000-0000-0000-0000000000e2'), ('00000000-0000-0000-0000-0000000000e3'),
  ('00000000-0000-0000-0000-0000000000e5'), ('00000000-0000-0000-0000-0000000000e6');
select pg_temp.expect((select count(*) from public.email_allowed) = 5, 'admin turns email on for people');
select pg_temp.expect((select added_by from public.email_allowed where user_id = '00000000-0000-0000-0000-0000000000e2') = '00000000-0000-0000-0000-0000000000e1', 'the server records which admin turned it on');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_fail($$insert into public.email_allowed (user_id) values ('00000000-0000-0000-0000-0000000000e7')$$, 'member turns email on for someone');
delete from public.email_allowed where user_id = '00000000-0000-0000-0000-0000000000e3';
select pg_temp.expect((select count(*) from public.email_allowed) = 1, 'member sees only their own email switch');
reset role;
select pg_temp.expect((select count(*) from public.email_allowed) = 5, 'member cannot turn email off for someone');

-- ---------- created: the PM logs an issue for the admin to own and assigns it to themselves
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
insert into public.issues (id, project_id, data) values ('i-e1', 'p-e', '{"seq":1,"title":"FOH rack power","status":"Not Started","priority":"High","ownerPmId":"00000000-0000-0000-0000-0000000000e1","assigneeId":"00000000-0000-0000-0000-0000000000e2"}');
reset role;
select pg_temp.expect(pg_temp.jobs('i-e1') = 'created:1', 'owner hears about a new issue, never the person who logged it');

-- ---------- browsers cannot see or touch the queue
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect_fail('select * from private.email_jobs', 'member reads the email queue');
select pg_temp.expect_fail($$insert into private.email_jobs (kind, recipient_id, project_id, issue_id) values ('created', '00000000-0000-0000-0000-0000000000e3', 'p-e', 'i-e1')$$, 'member queues an email');
select pg_temp.expect_fail($$select public.email_jobs_claim('x')$$, 'member claims emails');
select pg_temp.expect_fail($$select private.queue_email('created', '00000000-0000-0000-0000-0000000000e3', null, 'p-e', 'i-e1')$$, 'member calls queue_email');
select pg_temp.expect_fail($$select private.email_worker_token()$$, 'member reads the worker token');
reset role;
set role anon;
select pg_temp.expect_fail('select * from public.notification_prefs', 'anon reads settings');
select pg_temp.expect_fail('select * from public.email_allowed', 'anon reads who gets email');
select pg_temp.expect_fail($$select public.email_jobs_claim('x')$$, 'anon claims emails');
reset role;

-- ---------- assigned: only people who can see the project and can sign in
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000e4"}' where id = 'i-e1';
select pg_temp.expect((select count(*) from public.issues where id = 'i-e1') = 1, 'issue still there');
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000e5"}' where id = 'i-e1';
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000e6"}' where id = 'i-e1';
update public.issues set data = data || '{"assigneeId":"contact-17"}' where id = 'i-e1';
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000e7"}' where id = 'i-e1';
update public.issues set data = data || '{"assigneeId":"00000000-0000-0000-0000-0000000000e3","title":"FOH rack power circuit"}' where id = 'i-e1';
update public.issues set data = data || '{"title":"FOH rack power, dedicated circuit"}' where id = 'i-e1';
reset role;
select pg_temp.expect(pg_temp.jobs('i-e1') = 'assigned:3,created:1', 'assigned only to the DE: not the outsider, sign in off, banned, a contact or someone without email turned on, and not on other edits');

-- ---------- status: owner and assignee, not the person who changed it; opted out people skipped
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
insert into public.notification_prefs (data) values ('{"email":{"status":false}}');
select pg_temp.expect_fail($$insert into public.notification_prefs (user_id, data) values ('00000000-0000-0000-0000-0000000000e2', '{"email":{"enabled":false}}')$$, 'someone turns off another person''s email');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
select pg_temp.expect((select count(*) from public.notification_prefs) = 0, 'people see only their own settings');
update public.notification_prefs set data = '{"email":{"enabled":false}}' where user_id = '00000000-0000-0000-0000-0000000000e3';
update public.issues set data = data || '{"status":"In Progress"}' where id = 'i-e1';
reset role;
select pg_temp.expect((select data -> 'email' ->> 'status' from public.notification_prefs where user_id = '00000000-0000-0000-0000-0000000000e3') = 'false', 'another person cannot change my settings');
select pg_temp.expect(pg_temp.jobs('i-e1') = 'assigned:3,created:1,status:1', 'status change to the owner only: the DE turned status emails off');

-- ---------- closed: owner, assignee and people asked to hear
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
insert into public.issue_people (id, data) values ('i-e1|user|2|informComplete', '{"issueId":"i-e1","personKind":"user","personId":"00000000-0000-0000-0000-0000000000e2","role":"informComplete"}');
update public.issues set data = data || '{"status":"Complete"}' where id = 'i-e1';
reset role;
select pg_temp.expect(pg_temp.jobs('i-e1') = 'assigned:3,closed:2,closed:3,created:1,status:1', 'closed goes to the assignee and the person asked to hear, not the admin who closed it');

-- ---------- mentioned
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e3');
insert into public.issue_comments (id, data) values ('c-e1', '{"issueId":"i-e1","body":"Checked the panel","mentionIds":["00000000-0000-0000-0000-0000000000e2","00000000-0000-0000-0000-0000000000e4","00000000-0000-0000-0000-0000000000e3","nonsense"]}');
reset role;
select pg_temp.expect(pg_temp.jobs('i-e1') = 'assigned:3,closed:2,closed:3,created:1,mentioned:2,status:1', 'mention emails the PM only: not the outsider or the author');

-- ---------- imported rows send nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e2');
insert into public.issues (id, project_id, data) values ('i-e2', 'p-e', '{"seq":2,"title":"Imported","status":"Not Started","priority":"Low","ownerPmId":"00000000-0000-0000-0000-0000000000e1","assigneeId":"00000000-0000-0000-0000-0000000000e3","tags":["imported"]}');
reset role;
select pg_temp.expect(pg_temp.jobs('i-e2') = '', 'no email for imported issues');

-- ---------- the sender: token checked, jobs re-checked, results recorded
select pg_temp.expect((select length(secret) from vault.secrets where name = 'email_worker_token') = 64, 'migration made a random worker token');
select pg_temp.expect_fail($$select public.email_jobs_claim(null)$$, 'claim with no token');
update vault.secrets set secret = '0123456789abcdef0123456789abcdef0123' where name = 'email_worker_token';
select pg_temp.expect_fail($$select public.email_jobs_claim('wrong')$$, 'claim with a wrong token');
-- The DE turned all email off since their assigned email was queued
update public.notification_prefs set data = '{"email":{"enabled":false}}' where user_id = '00000000-0000-0000-0000-0000000000e3';
create temp table claimed as select public.email_jobs_claim('0123456789abcdef0123456789abcdef0123') as j;
select pg_temp.expect((select jsonb_array_length(j) from claimed) = 4, 'claims the four emails still wanted');
select pg_temp.expect((select count(*) from private.email_jobs where issue_id = 'i-e1' and state = 'skipped' and recipient_id = '00000000-0000-0000-0000-0000000000e3') = 2, 'skips emails the DE no longer wants');
select pg_temp.expect((select j -> 0 -> 'issue' ->> 'projectLabel' from claimed) = 'HOWATLAN-0020777 Email test', 'project label');
select pg_temp.expect((select j -> 0 ->> 'to' from claimed) = 'admin.e@onediversified.com', 'recipient email');
select pg_temp.expect((select e ->> 'comment' from claimed, jsonb_array_elements(j) e where e ->> 'kind' = 'mentioned') = 'Checked the panel', 'mention carries the comment');
select pg_temp.expect((select e ->> 'from' from claimed, jsonb_array_elements(j) e where e ->> 'kind' = 'status') = 'Not Started', 'status carries the old status');
select pg_temp.expect(public.email_jobs_claim('0123456789abcdef0123456789abcdef0123') = '[]'::jsonb, 'claimed jobs are not handed out twice');
select public.email_jobs_done('0123456789abcdef0123456789abcdef0123',
  (select jsonb_agg(jsonb_build_object('id', e -> 'id', 'ok', (e ->> 'kind') <> 'mentioned', 'providerId', 'r-1', 'error', case when e ->> 'kind' = 'mentioned' then 'rate limited' end)) from claimed, jsonb_array_elements(j) e));
select pg_temp.expect((select count(*) from private.email_jobs where state = 'sent') = 3, 'sent recorded');
select pg_temp.expect((select count(*) from private.email_jobs where state = 'failed' and error = 'rate limited') = 1, 'failure recorded for a retry');

select 'All email checks passed' as result;
