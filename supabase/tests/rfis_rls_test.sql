-- RFIs (rfis migration): staff see every RFI, the team and leads change them, the server owns the
-- number, author, logger and time. Runs after the other tests: a admin, e schedule team lead.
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

-- r1 PM on the team, r2 DE on the team, r3 staff on no team, r4 deactivated, x1 outside client,
-- x2 client on the team
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003a1', 'rfi.pm@onediversified.com'),
  ('00000000-0000-0000-0000-0000000003a2', 'rfi.de@onediversified.com'),
  ('00000000-0000-0000-0000-0000000003a3', 'rfi.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000003a4', 'rfi.gone@onediversified.com'),
  ('00000000-0000-0000-0000-0000000003b1', 'architect@example.com'),
  ('00000000-0000-0000-0000-0000000003b2', 'owner.rep@example.com');
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000003a4';

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values
  ('p-rfi', '{"number":"HOWATLAN-0099500","name":"RFI project","pmId":"00000000-0000-0000-0000-0000000003a1"}'),
  ('p-rfi2', '{"number":"HOWATLAN-0099501","name":"Other RFI project"}');
insert into public.project_members (id, data) values
  ('p-rfi:r1', '{"projectId":"p-rfi","userId":"00000000-0000-0000-0000-0000000003a1","role":"pm"}'),
  ('p-rfi:r2', '{"projectId":"p-rfi","userId":"00000000-0000-0000-0000-0000000003a2","role":"de"}'),
  ('p-rfi:x2', '{"projectId":"p-rfi","userId":"00000000-0000-0000-0000-0000000003b2","role":"client"}');
insert into public.contacts (id, data) values ('ct-arch', '{"name":"Pat Architect","company":"Studio A","role":"Architect","email":"pat@example.com"}');
reset role;

-- ---------- a DE on the team writes and sends an RFI
select pg_temp.as_user('00000000-0000-0000-0000-0000000003a2');
insert into public.rfis (id, project_id, data) values ('rfi-1', 'p-rfi', '{
  "seq": 42, "subject": "Display backing", "question": "Is there blocking behind the lobby wall?", "status": "Draft",
  "authorId": "00000000-0000-0000-0000-0000000003a3", "projectId": "p-rfi2",
  "assignedTo": {"kind":"contact","id":"ct-arch"},
  "distribution": [{"kind":"user","id":"00000000-0000-0000-0000-0000000003a3"}]}');
insert into public.rfis (id, project_id, data) values ('rfi-2', 'p-rfi', '{"seq": 1, "subject": "Rack power", "question": "Which circuit?", "status": "Draft", "assignedTo": {"kind":"user","id":"00000000-0000-0000-0000-0000000003a1"}, "distribution": []}');
reset role;
select pg_temp.expect((select seq from public.rfis where id = 'rfi-1') = 1, 'server numbers the first RFI 1, whatever the browser sent');
select pg_temp.expect((select (data ->> 'seq')::int from public.rfis where id = 'rfi-2') = 2, 'the next RFI is 2, in the record too');
select pg_temp.expect((select data ->> 'authorId' from public.rfis where id = 'rfi-1') = '00000000-0000-0000-0000-0000000003a2', 'author is the person who wrote it');
select pg_temp.expect((select data ->> 'projectId' from public.rfis where id = 'rfi-1') = 'p-rfi', 'record project follows the column');

