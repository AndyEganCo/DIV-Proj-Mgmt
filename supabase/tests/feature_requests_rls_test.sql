-- Feature requests board: who reads, posts, votes, comments and sets status.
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
-- fe01 admin, fe02 and fe03 staff, fe04 client, fe05 deactivated staff
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000fe01', 'admin.f@onediversified.com'),
  ('00000000-0000-0000-0000-00000000fe02', 'pm.f@onediversified.com'),
  ('00000000-0000-0000-0000-00000000fe03', 'de.f@onediversified.com'),
  ('00000000-0000-0000-0000-00000000fe04', 'client.f@example.com'),
  ('00000000-0000-0000-0000-00000000fe05', 'gone.f@onediversified.com');
update public.profiles set app_role = 'admin', data = data || '{"name":"Ada Admin"}' where id = '00000000-0000-0000-0000-00000000fe01';
update public.profiles set data = data || '{"name":"Pat PM"}' where id = '00000000-0000-0000-0000-00000000fe02';
update public.profiles set data = data || '{"name":"Dee DE"}' where id = '00000000-0000-0000-0000-00000000fe03';
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-00000000fe05';

-- ---------- posting
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe02');
insert into public.feature_requests (title, body) values ('  Export the schedule to Excel ', 'Weekly for the PM meeting');
select pg_temp.expect((select count(*) from public.feature_requests) = 1, 'staff post a request');
select pg_temp.expect((select title from public.feature_requests) = 'Export the schedule to Excel', 'title is trimmed');
select pg_temp.expect((select author_id from public.feature_requests) = '00000000-0000-0000-0000-00000000fe02', 'author is the poster');
select pg_temp.expect((select score from public.feature_requests) = 1, 'the author upvotes their own request');
select pg_temp.expect((select value from public.feature_request_votes) = 1, 'the author sees their own vote');
select pg_temp.expect_fail($$insert into public.feature_requests (title, status) values ('Sneaky', 'done')$$, 'nobody posts with a status');
select pg_temp.expect_fail($$insert into public.feature_requests (title, score) values ('Sneaky', 99)$$, 'nobody posts with a score');
select pg_temp.expect_fail($$insert into public.feature_requests (title) values ('x')$$, 'title needs 3 characters');
select pg_temp.expect_fail($$update public.feature_requests set score = 50$$, 'nobody writes the score');
select pg_temp.expect_fail($$update public.feature_requests set status = 'planned'$$, 'the author does not set status');
update public.feature_requests set body = 'Weekly, for the Monday PM meeting';
select pg_temp.expect((select body from public.feature_requests) = 'Weekly, for the Monday PM meeting', 'the author edits details');

-- Clients and deactivated staff see nothing and post nothing
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe04');
select pg_temp.expect((select count(*) from public.feature_requests) = 0, 'a client sees no requests');
select pg_temp.expect_fail($$insert into public.feature_requests (title) values ('Client idea')$$, 'a client cannot post');
select pg_temp.expect_fail($$insert into public.feature_request_votes (request_id, value) select 1, 1$$, 'a client cannot vote');
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe05');
select pg_temp.expect((select count(*) from public.feature_requests) = 0, 'a deactivated person sees no requests');
select pg_temp.expect_fail($$insert into public.feature_requests (title) values ('Late idea')$$, 'a deactivated person cannot post');

-- ---------- voting
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe03');
select pg_temp.expect((select count(*) from public.feature_request_votes) = 0, 'others never see who voted');
update public.feature_requests set body = 'hacked';
select pg_temp.expect((select body from public.feature_requests) <> 'hacked', 'another person cannot edit the request');
delete from public.feature_requests;
select pg_temp.expect((select count(*) from public.feature_requests) = 1, 'another person cannot delete the request');
insert into public.feature_request_votes (request_id, value) select id, -1 from public.feature_requests;
select pg_temp.expect((select score from public.feature_requests) = 0, 'a downvote takes one off');
select pg_temp.expect_fail($$insert into public.feature_request_votes (request_id, value) select id, 1 from public.feature_requests$$, 'one vote per person');
select pg_temp.expect_fail($$update public.feature_request_votes set value = 5$$, 'a vote is up or down only');
update public.feature_request_votes set value = 1;
select pg_temp.expect((select score from public.feature_requests) = 2 and (select ups from public.feature_requests) = 2, 'switching to up counts');
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe01');
insert into public.feature_request_votes (request_id, value) select id, -1 from public.feature_requests;
select pg_temp.expect((select score from public.feature_requests) = 1 and (select downs from public.feature_requests) = 1, 'score is ups minus downs');
delete from public.feature_request_votes;
select pg_temp.expect((select score from public.feature_requests) = 2, 'taking a vote back restores the score');
reset role;
select pg_temp.expect((select count(*) from public.feature_request_votes) = 2, 'the admin removed only their own vote');

-- ---------- comments
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe03');
insert into public.feature_request_comments (request_id, body) select id, 'Yes please. Same for bookings.' from public.feature_requests;
select pg_temp.expect((select comment_count from public.feature_requests) = 1, 'comment count goes up');
select pg_temp.expect_fail($$update public.feature_request_comments set body = 'edited'$$, 'comments are not edited');
reset role;
select pg_temp.expect((select count(*) from public.notifications where kind = 'feature_comment' and user_id = '00000000-0000-0000-0000-00000000fe02') = 1, 'the author hears about a comment');
select pg_temp.expect((select title from public.notifications where kind = 'feature_comment') = 'Dee DE commented on your feature request', 'comment notice names who');
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe02');
insert into public.feature_request_comments (request_id, body) select id, 'Thanks' from public.feature_requests;
reset role;
select pg_temp.expect((select count(*) from public.notifications where kind = 'feature_comment') = 1, 'the author is not told about their own comment');
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe02');
delete from public.feature_request_comments where author_id <> '00000000-0000-0000-0000-00000000fe02';
select pg_temp.expect((select count(*) from public.feature_request_comments) = 2, 'people delete only their own comments');
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe04');
select pg_temp.expect((select count(*) from public.feature_request_comments) = 0, 'a client reads no comments');

-- ---------- status
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe01');
update public.feature_requests set status = 'planned', status_note = 'After the schedule work';
select pg_temp.expect((select status from public.feature_requests) = 'planned', 'admins set status');
select pg_temp.expect((select status_by from public.feature_requests) = '00000000-0000-0000-0000-00000000fe01', 'status records who');
select pg_temp.expect_fail($$update public.feature_requests set status = 'shipped'$$, 'status is one of the list');
reset role;
select pg_temp.expect((select string_agg(right(user_id::text, 1) || ':' || title, ',' order by user_id) from public.notifications where kind = 'feature_status')
  = '2:Your feature request is now Planned,3:A request you voted for is now Planned', 'author and upvoters hear about status, not the admin');
select pg_temp.expect((select link from public.notifications where kind = 'feature_status' limit 1) ~ '^/feature-requests/[0-9]+$', 'status notice links the request');

-- Admins delete any request; its votes and comments go with it
select pg_temp.as_user('00000000-0000-0000-0000-00000000fe01');
delete from public.feature_requests;
reset role;
select pg_temp.expect((select count(*) from public.feature_requests) = 0, 'admin deletes a request');
select pg_temp.expect((select count(*) from public.feature_request_votes) = 0 and (select count(*) from public.feature_request_comments) = 0, 'votes and comments go with it');

select 'feature requests rls tests passed' as result;
