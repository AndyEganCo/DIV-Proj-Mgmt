-- Forwarded vendor emails (project_emails migration). Only the Edge Function writes them; the
-- project's viewers read them, its team marks them handled, admins own the inbox.
\set ON_ERROR_STOP on

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  execute 'set role authenticated';
end $$;
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', false);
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
-- e1 PM on the team, e2 staff off the team, e3 client on the team, e4 deactivated member
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000ee1', 'em.pm@onediversified.com'),
  ('00000000-0000-0000-0000-000000000ee2', 'em.staff@onediversified.com'),
  ('00000000-0000-0000-0000-000000000ee3', 'em.client@example.com'),
  ('00000000-0000-0000-0000-000000000ee4', 'em.gone@onediversified.com');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values ('p-em', '{"number":"HOWATLAN-0098700","name":"Emails"}'), ('p-em2', '{"number":"HOWATLAN-0098701","name":"Other"}');
insert into public.project_members (id, data) values
  ('p-em:pm', '{"projectId":"p-em","userId":"00000000-0000-0000-0000-000000000ee1","role":"pm"}'),
  ('p-em:cl', '{"projectId":"p-em","userId":"00000000-0000-0000-0000-000000000ee3","role":"client"}'),
  ('p-em:gone', '{"projectId":"p-em","userId":"00000000-0000-0000-0000-000000000ee4","role":"de"}');
reset role;
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-000000000ee4';

-- ---------- the Edge Function files one email under the project and one in the inbox
select pg_temp.as_service();
insert into public.project_emails (id, provider_id, project_id, project_ref, sender_id, from_address, subject, body_text, found, attachments) values
  ('10000000-0000-0000-0000-000000000001', 're-1', 'p-em', 'HOWATLAN-0098700', '00000000-0000-0000-0000-000000000ee1', 'em.pm@onediversified.com', 'FW: Shipped HOWATLAN-0098700 PO 4501', 'Tracking 1Z999AA10123456784', '{"tracking":[{"number":"1Z999AA10123456784","carrier":"UPS"}],"poNumbers":["4501"]}', '[{"name":"slip.pdf","path":"10000000-0000-0000-0000-000000000001/1-slip.pdf","size":10,"type":"application/pdf"}]'),
  ('10000000-0000-0000-0000-000000000002', 're-2', null, 'HOWATLAN-0000001', '00000000-0000-0000-0000-000000000ee1', 'em.pm@onediversified.com', 'FW: Shipped, wrong number', '', '{}', '[]');
insert into storage.objects (bucket_id, name) values
  ('project-emails', '10000000-0000-0000-0000-000000000001/1-slip.pdf'),
  ('project-emails', '10000000-0000-0000-0000-000000000002/1-other.pdf');
select pg_temp.expect_fail($$insert into public.project_emails (provider_id, from_address) values ('re-1', 'x@onediversified.com')$$, 'same provider email twice');

-- ---------- browsers never insert
select pg_temp.as_user('00000000-0000-0000-0000-000000000ee1');
select pg_temp.expect_fail($$insert into public.project_emails (provider_id, project_id, from_address) values ('re-x', 'p-em', 'a@onediversified.com')$$, 'team member inserts an email');
select pg_temp.expect_fail($$insert into storage.objects (bucket_id, name) values ('project-emails', '10000000-0000-0000-0000-000000000001/2-x.pdf')$$, 'team member uploads an email file');

-- ---------- the team reads and handles their project's email, not the inbox
select pg_temp.expect((select count(*) from public.project_emails) = 1, 'team member sees only the project email');
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'project-emails') = 1, 'team member reads only that email''s files');
update public.project_emails set status = 'done' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.expect_fail($$update public.project_emails set subject = 'changed' where id = '10000000-0000-0000-0000-000000000001'$$, 'team member edits the subject');
select pg_temp.expect_fail($$update public.project_emails set project_id = 'p-em2' where id = '10000000-0000-0000-0000-000000000001'$$, 'team member moves an email to another project');
delete from public.project_emails where id = '10000000-0000-0000-0000-000000000001';
reset role;
select pg_temp.expect((select status from public.project_emails where id = '10000000-0000-0000-0000-000000000001') = 'done', 'team member marks an email done');
select pg_temp.expect((select handled_by from public.project_emails where id = '10000000-0000-0000-0000-000000000001') = '00000000-0000-0000-0000-000000000ee1', 'server stamps who handled it');
select pg_temp.expect((select count(*) from public.project_emails where id = '10000000-0000-0000-0000-000000000001') = 1, 'team member cannot delete an email');

-- ---------- staff off the team read it but cannot handle it
select pg_temp.as_user('00000000-0000-0000-0000-000000000ee2');
select pg_temp.expect((select count(*) from public.project_emails) = 1, 'staff off the team read project email');
update public.project_emails set status = 'dismissed' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'project-emails') = 1, 'staff read files of email they can see');
reset role;
select pg_temp.expect((select status from public.project_emails where id = '10000000-0000-0000-0000-000000000001') = 'done', 'staff off the team cannot change status');

