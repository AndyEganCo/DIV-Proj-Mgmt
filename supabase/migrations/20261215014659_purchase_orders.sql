-- Project purchase orders and shipment tracking on the beta (Andy, Dec 15).
--
-- D365 Items Required is the source of truth for POs, but it is not connected yet, so the
-- project team enters POs by hand: number, vendor, status, dates and items. Anyone on the team
-- adds tracking numbers to a PO; the app works out the carrier and links to its tracking page.
-- Later the D365 sync fills the same rows (data.fromIr) and forwarded vendor emails add tracking.
--
-- Three tables, mirroring the app's store: purchase_orders, po_lines and shipments.
--
-- Who:
--   * reading: anyone who can see the project (private.can_view: the team, admins, Div staff)
--   * adding, changing and deleting: the project team and leads (private.can_edit)
--   * outsiders (clients, contractors) read nothing (restrictive staff_only, as on every table)
--   * deactivated people get nothing (restrictive active_only)
--
-- The server owns:
--   * ids, author and times (private.stamp, private.stamp_data)
--   * po_id and project_id on lines and shipments, taken from data.poId and the PO row the
--     caller can see, never from the browser. A line or shipment cannot move to another PO.
--   * the PO number column (trimmed, upper case), unique per project, so forwarded emails can
--     find a PO by its number later
--   * the tracking column (upper case, no spaces) for the same reason
--   * field shapes and sizes (private.purchasing_check)
-- History rows about a PO or shipment take the project from that row (project_from_purchasing).
-- No notices or emails yet.

