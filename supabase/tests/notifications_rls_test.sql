-- In-app notifications and the morning digest. Runs last in scripts/test-rls.sh (it stubs the
-- worker token at the end).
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
-- Notices as "kind:recipient letter" sorted, such as booked:3,commented:2
create or replace function pg_temp.notes(where_sql text) returns text language plpgsql as $$
declare out text;
begin
  execute 'select coalesce(string_agg(kind || '':'' || right(user_id::text, 1), '','' order by kind, user_id), '''') from public.notifications where ' || where_sql into out;
  return out;
end $$;

reset role;
-- 1 admin, 2 PM, 3 DE (members), 4 client on the team, 5 deactivated member, 6 staff off the team
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'admin.n@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'pm.n@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000b3', 'de.n@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000b4', 'client.n@example.com'),
  ('00000000-0000-0000-0000-0000000000b5', 'gone.n@onediversified.com'),
  ('00000000-0000-0000-0000-0000000000b6', 'staff.n@onediversified.com');
update public.profiles set app_role = 'admin', data = data || '{"name":"Ada Admin"}' where id = '00000000-0000-0000-0000-0000000000b1';
update public.profiles set data = data || '{"name":"Pat PM"}' where id = '00000000-0000-0000-0000-0000000000b2';
update public.profiles set data = data || '{"name":"Dee DE","title":"Design Engineer"}' where id = '00000000-0000-0000-0000-0000000000b3';

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into public.projects (id, data) values ('p-n', '{"number":"HOWATLAN-0020951","name":"Notice test"}');
insert into public.project_members (id, data) values
  ('p-n:2', '{"projectId":"p-n","userId":"00000000-0000-0000-0000-0000000000b2"}'),
  ('p-n:3', '{"projectId":"p-n","userId":"00000000-0000-0000-0000-0000000000b3"}'),
  ('p-n:4', '{"projectId":"p-n","userId":"00000000-0000-0000-0000-0000000000b4"}'),
  ('p-n:5', '{"projectId":"p-n","userId":"00000000-0000-0000-0000-0000000000b5"}');
reset role;
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000000b5';

-- ---------- issues: assigned and created, never the actor
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
insert into public.issues (id, project_id, data) values ('i-n1', 'p-n', '{"seq":7,"title":"FOH rack power","status":"Not Started","priority":"High","ownerPmId":"00000000-0000-0000-0000-0000000000b2","assigneeId":"00000000-0000-0000-0000-0000000000b3"}');
reset role;
select pg_temp.expect(pg_temp.notes($$issue_id = 'i-n1'$$) = 'assigned:3', 'assignee hears about it; the PM who logged it does not');
select pg_temp.expect((select title from public.notifications where issue_id = 'i-n1') = 'Pat PM assigned you an issue', 'title names who did it');
select pg_temp.expect((select body from public.notifications where issue_id = 'i-n1') = '#7 FOH rack power', 'body names the issue');
select pg_temp.expect((select context from public.notifications where issue_id = 'i-n1') = 'HOWATLAN-0020951 Notice test', 'context names the project');
select pg_temp.expect((select link from public.notifications where issue_id = 'i-n1') = '/projects/p-n/issues/i-n1', 'link opens the issue');

-- Imported issues notify nobody
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
insert into public.issues (id, project_id, data) values ('i-n2', 'p-n', '{"seq":8,"title":"Imported","status":"Not Started","priority":"Low","assigneeId":"00000000-0000-0000-0000-0000000000b3","tags":["imported"]}');
reset role;
select pg_temp.expect(pg_temp.notes($$issue_id = 'i-n2'$$) = '', 'an Excel import adds no notices');

-- ---------- updates, mentions and replies
-- Dee posts a top level update: the owner (Pat) hears; Dee, the author, does not
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
insert into public.issue_comments (id, data) values ('cm-n1', '{"issueId":"i-n1","body":"Rack is on site.  Waiting on power.","mentionIds":[]}');
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id = 'cm-n1'$$) = 'commented:2', 'a new update reaches the owner');
select pg_temp.expect((select detail from public.notifications where ref_id = 'cm-n1') = 'Rack is on site. Waiting on power.', 'the update text shows, on one line');

-- Pat replies and mentions the admin: Dee (the update's author) gets replied, admin gets mentioned
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
insert into public.issue_comments (id, data) values ('cm-n2', '{"issueId":"i-n1","parentId":"cm-n1","body":"Thanks. @Ada can you chase the EC","mentionIds":["00000000-0000-0000-0000-0000000000b1"]}');
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id = 'cm-n2'$$) = 'mentioned:1,replied:3', 'a reply reaches the update author, a mention the person named');
select pg_temp.expect((select count(*) from private.email_jobs where kind = 'replied') = 0, 'a reply sends no instant email');

-- The admin replies too: Dee (author) and Pat (earlier reply) both hear, the admin does not
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into public.issue_comments (id, data) values ('cm-n3', '{"issueId":"i-n1","parentId":"cm-n1","body":"On it","mentionIds":[]}');
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id = 'cm-n3'$$) = 'replied:2,replied:3', 'a reply reaches everyone in the thread but its author');

-- Mentioning a deactivated person adds nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
insert into public.issue_comments (id, data) values ('cm-n4', '{"issueId":"i-n1","parentId":"cm-n1","body":"x","mentionIds":["00000000-0000-0000-0000-0000000000b5","00000000-0000-0000-0000-0000000000b6"]}');
reset role;
select pg_temp.expect(position('5' in pg_temp.notes($$ref_id = 'cm-n4' and kind = 'mentioned'$$)) = 0, 'a deactivated person gets no notice');

-- ---------- status: owner and assignee hear, not the person who changed it
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
update public.issues set data = data || '{"status":"Complete"}' where id = 'i-n1';
reset role;
select pg_temp.expect(pg_temp.notes($$issue_id = 'i-n1' and kind = 'closed'$$) = 'closed:2', 'closing reaches the owner, not the closer');
select pg_temp.expect((select title from public.notifications where issue_id = 'i-n1' and kind = 'closed') = 'Dee DE closed an issue', 'closed title');

-- ---------- reading and marking
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
select pg_temp.expect((select count(*) from public.notifications) = (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b3'), 'a person reads only their own notices');
select pg_temp.expect((select count(*) from public.notifications) >= 2, 'and does read them');
update public.notifications set read_at = now() where ref_id = 'cm-n2';
select pg_temp.expect((select count(*) from public.notifications where read_at is not null) = 1, 'marks one read');
update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.expect_fail($$update public.notifications set title = 'x' where ref_id = 'cm-n2'$$, 'changes a notice title');
select pg_temp.expect_fail($$update public.notifications set user_id = '00000000-0000-0000-0000-0000000000b2'$$, 'moves a notice to someone else');
select pg_temp.expect_fail($$update public.notifications set digest_id = 1$$, 'touches the digest marker');
select pg_temp.expect_fail($$insert into public.notifications (user_id, kind, title, link) values ('00000000-0000-0000-0000-0000000000b2', 'assigned', 'Fake', '/home')$$, 'adds a notice for someone');
select pg_temp.expect_fail($$insert into public.notifications (user_id, kind, title, link) values ('00000000-0000-0000-0000-0000000000b3', 'assigned', 'Fake', '/home')$$, 'adds a notice for themselves');
select pg_temp.expect_fail($$delete from public.notifications$$, 'deletes notices');
select pg_temp.expect_fail($$select private.add_notice('assigned', '00000000-0000-0000-0000-0000000000b2', null, 'p-n', null, null, 'x', 'x', null, '/home')$$, 'calls add_notice');
select pg_temp.expect_fail($$select public.digest_claim('x')$$, 'claims digests');
select pg_temp.expect_fail($$select * from private.digest_runs$$, 'reads digest runs');
reset role;
select pg_temp.expect((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b2' and read_at is not null) = 0, 'cannot mark someone else''s notices read');

set role anon;
select pg_temp.expect_fail('select * from public.notifications', 'anon reads notices');
reset role;

-- A deactivated person reads nothing, even their own
insert into public.notifications (user_id, kind, title, link) values ('00000000-0000-0000-0000-0000000000b5', 'assigned', 'Old', '/home');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b5');
select pg_temp.expect((select count(*) from public.notifications) = 0, 'deactivated person reads no notices');
reset role;

-- Notices on a deleted issue hide with it
update public.issues set deleted_at = now() where id = 'i-n1';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
select pg_temp.expect((select count(*) from public.notifications where issue_id = 'i-n1') = 0, 'a deleted issue hides its notices');
reset role;
update public.issues set deleted_at = null where id = 'i-n1';

-- A bad link never stops a save: the notice points home instead
select pg_temp.expect(private.add_notice('booked', '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', 'p-n', null, 'x', 't', 'b', null, 'javascript:alert(1)'), 'odd link still adds');
select pg_temp.expect((select link from public.notifications where ref_id = 'x') = '/home', 'and the link is replaced');
delete from public.notifications where ref_id = 'x';

-- ---------- bookings
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into public.assignments (id, data) values ('as-n1', '{"userId":"00000000-0000-0000-0000-0000000000b3","projectId":"p-n","title":"DI","workType":"CD DI","start":"2027-01-04","end":"2027-01-08","allocation":50,"status":"Planned","percentComplete":0}');
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id = 'as-n1'$$) = 'booked:3', 'the person booked hears about it');
select pg_temp.expect((select detail from public.notifications where ref_id = 'as-n1') = 'Jan 4 to Jan 8', 'with the dates');
select pg_temp.expect((select link from public.notifications where ref_id = 'as-n1') = '/schedule?assignment=as-n1', 'and a link to the booking');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
update public.assignments set data = data || '{"status":"In Progress","percentComplete":40}' where id = 'as-n1';
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id = 'as-n1'$$) = 'booked:3', 'progress changes notify nobody');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
update public.assignments set data = data || '{"start":"2027-01-11","end":"2027-01-15"}' where id = 'as-n1';
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id = 'as-n1'$$) = 'booked:3,booking_changed:3', 'moved dates notify the person');
select pg_temp.expect((select detail from public.notifications where ref_id = 'as-n1' and kind = 'booking_changed') = 'Jan 11 to Jan 15 (was Jan 4 to Jan 8)', 'with old and new dates');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
delete from public.assignments where id = 'as-n1';
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id = 'as-n1' and kind = 'booking_removed'$$) = 'booking_removed:3', 'a removed booking notifies the person');

-- Booking yourself, and schedule imports, notify nobody
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
insert into public.assignments (id, data) values
  ('fp-n1', '{"userId":"00000000-0000-0000-0000-0000000000b3","projectId":"p-n","title":"Imported","workType":"CD DI","start":"2027-02-01","end":"2027-02-05","allocation":50,"status":"Planned","percentComplete":0}'),
  ('as-n2', '{"userId":"00000000-0000-0000-0000-0000000000b1","projectId":"p-n","title":"Me","workType":"CD DI","start":"2027-02-01","end":"2027-02-05","allocation":50,"status":"Planned","percentComplete":0}');
reset role;
select pg_temp.expect(pg_temp.notes($$ref_id in ('fp-n1', 'as-n2')$$) = '', 'imports and self bookings add no notices');

-- ---------- the digest
-- A time zone where it is 8 in the morning right now, so Dee's digest is due
select pg_temp.expect(exists (select 1 from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name) = 8), 'a morning zone exists');
update public.profiles set data = data || jsonb_build_object('timeZone', (select name from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name) = 8 limit 1))
where id in ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b3');
select pg_temp.expect(not exists (select 1 from private.digest_due()), 'no digest without email turned on (rollout guard)');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
update public.notifications set read_at = now() where read_at is null;
reset role;
insert into public.email_allowed (user_id) values ('00000000-0000-0000-0000-0000000000b3'), ('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect((select string_agg(right(user_id::text, 1), ',' order by user_id) from private.digest_due()) = '3', 'Dee is due; Pat read everything so gets none');

insert into public.notification_prefs (user_id, data) values ('00000000-0000-0000-0000-0000000000b3', '{"email":{"digest":false}}');
select pg_temp.expect(not exists (select 1 from private.digest_due()), 'turning the digest off stops it');
update public.notification_prefs set data = '{"email":{"enabled":false}}' where user_id = '00000000-0000-0000-0000-0000000000b3';
select pg_temp.expect(not exists (select 1 from private.digest_due()), 'turning all email off stops it too');
update public.notification_prefs set data = '{}' where user_id = '00000000-0000-0000-0000-0000000000b3';
update public.profiles set data = data || '{"signInOff":true}' where id = '00000000-0000-0000-0000-0000000000b3';
select pg_temp.expect(not exists (select 1 from private.digest_due()), 'no digest with sign in off');
update public.profiles set data = data - 'signInOff' where id = '00000000-0000-0000-0000-0000000000b3';

-- Outside the morning, nothing is due
update public.profiles set data = data || jsonb_build_object('timeZone', (select name from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name) = 15 limit 1))
where id = '00000000-0000-0000-0000-0000000000b3';
select pg_temp.expect(not exists (select 1 from private.digest_due()), 'no digest in the afternoon');
update public.profiles set data = data || jsonb_build_object('timeZone', (select name from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name) = 8 limit 1))
where id = '00000000-0000-0000-0000-0000000000b3';

-- Stub the Vault token so the sender's side can run here
create or replace function private.email_worker_token() returns text language sql as $$ select repeat('t', 40) $$;
select pg_temp.expect_fail($$select public.digest_claim('wrong-token-wrong-token-wrong-token')$$, 'a wrong token claims nothing');

-- Dee's unread notices (one was marked read above) go out once
select pg_temp.expect(jsonb_array_length(public.digest_claim(repeat('t', 40))) = 1, 'one digest is claimed');
select pg_temp.expect((select items from private.digest_runs where user_id = '00000000-0000-0000-0000-0000000000b3') =
  (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b3' and read_at is null and digest_id is not null), 'it lists every unread notice');
select pg_temp.expect((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b3' and read_at is not null and digest_id is not null) = 0, 'read notices stay out');
select pg_temp.expect(jsonb_array_length(public.digest_claim(repeat('t', 40))) = 0, 'never twice in a day');

-- A failed send gives the notices back for a later try
select public.digest_done(repeat('t', 40), jsonb_build_array(jsonb_build_object('id', (select id from private.digest_runs limit 1), 'ok', false)));
select pg_temp.expect(not exists (select 1 from private.digest_runs), 'failed run is cleared');
select pg_temp.expect((select count(*) from public.notifications where digest_id is not null) = 0, 'its notices are free again');
select pg_temp.expect(jsonb_array_length(public.digest_claim(repeat('t', 40))) = 1, 'and go out on the next run');
select public.digest_done(repeat('t', 40), jsonb_build_array(jsonb_build_object('id', (select id from private.digest_runs limit 1), 'ok', true, 'providerId', 're_1')));
select pg_temp.expect((select state from private.digest_runs limit 1) = 'sent', 'a sent run is recorded');
select pg_temp.expect(jsonb_array_length(public.digest_claim(repeat('t', 40))) = 0, 'nothing more today');

\echo 'notification tests passed'