select pg_temp.as_user('00000000-0000-0000-0000-0000000003a2');
update public.rfis set data = data || '{"seq": 9, "status": "Open", "authorId": "00000000-0000-0000-0000-0000000003a1"}' where id = 'rfi-1';
insert into public.workflow_messages (id, data) values ('wm-1', '{"itemKind":"rfi","itemId":"rfi-1","kind":"question","body":"Is there blocking?","author":{"kind":"user","id":"00000000-0000-0000-0000-0000000003a2"},"loggedById":"00000000-0000-0000-0000-0000000003a1","attachments":[],"createdAt":"2001-01-01T00:00:00.000Z"}');
insert into public.activity (id, data) values ('a-rfi1', '{"entity":"rfi","entityId":"rfi-1","projectId":"p-rfi2","issueId":"nope","action":"sent"}');
-- An answer that came by email, logged for the architect
insert into public.workflow_messages (id, data) values ('wm-2', '{"itemKind":"rfi","itemId":"rfi-1","kind":"answer","body":"Yes, 3/4 ply.","author":{"kind":"contact","id":"ct-arch"},"attachments":[]}');
select pg_temp.expect_fail($$insert into public.workflow_messages (id, data) values ('wm-x', '{"itemKind":"rfi","itemId":"rfi-1","kind":"note","body":"x","author":{"kind":"user","id":"00000000-0000-0000-0000-0000000003a2"},"attachments":[{"name":"a.pdf","url":"data:x"}]}')$$, 'attachments stay off');
select pg_temp.expect_fail($$insert into public.workflow_messages (id, data) values ('wm-y', '{"itemKind":"rfi","itemId":"rfi-404","kind":"note","body":"x","author":{"kind":"user","id":"00000000-0000-0000-0000-0000000003a2"}}')$$, 'entry on an RFI that does not exist');
select pg_temp.expect_fail($$update public.workflow_messages set data = data || '{"body":"changed"}' where id = 'wm-1'$$, 'thread entries cannot be edited');
delete from public.workflow_messages where id = 'wm-1';
reset role;
select pg_temp.expect((select seq from public.rfis where id = 'rfi-1') = 1, 'number never changes');
select pg_temp.expect((select data ->> 'authorId' from public.rfis where id = 'rfi-1') = '00000000-0000-0000-0000-0000000003a2', 'author never changes');
select pg_temp.expect((select data ->> 'status' from public.rfis where id = 'rfi-1') = 'Open', 'team member sends the RFI');
select pg_temp.expect((select data ->> 'loggedById' from public.workflow_messages where id = 'wm-1') is null, 'own entry has no logger');
select pg_temp.expect((select data ->> 'createdAt' from public.workflow_messages where id = 'wm-1') > '2026', 'entry time is the server''s');
select pg_temp.expect((select data ->> 'loggedById' from public.workflow_messages where id = 'wm-2') = '00000000-0000-0000-0000-0000000003a2', 'logged answer names who logged it');
select pg_temp.expect((select project_id from public.workflow_messages where id = 'wm-2') = 'p-rfi', 'entry project comes from the RFI');
select pg_temp.expect((select count(*) from public.workflow_messages where id = 'wm-1') = 1, 'thread entries cannot be deleted');
select pg_temp.expect((select project_id from public.activity where id = 'a-rfi1') = 'p-rfi', 'RFI history takes its project from the RFI');
select pg_temp.expect_fail($$update public.rfis set project_id = 'p-rfi2' where id = 'rfi-1'$$, 'project cannot change');

-- ---------- notices: sent reaches the copied staff and the PM, never the sender
select pg_temp.expect((select count(*) from public.notifications where kind = 'rfi_sent' and ref_id = 'rfi-1' and user_id = '00000000-0000-0000-0000-0000000003a1') = 1, 'PM hears an RFI was sent');
select pg_temp.expect((select count(*) from public.notifications where kind = 'rfi_sent' and ref_id = 'rfi-1' and user_id = '00000000-0000-0000-0000-0000000003a3') = 1, 'copied staff hear an RFI was sent');
select pg_temp.expect((select count(*) from public.notifications where ref_id = 'rfi-1' and user_id = '00000000-0000-0000-0000-0000000003a2') = 0, 'sender gets no notice');
select pg_temp.expect((select link from public.notifications where kind = 'rfi_sent' and ref_id = 'rfi-1' limit 1) = '/projects/p-rfi/rfis/rfi-1', 'notice links to the RFI');
select pg_temp.expect((select count(*) from public.notifications where ref_id = 'rfi-2') = 0, 'a draft notifies no one');

select pg_temp.as_user('00000000-0000-0000-0000-0000000003a1');
update public.rfis set data = data || '{"status": "Answered"}' where id = 'rfi-1';
reset role;
select pg_temp.expect((select count(*) from public.notifications where kind = 'rfi_answered' and ref_id = 'rfi-1' and user_id = '00000000-0000-0000-0000-0000000003a2') = 1, 'author hears it was answered');

