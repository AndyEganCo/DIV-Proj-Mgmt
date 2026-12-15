-- Project purchase orders, PO items and shipments (purchase_orders migration). Staff see them,
-- the team writes them, lines and shipments take their PO and project from the server.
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
-- c1 PM on the team, c2 install lead on the team, c3 staff off the team, c4 deactivated member,
-- c5 client on the team
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000009c1', 'po.pm@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009c2', 'po.lead@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009c3', 'po.staff@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009c4', 'po.gone@onediversified.com'),
  ('00000000-0000-0000-0000-0000000009c5', 'po.client@example.com');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.projects (id, data) values ('p-po', '{"number":"HOWATLAN-0099400","name":"Purchasing"}'), ('p-po2', '{"number":"HOWATLAN-0099401","name":"Other"}');
insert into public.project_members (id, data) values
  ('p-po:pm', '{"projectId":"p-po","userId":"00000000-0000-0000-0000-0000000009c1","role":"pm"}'),
  ('p-po:lead', '{"projectId":"p-po","userId":"00000000-0000-0000-0000-0000000009c2","role":"lead"}'),
  ('p-po:gone', '{"projectId":"p-po","userId":"00000000-0000-0000-0000-0000000009c4","role":"de"}'),
  ('p-po:cl', '{"projectId":"p-po","userId":"00000000-0000-0000-0000-0000000009c5","role":"client"}');
reset role;
update public.profiles set data = data || '{"deactivated":true}' where id = '00000000-0000-0000-0000-0000000009c4';

-- ---------- the PM adds a PO with two items
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
insert into public.purchase_orders (id, project_id, data) values ('po-1', 'p-po',
  '{"number":" po-4501 ","vendor":"Shure","status":"Open order","orderedAt":"2026-12-01","neededBy":"2027-01-10","createdById":"00000000-0000-0000-0000-0000000009c2"}');
select pg_temp.expect((select number from public.purchase_orders where id = 'po-1') = 'PO-4501', 'PO number column is trimmed and upper case');
select pg_temp.expect((select data ->> 'number' from public.purchase_orders where id = 'po-1') = 'po-4501', 'record keeps the number as typed, trimmed');
select pg_temp.expect((select data ->> 'createdById' from public.purchase_orders where id = 'po-1') = '00000000-0000-0000-0000-0000000009c1', 'server stamps who added the PO');
insert into public.po_lines (id, data) values
  ('pl-1', '{"poId":"po-1","partNumber":"ULXD4Q","description":"Quad receiver","qty":2,"receivedQty":0,"room":"FOH"}'),
  ('pl-2', '{"poId":"po-1","partNumber":"","description":"Antenna kit","qty":1,"receivedQty":0,"room":""}');
select pg_temp.expect((select project_id from public.po_lines where id = 'pl-1') = 'p-po', 'item takes the project from its PO');
select pg_temp.expect((select po_id from public.po_lines where id = 'pl-1') = 'po-1', 'item takes po_id from data');
-- Bad rows
select pg_temp.expect_fail($$insert into public.purchase_orders (id, project_id, data) values ('po-dup', 'p-po', '{"number":"PO-4501","vendor":"Other"}')$$, 'same PO number twice on a project');
select pg_temp.expect_fail($$insert into public.purchase_orders (id, project_id, data) values ('po-bad', 'p-po', '{"number":"","vendor":"Shure"}')$$, 'PO without a number');
select pg_temp.expect_fail($$insert into public.purchase_orders (id, project_id, data) values ('po-bad', 'p-po', '{"number":"PO-1","vendor":"Shure","status":"Lost"}')$$, 'unknown PO status');
select pg_temp.expect_fail($$insert into public.purchase_orders (id, project_id, data) values ('po-bad', 'p-po', '{"number":"PO-1","vendor":"Shure","neededBy":"soon"}')$$, 'needed by is not a date');
select pg_temp.expect_fail($$insert into public.po_lines (id, data) values ('pl-bad', '{"poId":"po-1","partNumber":"X","qty":1.5,"receivedQty":0}')$$, 'fractional quantity');
select pg_temp.expect_fail($$insert into public.po_lines (id, data) values ('pl-bad', '{"poId":"po-1","partNumber":"X","qty":1,"receivedQty":2}')$$, 'received more than ordered');
select pg_temp.expect_fail($$insert into public.po_lines (id, data) values ('pl-bad', '{"poId":"po-nope","partNumber":"X","qty":1,"receivedQty":0}')$$, 'item on a PO that does not exist');
reset role;