-- ---------- clients, deactivated people and signed out visitors get nothing
select pg_temp.as_user('00000000-0000-0000-0000-000000000ee3');
select pg_temp.expect((select count(*) from public.project_emails) = 0, 'client on the team sees no email');
select pg_temp.expect((select count(*) from storage.objects where bucket_id = 'project-emails') = 0, 'client reads no email files');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-000000000ee4');
select pg_temp.expect((select count(*) from public.project_emails) = 0, 'deactivated member sees no email');
reset role;
set role anon;
select pg_temp.expect_fail($$select count(*) from public.project_emails$$, 'signed out visitor reads email');
reset role;

-- ---------- the admin works the inbox: files an email under a project
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.project_emails where project_id is null) = 1, 'admin sees the inbox');
update public.project_emails set project_id = 'p-em2' where id = '10000000-0000-0000-0000-000000000002';
reset role;
select pg_temp.expect((select project_id from public.project_emails where id = '10000000-0000-0000-0000-000000000002') = 'p-em2', 'admin files an inbox email');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from storage.objects where bucket_id = 'project-emails' and name like '10000000-0000-0000-0000-000000000002/%';
delete from public.project_emails where id = '10000000-0000-0000-0000-000000000002';
reset role;
select pg_temp.expect((select count(*) from public.project_emails where id = '10000000-0000-0000-0000-000000000002') = 0, 'admin deletes an email');

-- ---------- emails add the PO and tracking they name (shipments_without_po migration)
select pg_temp.as_service();
insert into public.project_emails (id, provider_id, project_id, project_ref, sender_id, from_address, subject, found) values
  ('10000000-0000-0000-0000-000000000003', 're-3', 'p-em', 'HOWATLAN-0098700', '00000000-0000-0000-0000-000000000ee1', 'em.pm@onediversified.com', 'FW: SMF cards', '{"tracking":[{"number":"1Z9370170101469031","carrier":"UPS"},{"number":"880160139960","carrier":"FedEx"}],"poNumbers":["PO-000333267","4501"]}'),
  ('10000000-0000-0000-0000-000000000004', 're-4', 'p-em', 'HOWATLAN-0098700', '00000000-0000-0000-0000-000000000ee2', 'em.staff@onediversified.com', 'FW: from staff off the team', '{"tracking":[{"number":"1Z9370170101469099","carrier":"UPS"}],"poNumbers":["PO-000444444"]}');
select public.email_auto_file('10000000-0000-0000-0000-000000000003', array['PO-000333267', '4501', 'PO-12'], 'Yamaha');
select pg_temp.expect((select count(*) from public.purchase_orders where project_id = 'p-em' and number = 'PO-000333267' and data ->> 'vendor' = 'Yamaha' and data ->> 'createdById' = '00000000-0000-0000-0000-000000000ee1') = 1, 'email adds its PO- number as a PO, made by the sender');
select pg_temp.expect((select count(*) from public.purchase_orders where project_id = 'p-em') = 1, 'numbers not written as PO- are not added');
select pg_temp.expect((select count(*) from public.shipments s join public.purchase_orders p on p.id = s.po_id where p.number = 'PO-000333267' and s.data ->> 'sourceEmailId' = '10000000-0000-0000-0000-000000000003') = 2, 'email adds its tracking to that PO');
select public.email_auto_file('10000000-0000-0000-0000-000000000003', array['PO-000333267'], 'Yamaha');
select pg_temp.expect((select count(*) from public.shipments where project_id = 'p-em') = 2 and (select count(*) from public.purchase_orders where project_id = 'p-em') = 1, 'running it again adds nothing twice');
select public.email_auto_file('10000000-0000-0000-0000-000000000004', array['PO-000444444'], null);
select pg_temp.expect((select count(*) from public.purchase_orders where number = 'PO-000444444') = 0 and (select count(*) from public.shipments where tracking = '1Z9370170101469099') = 0, 'nothing added for a sender who cannot change the project');
update public.project_emails set found = '{"tracking":[{"number":"9400111899223197428490","carrier":"USPS"}]}' where id = '10000000-0000-0000-0000-000000000004';
update public.project_emails set sender_id = '00000000-0000-0000-0000-000000000ee1' where id = '10000000-0000-0000-0000-000000000004';
select public.email_auto_file('10000000-0000-0000-0000-000000000004', '{}', null);
select pg_temp.expect((select po_id is null and project_id = 'p-em' from public.shipments where tracking = '9400111899223197428490'), 'tracking with no PO in the email goes on the project with no PO');
select pg_temp.as_user('00000000-0000-0000-0000-000000000ee1');
select pg_temp.expect_fail($$select public.email_auto_file('10000000-0000-0000-0000-000000000003', '{}', null)$$, 'browsers cannot call email_auto_file');
reset role;

\echo 'project email RLS tests passed'
