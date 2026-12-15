-- RFIs on real data: the project RFI log, each RFI's thread of questions and answers, and its
-- history. Same rules as issues (staff_see_all_projects):
--   * reading: private.can_view (the project team, admins, and every active Diversified staff member)
--   * adding and changing: private.can_edit (the team, admins, directors and VPs, schedule team leads)
--   * deleting: only a draft, by whoever wrote it or an admin
--   * signed out visitors and deactivated people get nothing (active_only, no anon grants)
-- The server owns everything a browser could fake: the RFI number (RFI-NN, one per project, given
-- out in order under a lock), the author, who logged an answer, and when each entry was written.
-- Thread entries are never edited or deleted from the browser. Attachments stay off until they have
-- their own private Storage bucket.

-- ---------------------------------------------------------------- RFIs
create table public.rfis (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  -- RFI-NN. Set by the server, never changes.
  seq int not null check (seq > 0),
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (project_id, seq),
  constraint rfis_status check (data ->> 'status' in ('Draft', 'Open', 'Answered', 'Closed', 'Void')),
  constraint rfis_subject check (length(coalesce(data ->> 'subject', '')) between 1 and 300),
  constraint rfis_parties check (
    jsonb_typeof(data -> 'assignedTo') = 'object' and data -> 'assignedTo' ->> 'kind' in ('user', 'contact')
    and coalesce(jsonb_typeof(data -> 'distribution'), 'array') = 'array')
);
create index rfis_created_by_idx on public.rfis (created_by);

-- The next number for a project. Two people saving at once wait on the same lock, so they cannot
-- both get RFI-07. Runs as the owner so a number is never reused, whoever is saving.
create or replace function private.rfi_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('rfi:' || new.project_id, 0));
    new.seq := coalesce((select max(r.seq) from public.rfis r where r.project_id = new.project_id), 0) + 1;
  else
    if new.project_id is distinct from old.project_id then raise exception 'project cannot change'; end if;
    new.seq := old.seq;
  end if;
  new.data := new.data || jsonb_build_object('seq', new.seq);
  return new;
end $$;
revoke all on function private.rfi_fields() from public, anon, authenticated;

create trigger stamp before insert or update on public.rfis for each row execute function private.stamp();
create trigger b_stamp_data before insert or update on public.rfis for each row execute function private.stamp_data('authorId', '');
create trigger c_rfi_fields before insert or update on public.rfis for each row execute function private.rfi_fields();

alter table public.rfis enable row level security;
revoke all on public.rfis from anon;
revoke truncate, references, trigger on public.rfis from authenticated;

create policy rfis_read on public.rfis for select to authenticated using (private.can_view(project_id));
create policy rfis_insert on public.rfis for insert to authenticated with check (private.can_edit(project_id));
create policy rfis_update on public.rfis for update to authenticated
  using (private.can_edit(project_id)) with check (private.can_edit(project_id));
create policy rfis_delete on public.rfis for delete to authenticated
  using (private.can_edit(project_id) and data ->> 'status' = 'Draft' and (created_by = (select auth.uid()) or private.is_admin()));
create policy active_only on public.rfis as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