-- ---------- the install lead adds tracking; the server keeps a matchable tracking column
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c2');
insert into public.shipments (id, data) values ('sh-1',
  '{"poId":"po-1","carrier":"UPS","trackingNumber":"1z 999 aa1 0123456784","status":"In Transit","shipDate":"2026-12-10","eta":"2026-12-18","deliveredDate":null,"lineIds":["pl-1"]}');
select pg_temp.expect((select tracking from public.shipments where id = 'sh-1') = '1Z999AA10123456784', 'tracking column is upper case without spaces');
select pg_temp.expect((select project_id from public.shipments where id = 'sh-1') = 'p-po', 'shipment takes the project from its PO');
select pg_temp.expect_fail($$insert into public.shipments (id, data) values ('sh-bad', '{"poId":"po-1","carrier":"UPS","trackingNumber":"<script>","status":"Shipped","lineIds":[]}')$$, 'tracking number with odd characters');
select pg_temp.expect_fail($$insert into public.shipments (id, data) values ('sh-bad', '{"poId":"po-1","carrier":"UPS","trackingNumber":"1Z1","status":"Lost","lineIds":[]}')$$, 'unknown shipment status');
select pg_temp.expect_fail($$insert into public.shipments (id, data) values ('sh-bad', '{"poId":"po-1","carrier":"","trackingNumber":"1Z1","status":"Shipped","lineIds":[]}')$$, 'shipment without a carrier');
update public.shipments set data = data || '{"status":"Delivered","deliveredDate":"2026-12-17"}' where id = 'sh-1';
-- History about the shipment takes the shipment's project, not the one the browser sends
insert into public.activity (id, project_id, data) values ('a-sh-1', 'p-po2', '{"entity":"shipment","entityId":"sh-1","action":"updated","field":"status","oldValue":"In Transit","newValue":"Delivered","at":"2026-12-17T10:00:00Z"}');
reset role;
select pg_temp.expect((select data ->> 'status' from public.shipments where id = 'sh-1') = 'Delivered', 'team member updates a shipment');
select pg_temp.expect((select project_id from public.activity where id = 'a-sh-1') = 'p-po', 'shipment history takes the shipment project');

-- ---------- tracking with no PO (shipments_without_po)
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c2');
insert into public.shipments (id, project_id, data) values ('sh-np', 'p-po', '{"projectId":"p-po","carrier":"FedEx","trackingNumber":"880160139960","status":"Shipped","lineIds":[]}');
select pg_temp.expect((select po_id is null and project_id = 'p-po' from public.shipments where id = 'sh-np'), 'team member adds tracking with no PO');
select pg_temp.expect_fail($$insert into public.shipments (id, data) values ('sh-np2', '{"carrier":"FedEx","trackingNumber":"880160139961","status":"Shipped","lineIds":[]}')$$, 'tracking with no PO and no project');
select pg_temp.expect_fail($$insert into public.shipments (id, project_id, data) values ('sh-np3', 'p-po2', '{"carrier":"FedEx","trackingNumber":"880160139962","status":"Shipped","lineIds":[]}')$$, 'tracking with no PO on a project the person cannot edit');
select pg_temp.expect_fail($$update public.shipments set project_id = 'p-po2' where id = 'sh-np'$$, 'move a no PO shipment to another project');
update public.shipments set data = data || '{"poId":"po-1"}' where id = 'sh-np';
select pg_temp.expect((select po_id = 'po-1' and project_id = 'p-po' from public.shipments where id = 'sh-np'), 'link a no PO shipment to a PO on its project');
select pg_temp.expect_fail($$update public.shipments set data = data - 'poId' where id = 'sh-np'$$, 'take a shipment off its PO');
delete from public.shipments where id = 'sh-np';
reset role;