-- ---------------------------------------------------------------- tables
create table public.purchase_orders (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  number text not null,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create unique index purchase_orders_number_idx on public.purchase_orders (project_id, number);

create table public.po_lines (
  id text primary key check (length(id) between 1 and 64),
  po_id text not null references public.purchase_orders (id) on delete cascade,
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index po_lines_po_idx on public.po_lines (po_id);
create index po_lines_project_idx on public.po_lines (project_id);

create table public.shipments (
  id text primary key check (length(id) between 1 and 64),
  po_id text not null references public.purchase_orders (id) on delete cascade,
  project_id text not null references public.projects (id) on delete cascade,
  tracking text not null default '',
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index shipments_po_idx on public.shipments (po_id);
create index shipments_project_idx on public.shipments (project_id);
create index shipments_tracking_idx on public.shipments (tracking);

-- ---------------------------------------------------------------- shapes
create or replace function private.is_date_or_blank(v jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select v is null or jsonb_typeof(v) = 'null'
    or (jsonb_typeof(v) = 'string' and ((v #>> '{}') = '' or (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'))
$$;
revoke all on function private.is_date_or_blank(jsonb) from public, anon;
grant execute on function private.is_date_or_blank(jsonb) to authenticated;

create or replace function private.text_max(v jsonb, n int) returns boolean
language sql immutable set search_path = '' as $$
  select v is null or jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and length(v #>> '{}') <= n)
$$;
revoke all on function private.text_max(jsonb, int) from public, anon;
grant execute on function private.text_max(jsonb, int) to authenticated;

create or replace function private.purchasing_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  d jsonb := new.data;
begin
  if jsonb_typeof(d) is distinct from 'object' then raise exception 'data must be an object'; end if;
  if tg_table_name = 'purchase_orders' then
    if length(btrim(coalesce(d ->> 'number', ''))) not between 1 and 40 then raise exception 'PO number is missing or too long'; end if;
    if length(btrim(coalesce(d ->> 'vendor', ''))) not between 1 and 200 then raise exception 'Vendor is missing or too long'; end if;
    if (d ->> 'status') is not null and (d ->> 'status') not in ('Open order', 'Received', 'Invoiced', 'Canceled') then raise exception 'PO status is not valid'; end if;
    if not (private.is_date_or_blank(d -> 'orderedAt') and private.is_date_or_blank(d -> 'neededBy')) then raise exception 'PO dates must be YYYY-MM-DD'; end if;
    if not private.text_max(d -> 'notes', 4000) then raise exception 'PO notes are too long'; end if;
    new.number := upper(btrim(d ->> 'number'));
    new.data := d || jsonb_build_object('number', btrim(d ->> 'number'));
  elsif tg_table_name = 'po_lines' then
    if not private.text_max(d -> 'partNumber', 100) then raise exception 'Part number is too long'; end if;
    if length(btrim(coalesce(d ->> 'partNumber', '') || coalesce(d ->> 'description', ''))) = 0 then raise exception 'An item needs a part number or a description'; end if;
    if not private.text_max(d -> 'description', 500) then raise exception 'Item description is too long'; end if;
    if not private.text_max(d -> 'room', 100) then raise exception 'Room is too long'; end if;
    if jsonb_typeof(d -> 'qty') is distinct from 'number' or (d ->> 'qty')::numeric not between 0 and 100000 or (d ->> 'qty')::numeric % 1 <> 0 then raise exception 'Quantity must be a whole number'; end if;
    if jsonb_typeof(d -> 'receivedQty') is distinct from 'number' or (d ->> 'receivedQty')::numeric not between 0 and (d ->> 'qty')::numeric or (d ->> 'receivedQty')::numeric % 1 <> 0 then raise exception 'Received quantity must be a whole number up to the quantity'; end if;
  else
    if length(btrim(coalesce(d ->> 'carrier', ''))) not between 1 and 60 then raise exception 'Carrier is missing or too long'; end if;
    if coalesce(d ->> 'trackingNumber', '') !~ '^[A-Za-z0-9 -]{0,60}$' then raise exception 'Tracking number is not valid'; end if;
    if (d ->> 'status') not in ('Ordered', 'Shipped', 'In Transit', 'Delayed', 'Delivered', 'Received') or (d ->> 'status') is null then raise exception 'Shipment status is not valid'; end if;
    if not (private.is_date_or_blank(d -> 'shipDate') and private.is_date_or_blank(d -> 'eta') and private.is_date_or_blank(d -> 'deliveredDate')) then raise exception 'Shipment dates must be YYYY-MM-DD'; end if;
    if jsonb_typeof(d -> 'lineIds') is distinct from 'array' or jsonb_array_length(d -> 'lineIds') > 500 then raise exception 'Shipment items are not valid'; end if;
    if not private.text_max(d -> 'note', 1000) then raise exception 'Shipment note is too long'; end if;
    new.tracking := upper(regexp_replace(coalesce(d ->> 'trackingNumber', ''), '[\s-]', '', 'g'));
  end if;
  return new;
end $$;
revoke all on function private.purchasing_check() from public, anon, authenticated;

-- Lines and shipments belong to the PO in data.poId. Runs as the caller: a PO they cannot see
-- leaves po_id empty and the row is refused.
create or replace function private.po_child_link() returns trigger
language plpgsql set search_path = '' as $$
declare
  po text := new.data ->> 'poId';
begin
  if tg_op = 'UPDATE' and po is distinct from old.po_id then raise exception 'An item or shipment cannot move to another PO'; end if;
  new.po_id := (select p.id from public.purchase_orders p where p.id = po);
  new.project_id := (select p.project_id from public.purchase_orders p where p.id = po);
  if new.po_id is null then raise exception 'PO not found'; end if;
  if tg_op = 'UPDATE' and new.project_id is distinct from old.project_id then raise exception 'project cannot change'; end if;
  return new;
end $$;
revoke all on function private.po_child_link() from public, anon, authenticated;

-- ---------------------------------------------------------------- triggers
create trigger a_project_fixed before update on public.purchase_orders for each row execute function private.project_fixed();
create trigger a_po_link before insert or update on public.po_lines for each row execute function private.po_child_link();
create trigger a_po_link before insert or update on public.shipments for each row execute function private.po_child_link();
create trigger b_stamp_data before insert or update on public.purchase_orders for each row execute function private.stamp_data('createdById', '');
create trigger b_stamp_data before insert or update on public.po_lines for each row execute function private.stamp_data('', '');
create trigger b_stamp_data before insert or update on public.shipments for each row execute function private.stamp_data('createdById', '');
create trigger c_check before insert or update on public.purchase_orders for each row execute function private.purchasing_check();
create trigger c_check before insert or update on public.po_lines for each row execute function private.purchasing_check();
create trigger c_check before insert or update on public.shipments for each row execute function private.purchasing_check();
create trigger stamp before insert or update on public.purchase_orders for each row execute function private.stamp();
create trigger stamp before insert or update on public.po_lines for each row execute function private.stamp();
create trigger stamp before insert or update on public.shipments for each row execute function private.stamp();

-- History rows about a PO or a shipment take its project, never the browser's. Runs as the
-- caller. A row that is already deleted (history of the delete itself) keeps the project the
-- browser sent; the activity insert policy still checks the caller can edit that project.
create or replace function private.project_from_purchasing() returns trigger
language plpgsql set search_path = '' as $$
declare
  pid text;
begin
  if new.data ->> 'entity' = 'purchaseOrder' then
    pid := (select p.project_id from public.purchase_orders p where p.id = new.data ->> 'entityId');
    new.project_id := coalesce(pid, new.project_id);
  elsif new.data ->> 'entity' = 'shipment' then
    pid := (select s.project_id from public.shipments s where s.id = new.data ->> 'entityId');
    new.project_id := coalesce(pid, new.project_id);
  end if;
  return new;
end $$;
revoke all on function private.project_from_purchasing() from public, anon, authenticated;
create trigger a_project_from_purchasing before insert on public.activity for each row execute function private.project_from_purchasing();

-- ---------------------------------------------------------------- row level security
do $$
declare t text;
begin
  foreach t in array array['purchase_orders', 'po_lines', 'shipments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.can_view(project_id))', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can_edit(project_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.can_edit(project_id)) with check (private.can_edit(project_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can_edit(project_id))', t || '_delete', t);
    execute format('create policy active_only on public.%I as restrictive for all to authenticated using ((select private.is_active())) with check ((select private.is_active()))', t);
    execute format('create policy staff_only on public.%I as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()))', t);
  end loop;
end $$;