-- ---------------------------------------------------------------- thread entries
-- Questions, answers, responses and notes on an RFI. Submittals can share this table later.
create table public.workflow_messages (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  rfi_id text not null references public.rfis (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint workflow_messages_kind check (data ->> 'itemKind' = 'rfi' and data ->> 'kind' in ('question', 'response', 'answer', 'note')),
  constraint workflow_messages_body check (length(coalesce(data ->> 'body', '')) between 1 and 20000),
  constraint workflow_messages_author check (data -> 'author' ->> 'kind' in ('user', 'contact'))
);
create index workflow_messages_project_idx on public.workflow_messages (project_id);
create index workflow_messages_rfi_idx on public.workflow_messages (rfi_id);

-- The project comes from the RFI (runs as the caller: an RFI they cannot see leaves it empty and
-- the insert fails). The time is the server's. Answers logged for someone else, such as an
-- architect's emailed answer, name the person who logged it.
create or replace function private.workflow_message_fields() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if tg_op = 'UPDATE' then raise exception 'thread entries cannot change'; end if;
  new.rfi_id := new.data ->> 'itemId';
  new.project_id := (select r.project_id from public.rfis r where r.id = new.rfi_id);
  if coalesce(jsonb_typeof(new.data -> 'attachments'), 'array') <> 'array' or jsonb_array_length(coalesce(new.data -> 'attachments', '[]'::jsonb)) > 0 then
    raise exception 'attachments on RFIs are not on yet';
  end if;
  new.data := new.data || jsonb_build_object(
    'attachments', '[]'::jsonb,
    'createdAt', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'loggedById', case when me is not null and new.data -> 'author' ->> 'kind' = 'user' and new.data -> 'author' ->> 'id' = me::text then null else me::text end
  );
  return new;
end $$;

create trigger stamp before insert or update on public.workflow_messages for each row execute function private.stamp();
create trigger a_message_fields before insert or update on public.workflow_messages for each row execute function private.workflow_message_fields();
create trigger b_stamp_data before insert or update on public.workflow_messages for each row execute function private.stamp_data('', '');

alter table public.workflow_messages enable row level security;
revoke all on public.workflow_messages from anon;
revoke update, truncate, references, trigger on public.workflow_messages from authenticated;

create policy workflow_messages_read on public.workflow_messages for select to authenticated using (private.can_view(project_id));
create policy workflow_messages_insert on public.workflow_messages for insert to authenticated with check (private.can_edit(project_id));
create policy active_only on public.workflow_messages as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

-- ---------------------------------------------------------------- history
-- RFI history rows take their project from the RFI, never from the browser. Runs after
-- a_project_from_issue; touches only entity 'rfi'.
create or replace function private.project_from_rfi() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.data ->> 'entity' = 'rfi' then
    new.project_id := (select r.project_id from public.rfis r where r.id = new.data ->> 'entityId');
  end if;
  return new;
end $$;
create trigger a_project_from_rfi before insert or update on public.activity for each row execute function private.project_from_rfi();

-- ---------------------------------------------------------------- notices (bell and morning digest, no instant email)
-- Keeps every kind other migrations added (feature requests, meeting minutes)
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'created', 'assigned', 'mentioned', 'replied', 'commented', 'status', 'closed',
  'booked', 'booking_changed', 'booking_removed',
  'request_approved', 'request_declined', 'move_approved', 'move_declined',
  'feature_status', 'feature_comment', 'minutes',
  'rfi_sent', 'rfi_answered', 'rfi_closed'
));

-- Sent (or sent again after a follow up): whoever must answer, if they are at Diversified, the
-- people copied and the PM. Answered: the author, the PM and the people copied. Closed: all of them.
-- Outside contacts get nothing from beta.
create or replace function private.rfi_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  status text := new.data ->> 'status';
  prev_status text := case when tg_op = 'UPDATE' then old.data ->> 'status' end;
  kind text;
  label text := 'RFI-' || lpad(new.seq::text, 2, '0');
  subject text := left(coalesce(nullif(btrim(new.data ->> 'subject'), ''), 'RFI'), 200);
  link text := '/projects/' || new.project_id || '/rfis/' || new.id;
  title text;
  body text;
  people uuid[] := '{}';
  pm uuid := private.as_uuid((select p.data ->> 'pmId' from public.projects p where p.id = new.project_id));
  author uuid := private.as_uuid(new.data ->> 'authorId');
  copied uuid[];
  person uuid;
begin
  if actor is null or status is not distinct from prev_status then return null; end if;
  select coalesce(array_agg(private.as_uuid(d ->> 'id')) filter (where d ->> 'kind' = 'user'), '{}')
    into copied from jsonb_array_elements(coalesce(new.data -> 'distribution', '[]'::jsonb)) d;
  if status = 'Open' then
    kind := 'rfi_sent';
    title := private.person_name(actor) || case when prev_status = 'Answered' then ' asked a follow up on ' else ' sent ' end || label || ': ' || subject;
    body := coalesce(private.excerpt(new.data ->> 'question'), '');
    if new.data -> 'assignedTo' ->> 'kind' = 'user' then people := people || private.as_uuid(new.data -> 'assignedTo' ->> 'id'); end if;
    people := people || copied || pm;
  elsif status = 'Answered' then
    kind := 'rfi_answered';
    title := label || ' answered: ' || subject;
    body := 'Review the answer and close it, or ask a follow up.';
    people := people || author || pm || copied;
  elsif status = 'Closed' then
    kind := 'rfi_closed';
    title := private.person_name(actor) || ' closed ' || label || ': ' || subject;
    body := '';
    if new.data -> 'assignedTo' ->> 'kind' = 'user' then people := people || private.as_uuid(new.data -> 'assignedTo' ->> 'id'); end if;
    people := people || author || pm || copied;
  else
    return null;
  end if;
  for person in select distinct x from unnest(people) x where x is not null loop
    perform private.add_notice(kind, person, actor, new.project_id, null, new.id, title, body, null, link);
  end loop;
  return null;
end $$;
revoke all on function private.rfi_notices() from public, anon, authenticated;
create trigger z_rfi_notices after insert or update on public.rfis for each row execute function private.rfi_notices();