-- ---------- a shipment or item cannot move to a PO on another project
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.purchase_orders (id, project_id, data) values ('po-x', 'p-po2', '{"number":"PO-4501","vendor":"Other"}'); -- the same number on another project is fine
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
select pg_temp.expect_fail($$update public.shipments set data = data || '{"poId":"po-x"}' where id = 'sh-1'$$, 'move a shipment to another PO');
insert into public.shipments (id, project_id, data) values ('sh-np4', 'p-po', '{"carrier":"UPS","trackingNumber":"1Z5","status":"Shipped","lineIds":[]}');
select pg_temp.expect_fail($$update public.shipments set data = data || '{"poId":"po-x"}' where id = 'sh-np4'$$, 'link a no PO shipment to a PO on another project');
delete from public.shipments where id = 'sh-np4';
select pg_temp.expect_fail($$update public.po_lines set data = data || '{"poId":"po-x"}' where id = 'pl-1'$$, 'move an item to another PO');
select pg_temp.expect_fail($$update public.purchase_orders set project_id = 'p-po2' where id = 'po-1'$$, 'move a PO to another project');
reset role;

-- ---------- staff off the team: sees, changes nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c3');
select pg_temp.expect((select count(*) from public.purchase_orders where id = 'po-1') = 1, 'staff sees POs on a project they are not on');
select pg_temp.expect((select count(*) from public.shipments where id = 'sh-1') = 1, 'staff sees shipments on a project they are not on');
select pg_temp.expect_fail($$insert into public.purchase_orders (id, project_id, data) values ('po-s', 'p-po', '{"number":"PO-7","vendor":"Shure"}')$$, 'staff off the team adds a PO');
select pg_temp.expect_fail($$insert into public.shipments (id, data) values ('sh-s', '{"poId":"po-1","carrier":"UPS","trackingNumber":"1Z2","status":"Shipped","lineIds":[]}')$$, 'staff off the team adds tracking');
update public.shipments set data = data || '{"status":"Received"}' where id = 'sh-1';
delete from public.po_lines where id = 'pl-2';
delete from public.purchase_orders where id = 'po-1';
reset role;
select pg_temp.expect((select data ->> 'status' from public.shipments where id = 'sh-1') = 'Delivered', 'staff off the team cannot change a shipment');
select pg_temp.expect((select count(*) from public.po_lines where id = 'pl-2') = 1, 'staff off the team cannot delete an item');
select pg_temp.expect((select count(*) from public.purchase_orders where id = 'po-1') = 1, 'staff off the team cannot delete a PO');

-- ---------- outsiders, deactivated people and signed out visitors get nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c5');
select pg_temp.expect((select count(*) from public.purchase_orders) = 0, 'client on the team sees no POs');
select pg_temp.expect((select count(*) from public.shipments) = 0, 'client on the team sees no shipments');
select pg_temp.expect_fail($$insert into public.purchase_orders (id, project_id, data) values ('po-c', 'p-po', '{"number":"PO-8","vendor":"Shure"}')$$, 'client adds a PO');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c4');
select pg_temp.expect((select count(*) from public.po_lines) = 0, 'deactivated member sees no items');
update public.purchase_orders set data = data || '{"vendor":"Changed"}' where id = 'po-1';
reset role;
select pg_temp.expect((select data ->> 'vendor' from public.purchase_orders where id = 'po-1') = 'Shure', 'deactivated member cannot edit');
set role anon;
select pg_temp.expect_fail($$select count(*) from public.purchase_orders$$, 'signed out visitor reads POs');
select pg_temp.expect_fail($$select count(*) from public.shipments$$, 'signed out visitor reads shipments');
reset role;

-- ---------- deleting a PO takes its items and shipments with it
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
delete from public.purchase_orders where id = 'po-1';
reset role;
select pg_temp.expect((select count(*) from public.po_lines where po_id = 'po-1') = 0, 'items go with their PO');
select pg_temp.expect((select count(*) from public.shipments where po_id = 'po-1') = 0, 'shipments go with their PO');

-- History of the delete keeps the project sent, still checked against the caller's rights
select pg_temp.as_user('00000000-0000-0000-0000-0000000009c1');
insert into public.activity (id, project_id, data) values ('a-po-del', 'p-po', '{"entity":"purchaseOrder","entityId":"po-1","action":"deleted PO-4501 from Shure","at":"2026-12-17T10:00:00Z"}');
select pg_temp.expect_fail($$insert into public.activity (id, project_id, data) values ('a-po-del2', 'p-po2', '{"entity":"purchaseOrder","entityId":"po-gone","action":"deleted","at":"2026-12-17T10:00:00Z"}')$$, 'history of a deleted PO on a project the caller cannot edit');
reset role;
select pg_temp.expect((select project_id from public.activity where id = 'a-po-del') = 'p-po', 'delete history keeps its project');

\echo 'purchasing RLS tests passed'