-- ---------- staff on no team: read only
select pg_temp.as_user('00000000-0000-0000-0000-0000000003a3');
select pg_temp.expect((select count(*) from public.rfis where project_id = 'p-rfi') = 2, 'staff see every RFI');
select pg_temp.expect((select count(*) from public.workflow_messages where rfi_id = 'rfi-1') = 2, 'staff see the thread');
select pg_temp.expect((select count(*) from public.activity where id = 'a-rfi1') = 1, 'staff see RFI history');
select pg_temp.expect_fail($$insert into public.rfis (id, project_id, data) values ('rfi-s', 'p-rfi', '{"subject":"x","status":"Draft","assignedTo":{"kind":"contact","id":"ct-arch"}}')$$, 'staff off the team add an RFI');
select pg_temp.expect_fail($$insert into public.workflow_messages (id, data) values ('wm-s', '{"itemKind":"rfi","itemId":"rfi-1","kind":"response","body":"x","author":{"kind":"user","id":"00000000-0000-0000-0000-0000000003a3"}}')$$, 'staff off the team answer');
select pg_temp.expect_fail($$insert into public.activity (id, data) values ('a-rfis', '{"entity":"rfi","entityId":"rfi-1","action":"x"}')$$, 'staff off the team write RFI history');
update public.rfis set data = data || '{"subject":"Changed"}' where id = 'rfi-1';
delete from public.rfis where id = 'rfi-2';
reset role;
select pg_temp.expect((select data ->> 'subject' from public.rfis where id = 'rfi-1') = 'Display backing', 'staff off the team cannot edit an RFI');
select pg_temp.expect((select count(*) from public.rfis where id = 'rfi-2') = 1, 'staff off the team cannot delete a draft');

-- ---------- a schedule team lead off the team can edit
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
insert into public.rfis (id, project_id, data) values ('rfi-3', 'p-rfi', '{"subject":"Lead asks","status":"Draft","assignedTo":{"kind":"contact","id":"ct-arch"},"distribution":[]}');
reset role;
select pg_temp.expect((select seq from public.rfis where id = 'rfi-3') = 3, 'lead adds RFI-03');

-- ---------- deleting: only drafts, only the writer or an admin
select pg_temp.as_user('00000000-0000-0000-0000-0000000003a1');
delete from public.rfis where id = 'rfi-2';
delete from public.rfis where id = 'rfi-1';
reset role;
select pg_temp.expect((select count(*) from public.rfis where id = 'rfi-2') = 1, 'PM cannot delete someone else''s draft');
select pg_temp.expect((select count(*) from public.rfis where id = 'rfi-1') = 1, 'a sent RFI cannot be deleted');
select pg_temp.as_user('00000000-0000-0000-0000-0000000003a2');
delete from public.rfis where id = 'rfi-2';
reset role;
select pg_temp.expect((select count(*) from public.rfis where id = 'rfi-2') = 0, 'writer deletes their draft');
-- The next number after a deleted draft
select pg_temp.as_user('00000000-0000-0000-0000-0000000003a2');
insert into public.rfis (id, project_id, data) values ('rfi-4', 'p-rfi', '{"subject":"Next","status":"Draft","assignedTo":{"kind":"contact","id":"ct-arch"}}');
reset role;
select pg_temp.expect((select seq from public.rfis where id = 'rfi-4') = 4, 'a deleted draft keeps its number unused when it was not the last');
select pg_temp.expect_fail($$insert into public.rfis (id, project_id, data) values ('rfi-bad', 'p-rfi', '{"subject":"x","status":"Sent","assignedTo":{"kind":"contact","id":"ct-arch"}}')$$, 'unknown status');

-- ---------- outsiders and deactivated people: nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000003b1');
select pg_temp.expect((select count(*) from public.rfis) = 0, 'outside client sees no RFIs');
select pg_temp.expect((select count(*) from public.workflow_messages) = 0, 'outside client sees no RFI threads');
select pg_temp.expect_fail($$insert into public.rfis (id, project_id, data) values ('rfi-o', 'p-rfi', '{"subject":"x","status":"Draft","assignedTo":{"kind":"contact","id":"ct-arch"}}')$$, 'outside client adds an RFI');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000003a4');
select pg_temp.expect((select count(*) from public.rfis) = 0, 'deactivated staff see no RFIs');
select pg_temp.expect((select count(*) from public.workflow_messages) = 0, 'deactivated staff see no RFI threads');
reset role;
set role anon;
select pg_temp.expect_fail($$select count(*) from public.rfis$$, 'signed out visitors cannot read RFIs');
select pg_temp.expect_fail($$select count(*) from public.workflow_messages$$, 'signed out visitors cannot read RFI threads');
reset role;
