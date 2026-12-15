-- Tracking numbers without a PO (Andy, Dec 15): a vendor or our own fab shop ships something
-- that has no PO in the hub yet. The person confirms they want it without a PO, and can link it
-- to a PO on the same project later.
--
--   * shipments.po_id may be empty. A shipment with a PO still takes po_id and project_id from
--     the PO (data.poId), as before.
--   * a shipment with no PO keeps the project_id the browser sends; the insert policy already
--     checks the person can edit that project.
--   * a shipment with no PO can be linked to a PO on the same project, once. It never moves to
--     another PO, back to no PO, or to another project.

alter table public.shipments alter column po_id drop not null;

create or replace function private.po_child_link() returns trigger
language plpgsql set search_path = '' as $$
declare
  po text := nullif(new.data ->> 'poId', '');
  po_project text;
begin
  if tg_table_name = 'shipments' and po is null then
    if tg_op = 'UPDATE' and old.po_id is not null then raise exception 'A shipment cannot leave its PO'; end if;
    new.po_id := null;
    if new.project_id is null then raise exception 'A shipment with no PO needs a project'; end if;
    if tg_op = 'UPDATE' and new.project_id is distinct from old.project_id then raise exception 'project cannot change'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.po_id is not null and po is distinct from old.po_id then
    raise exception 'An item or shipment cannot move to another PO';
  end if;
  select p.id, p.project_id into new.po_id, po_project from public.purchase_orders p where p.id = po;
  if new.po_id is null then raise exception 'PO not found'; end if;
  -- Linking a shipment that had no PO: the PO must be on the shipment's own project
  if tg_op = 'UPDATE' and po_project is distinct from old.project_id then raise exception 'project cannot change'; end if;
  new.project_id := po_project;
  return new;
end $$;
revoke all on function private.po_child_link() from public, anon, authenticated;

-- ---------------------------------------------------------------- forwarded emails add by themselves
-- Andy (Dec 15): when a forwarded email names a PO as PO-0012345, add that PO to the project, and
-- add the tracking numbers the receiver is sure of. Called only by the Edge Function
-- inbound-email (service role) right after it files an email under a project.
--
-- Everything is added as the person who forwarded the email (they are stamped as creator), and
-- only when that person can change the project (private.can_edit). Otherwise nothing is added
-- and the Shipping tab offers the numbers as one click suggestions, as before.
--   * a PO number already on the project (PO-000123 and 123 count as the same) is used as is
--   * a new PO gets the vendor the function found in the chain, or "Vendor to confirm"
--   * a tracking number already on the project is skipped
--   * tracking goes on the PO when the email names exactly one, else on the project with no PO
create or replace function public.email_auto_file(p_email uuid, p_po_numbers text[], p_vendor text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.project_emails;
  norm_found text;
  po_ids text[] := '{}';
  added_pos text[] := '{}';
  added_tracking text[] := '{}';
  po_id text;
  n text;
  t jsonb;
  sid text;
  day text;
begin
  select * into e from public.project_emails where id = p_email;
  if e.id is null or e.project_id is null or e.sender_id is null then return jsonb_build_object('skipped', 'no project'); end if;
  -- Act as the person who forwarded it, for the stamps and the rights check
  perform set_config('request.jwt.claim.sub', e.sender_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', e.sender_id::text, 'role', 'authenticated')::text, true);
  if not private.can_edit(e.project_id) then return jsonb_build_object('skipped', 'sender cannot change the project'); end if;
  day := to_char(e.received_at at time zone 'UTC', 'YYYY-MM-DD');

  foreach n in array (coalesce(p_po_numbers, '{}'))[1:3] loop
    n := upper(btrim(n));
    continue when n !~ '^PO-\d{4,30}$';
    norm_found := ltrim(regexp_replace(n, '^PO-', ''), '0');
    select p.id into po_id from public.purchase_orders p
      where p.project_id = e.project_id
        and ltrim(regexp_replace(regexp_replace(p.number, '^P\.?O\.?[-\s#]*', ''), '[\s-]', '', 'g'), '0') = norm_found
      limit 1;
    if po_id is null then
      po_id := 'po-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
      insert into public.purchase_orders (id, project_id, data) values (po_id, e.project_id, jsonb_build_object(
        'id', po_id, 'projectId', e.project_id, 'number', n,
        'vendor', coalesce(nullif(left(btrim(p_vendor), 200), ''), 'Vendor to confirm'),
        'status', 'Open order', 'orderedAt', '', 'neededBy', '',
        'notes', left('Added from a forwarded email: ' || e.subject, 4000)));
      insert into public.activity (id, project_id, data) values ('a-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), e.project_id,
        jsonb_build_object('entity', 'purchaseOrder', 'entityId', po_id, 'action', 'added ' || n || ' from a forwarded email', 'at', now()));
      added_pos := added_pos || n;
    end if;
    if not po_id = any(po_ids) then po_ids := po_ids || po_id; end if;
    po_id := null;
  end loop;

  for t in select * from jsonb_array_elements(coalesce(e.found -> 'tracking', '[]'::jsonb)) limit 10 loop
    n := upper(regexp_replace(coalesce(t ->> 'number', ''), '[\s-]', '', 'g'));
    continue when n !~ '^[A-Z0-9]{8,40}$' or coalesce(t ->> 'carrier', '') = '';
    continue when exists (select 1 from public.shipments s where s.project_id = e.project_id and s.tracking = n);
    sid := 'sh-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
    insert into public.shipments (id, project_id, data) values (sid, e.project_id, jsonb_build_object(
      'id', sid, 'projectId', e.project_id,
      'poId', case when cardinality(po_ids) = 1 then po_ids[1] end,
      'carrier', left(t ->> 'carrier', 60), 'trackingNumber', n, 'status', 'Shipped',
      'shipDate', day, 'eta', null, 'deliveredDate', null, 'lineIds', '[]'::jsonb,
      'receivedById', null, 'sourceEmailId', e.id::text,
      'note', left('From a forwarded email: ' || e.subject, 1000)));
    insert into public.activity (id, project_id, data) values ('a-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), e.project_id,
      jsonb_build_object('entity', 'shipment', 'entityId', sid, 'action', 'added tracking ' || (t ->> 'carrier') || ' ' || n || ' from a forwarded email', 'at', now()));
    added_tracking := added_tracking || n;
  end loop;

  return jsonb_build_object('pos', to_jsonb(added_pos), 'tracking', to_jsonb(added_tracking));
end $$;
revoke all on function public.email_auto_file(uuid, text[], text) from public, anon, authenticated;
grant execute on function public.email_auto_file(uuid, text[], text) to service_role;
