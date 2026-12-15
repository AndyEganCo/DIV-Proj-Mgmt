-- In-app notifications and the morning digest email (Andy, Dec 14).
--
-- Every change that names a person (an issue assigned to them, a mention, a reply to their update,
-- a status change on an issue they are on, a booking of theirs) adds a row to public.notifications.
-- The app shows them under the bell in the top bar. Each morning a person whose email is on gets
-- one digest email listing the notifications they have not read yet and that no earlier digest
-- listed. No unread notifications, no email.
--
-- Instant issue emails (private.email_jobs) now go out only when someone is assigned or mentioned
-- (Andy, Dec 14). The triggers that queued them call private.notify_issue, which adds the
-- notification and queues the email for those two kinds. New issue, status, closed, replies and
-- updates reach people in the app and in the digest.
--
-- Security:
--   * notifications: a person reads only their own rows and may change only read_at (column grant).
--     Nobody inserts or deletes through the API: only the triggers (security definer) add rows.
--   * The digest goes through the same rollout guard as every issue email: a row in
--     public.email_allowed, an email address, sign in on, not banned, not deactivated, and the
--     person's own settings (email.enabled and email.digest not false). The sender checks the same
--     worker token as send-issue-emails.
--   * Bulk changes never notify: Excel imports (tags 'imported'), schedule imports (ids fp-, fpto-)
--     and changes made by the service role with no signed in person.

-- ---------------------------------------------------------------- the table
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in (
    'created', 'assigned', 'mentioned', 'replied', 'commented', 'status', 'closed',
    'booked', 'booking_changed', 'booking_removed',
    'request_approved', 'request_declined', 'move_approved', 'move_declined'
  )),
  project_id text references public.projects (id) on delete cascade,
  issue_id text references public.issues (id) on delete cascade,
  -- The booking, request or update it is about. No foreign key: a removed booking keeps its notice.
  ref_id text,
  title text not null check (length(title) <= 300),
  body text not null default '' check (length(body) <= 400),
  detail text check (length(detail) <= 400),
  context text check (length(context) <= 300),
  link text not null check (link ~ '^/[A-Za-z0-9/_?=&%.:-]*$' and length(link) <= 400),
  read_at timestamptz,
  -- The digest that listed it (private.digest_runs.id). Each notice goes out in one digest at most.
  digest_id bigint,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null and digest_id is null;
create index notifications_actor_idx on public.notifications (actor_id);
create index notifications_project_idx on public.notifications (project_id);
create index notifications_issue_idx on public.notifications (issue_id);
create index notifications_digest_idx on public.notifications (digest_id) where digest_id is not null;

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Notices about a deleted issue hide with it, and come back if it is restored
create policy notifications_own_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (issue_id is null or not private.issue_deleted(issue_id)));
create policy notifications_own_mark on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy active_only on public.notifications as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

-- ---------------------------------------------------------------- who hears about what
-- A person can get a notice about a project: active, and they can see the project (admin,
-- Diversified staff, or on the project team), like private.can_view.
create or replace function private.notice_can_receive(uid uuid, pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid
      and coalesce(p.data ->> 'deactivated', '') <> 'true'
      and (
        pid is null
        or p.app_role = 'admin'
        or p.email like '%@onediversified.com'
        or exists (select 1 from public.project_members m where m.project_id = pid and m.user_id = uid)
      )
  )
$$;

create or replace function private.person_name(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim((select p.data ->> 'name' from public.profiles p where p.id = uid)), ''), 'Someone')
$$;

create or replace function private.project_label(pid text) returns text
language sql stable security definer set search_path = '' as $$
  select left(nullif(btrim(coalesce(pr.number, '') || ' ' || coalesce(pr.data ->> 'name', '')), ''), 300)
  from public.projects pr where pr.id = pid
$$;

-- "#42 FOH rack power"
create or replace function private.issue_label(iid text) returns text
language sql stable security definer set search_path = '' as $$
  select left(
    case when (i.data ->> 'seq') ~ '^[0-9]{1,9}$' then '#' || (i.data ->> 'seq') || ' ' else '' end
      || coalesce(nullif(btrim(i.data ->> 'title'), ''), 'Untitled issue'),
    400)
  from public.issues i where i.id = iid
$$;

-- Text people typed, on one line and short enough for a notice
create or replace function private.excerpt(t text) returns text
language sql immutable set search_path = '' as $$
  select case when t is null or btrim(t) = '' then null
    else left(regexp_replace(btrim(t), '\s+', ' ', 'g'), 240) || case when length(btrim(t)) > 240 then '...' else '' end end
$$;

-- "Jan 5 to Jan 9"
create or replace function private.date_range(s text, e text) returns text
language sql immutable set search_path = '' as $$
  select case
    when s !~ '^\d{4}-\d{2}-\d{2}$' then null
    when e is null or e !~ '^\d{4}-\d{2}-\d{2}$' or e = s then to_char(s::date, 'Mon FMDD')
    else to_char(s::date, 'Mon FMDD') || ' to ' || to_char(e::date, 'Mon FMDD')
  end
$$;

-- Adds one notice. Never the person who made the change, never someone who cannot see it.
create or replace function private.add_notice(
  kind text, recipient uuid, actor uuid, pid text, iid text, ref text,
  title text, body text, detail text, link text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if recipient is null or recipient is not distinct from actor then return false; end if;
  if not private.notice_can_receive(recipient, pid) then return false; end if;
  if link is null or link !~ '^/[A-Za-z0-9/_?=&%.:-]*$' or length(link) > 400 then link := '/home'; end if;
  insert into public.notifications (user_id, actor_id, kind, project_id, issue_id, ref_id, title, body, detail, context, link)
  values (
    recipient,
    (select p.id from public.profiles p where p.id = actor),
    kind, pid, iid, left(ref, 64),
    left(title, 300), left(coalesce(body, ''), 400), left(detail, 400),
    private.project_label(pid), link
  );
  return true;
exception when others then
  -- A notice must never stop the change it is about from saving
  raise warning 'could not add a notification: %', sqlerrm;
  return false;
end $$;

-- An issue notice, and the instant email for the kinds that have one (private.queue_email keeps
-- every email rule: the allowlist, settings, sign in, membership). Andy (Dec 14): only assigned and
-- mentions email right away; new issue, status and closed reach people in the app and the digest.
create or replace function private.notify_issue(kind text, recipient uuid, actor uuid, pid text, iid text, payload jsonb default '{}'::jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  who text := private.person_name(actor);
  status text := (select i.data ->> 'status' from public.issues i where i.id = iid);
  comment text := (select c.data ->> 'body' from public.issue_comments c where c.id = payload ->> 'commentId' and c.project_id = pid);
  title text;
  link text := '/projects/' || pid || '/issues/' || iid;
begin
  if recipient is null or recipient is not distinct from actor then return false; end if;
  title := case kind
    when 'created' then who || ' logged an issue you own'
    when 'assigned' then who || ' assigned you an issue'
    when 'mentioned' then who || ' mentioned you'
    when 'replied' then who || ' replied to your update'
    when 'commented' then who || ' posted an update'
    when 'status' then who || ' moved an issue to ' || coalesce(status, 'a new status')
    when 'closed' then who || case when status = 'Cancelled' then ' cancelled an issue' else ' closed an issue' end
  end;
  if title is null then return false; end if;
  perform private.add_notice(kind, recipient, actor, pid, iid, payload ->> 'commentId', title,
    private.issue_label(iid),
    case when kind in ('mentioned', 'replied', 'commented') then private.excerpt(comment) end,
    link);
  if kind in ('assigned', 'mentioned') then
    perform private.queue_email(kind, recipient, actor, pid, iid, payload);
  end if;
  return true;
end $$;

-- ---------------------------------------------------------------- issue triggers
-- Same rules as before, now through notify_issue (notice plus email).
create or replace function private.issue_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  owner uuid := private.as_uuid(new.data ->> 'ownerPmId');
  assignee uuid := private.as_uuid(new.data ->> 'assigneeId');
  old_status text;
  new_status text := new.data ->> 'status';
  closing boolean;
  kind text;
  done uuid[] := '{}';
  r uuid;
begin
  -- Rows from an Excel tracker import would flood inboxes: nothing for those
  if coalesce(new.data -> 'tags', '[]'::jsonb) ? 'imported' and tg_op = 'INSERT' then return null; end if;
  if tg_op = 'INSERT' then
    if assignee is not null then
      perform private.notify_issue('assigned', assignee, actor, new.project_id, new.id);
      done := done || assignee;
    end if;
    if owner is not null and not owner = any (done) then
      perform private.notify_issue('created', owner, actor, new.project_id, new.id);
    end if;
    return null;
  end if;

  if assignee is not null and assignee is distinct from private.as_uuid(old.data ->> 'assigneeId') then
    perform private.notify_issue('assigned', assignee, actor, new.project_id, new.id);
    done := done || assignee;
  end if;

  old_status := old.data ->> 'status';
  if new_status is distinct from old_status and new_status is not null then
    closing := new_status in ('Complete', 'Cancelled') and coalesce(old_status, '') not in ('Complete', 'Cancelled');
    kind := case when closing then 'closed' else 'status' end;
    for r in
      select distinct x from (
        select owner as x
        union all select assignee
        union all
        select private.as_uuid(ip.data ->> 'personId')
        from public.issue_people ip
        where ip.data ->> 'issueId' = new.id
          and ip.data ->> 'personKind' = 'user'
          and (closing or ip.data ->> 'role' in ('responsible', 'watcher'))
      ) s
      where x is not null
    loop
      if not r = any (done) then
        perform private.notify_issue(kind, r, actor, new.project_id, new.id, jsonb_build_object('from', coalesce(old_status, '')));
        done := done || r;
      end if;
    end loop;
  end if;
  return null;
end $$;

-- Updates and replies. A mention notifies (and emails) the person named. A reply notifies the
-- author of the update it answers and everyone who replied before. A new top level update notifies
-- the issue's owner, assignee and the people marked responsible or watching.
create or replace function private.comment_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r uuid;
  iid text := new.data ->> 'issueId';
  parent text := nullif(new.data ->> 'parentId', '');
  actor uuid := (select auth.uid());
  done uuid[] := '{}';
  payload jsonb := jsonb_build_object('commentId', new.id);
begin
  if iid is null or new.project_id is null then return null; end if;

  if jsonb_typeof(new.data -> 'mentionIds') = 'array' then
    for r in
      select distinct private.as_uuid(m) from jsonb_array_elements_text(new.data -> 'mentionIds') m
      limit 50
    loop
      if r is not null then
        perform private.notify_issue('mentioned', r, actor, new.project_id, iid, payload);
        done := done || r;
      end if;
    end loop;
  end if;

  if parent is not null then
    for r in
      select distinct private.as_uuid(c.data ->> 'authorId')
      from public.issue_comments c
      where c.project_id = new.project_id
        and c.data ->> 'issueId' = iid
        and c.id <> new.id
        and (c.id = parent or c.data ->> 'parentId' = parent)
      limit 50
    loop
      if r is not null and not r = any (done) then
        perform private.notify_issue('replied', r, actor, new.project_id, iid, payload);
        done := done || r;
      end if;
    end loop;
  else
    for r in
      select distinct x from (
        select private.as_uuid(i.data ->> 'ownerPmId') as x from public.issues i where i.id = iid
        union all
        select private.as_uuid(i.data ->> 'assigneeId') from public.issues i where i.id = iid
        union all
        select private.as_uuid(ip.data ->> 'personId')
        from public.issue_people ip
        where ip.data ->> 'issueId' = iid
          and ip.data ->> 'personKind' = 'user'
          and ip.data ->> 'role' in ('responsible', 'watcher')
      ) s
      where x is not null
      limit 50
    loop
      if not r = any (done) then
        perform private.notify_issue('commented', r, actor, new.project_id, iid, payload);
        done := done || r;
      end if;
    end loop;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- bookings
create or replace function private.booking_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  rec jsonb;
  pid text;
  what text;
  dates text;
  was text;
begin
  -- Imports and server jobs: no notices
  if actor is null then return null; end if;
  if (case when tg_op = 'DELETE' then old.id else new.id end) ~ '^fp(to)?-' then return null; end if;

  if tg_op = 'DELETE' then
    rec := old.data;
    pid := old.project_id;
    what := coalesce(nullif(btrim(rec ->> 'workType'), ''), nullif(btrim(rec ->> 'title'), ''), 'Booking');
    perform private.add_notice('booking_removed', old.user_id, actor, pid, null, old.id,
      private.person_name(actor) || ' removed your booking', what,
      private.date_range(rec ->> 'start', rec ->> 'end'), '/schedule');
    return null;
  end if;

  rec := new.data;
  pid := new.project_id;
  -- The project shows as the notice's context; the body says what kind of work
  what := coalesce(nullif(btrim(rec ->> 'workType'), ''), nullif(btrim(rec ->> 'title'), ''), 'Booking');
  dates := private.date_range(rec ->> 'start', rec ->> 'end');

  if tg_op = 'INSERT' then
    perform private.add_notice('booked', new.user_id, actor, pid, null, new.id,
      private.person_name(actor) || ' booked you', what, dates, '/schedule?assignment=' || new.id);
    return null;
  end if;

  -- Moved to someone else: the old person loses it, the new person gets it
  if new.user_id is distinct from old.user_id then
    perform private.add_notice('booking_removed', old.user_id, actor, old.project_id, null, old.id,
      private.person_name(actor) || ' moved your booking to someone else', what,
      private.date_range(old.data ->> 'start', old.data ->> 'end'), '/schedule');
    perform private.add_notice('booked', new.user_id, actor, pid, null, new.id,
      private.person_name(actor) || ' booked you', what, dates, '/schedule?assignment=' || new.id);
    return null;
  end if;

  -- Status and % complete are the person's own progress: only dates, project, type and load notify
  if (rec ->> 'start', rec ->> 'end', rec ->> 'allocation', rec ->> 'workType', new.project_id)
     is not distinct from (old.data ->> 'start', old.data ->> 'end', old.data ->> 'allocation', old.data ->> 'workType', old.project_id) then
    return null;
  end if;
  was := private.date_range(old.data ->> 'start', old.data ->> 'end');
  perform private.add_notice('booking_changed', new.user_id, actor, pid, null, new.id,
    private.person_name(actor) || ' changed your booking', what,
    dates || case when was is distinct from dates then ' (was ' || was || ')' else '' end,
    '/schedule?assignment=' || new.id);
  return null;
end $$;
create trigger z_booking_notices after insert or update or delete on public.assignments
  for each row execute function private.booking_notices();

-- A booking request or a move request decided: the person who asked hears back
create or replace function private.request_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  asker uuid := private.as_uuid(new.data ->> 'requestedById');
  status text := new.data ->> 'status';
  move boolean := tg_table_name = 'move_requests';
  what text;
  link text;
begin
  if actor is null or status is not distinct from old.data ->> 'status' or status not in ('Approved', 'Declined') then return null; end if;
  what := case when move then 'Move a booking' else coalesce(nullif(btrim(new.data ->> 'workType'), ''), 'Booking request') end;
  link := case
    when move then '/schedule?assignment=' || (new.data ->> 'assignmentId')
    when status = 'Approved' and coalesce(new.data ->> 'assignmentId', '') ~ '^[A-Za-z0-9_.:-]{1,64}$' then '/schedule?assignment=' || (new.data ->> 'assignmentId')
    else '/schedule/requests'
  end;
  if link !~ '^/[A-Za-z0-9/_?=&%.:-]*$' then link := '/schedule/requests'; end if;
  perform private.add_notice(
    case when move then 'move_' else 'request_' end || lower(status),
    asker, actor, new.project_id, null, new.id,
    private.person_name(actor) || ' ' || lower(status) || case when move then ' your request to move a booking' else ' your booking request' end,
    what,
    coalesce(private.excerpt(new.data ->> 'decisionNote'),
      case when move then private.date_range(new.data ->> 'start', new.data ->> 'end') end),
    link);
  return null;
end $$;
create trigger z_request_notices after update on public.assignment_requests
  for each row execute function private.request_notices();
create trigger z_request_notices after update on public.move_requests
  for each row execute function private.request_notices();

-- ---------------------------------------------------------------- the morning digest
-- One row per person per local day. Keeps a day from sending twice.
create table private.digest_runs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  local_date date not null,
  state text not null default 'sending' check (state in ('sending', 'sent')),
  items int not null default 0,
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (user_id, local_date)
);
revoke all on private.digest_runs from public, anon, authenticated;

-- Morning digests follow the person's time zone (profiles.data.timeZone), Eastern by default
create or replace function private.person_zone(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select z.name from pg_catalog.pg_timezone_names z where z.name = (select p.data ->> 'timeZone' from public.profiles p where p.id = uid)),
    'America/New_York')
$$;

-- The same rollout guard as every issue email, plus the person's digest setting
create or replace function private.digest_can_receive(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    join public.email_allowed a on a.user_id = p.id
    where p.id = uid
      and coalesce(p.email, '') <> ''
      and (p.data -> 'signInOff') is distinct from 'true'::jsonb
      and coalesce(p.data ->> 'deactivated', '') <> 'true'
      and (u.banned_until is null or u.banned_until <= now())
  ) and private.email_wanted(uid, 'digest')
$$;

-- People whose digest is due now: 7 to 11 in the morning their time, none sent today, and at
-- least one notice they have not read that no digest listed yet.
create or replace function private.digest_due() returns table (user_id uuid, local_date date)
language sql stable security definer set search_path = '' as $$
  select x.user_id, x.local_date from (
    select n.user_id, (now() at time zone private.person_zone(n.user_id))::date as local_date,
           extract(hour from now() at time zone private.person_zone(n.user_id)) as local_hour
    from (select distinct nn.user_id from public.notifications nn
          where nn.read_at is null and nn.digest_id is null and nn.created_at > now() - interval '7 days'
            and (nn.issue_id is null or not private.issue_deleted(nn.issue_id))) n
  ) x
  where x.local_hour between 7 and 10
    and not exists (select 1 from private.digest_runs d where d.user_id = x.user_id and d.local_date = x.local_date)
    and private.digest_can_receive(x.user_id)
$$;

-- Hands out due digests with their notices, and marks those notices as listed. A digest the sender
-- could not send is given back with digest_done, and goes out on a later run that morning.
create or replace function public.digest_claim(worker_token text, max_digests int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  out jsonb := '[]'::jsonb;
  d record;
  run_id bigint;
  items jsonb;
  total int;
begin
  if not private.email_token_ok(worker_token) then raise exception 'not allowed' using errcode = '42501'; end if;

  -- A digest stuck in sending for half an hour failed without word: let it go again
  update public.notifications n set digest_id = null
  from private.digest_runs r where n.digest_id = r.id and r.state = 'sending' and r.created_at < now() - interval '30 minutes';
  delete from private.digest_runs where state = 'sending' and created_at < now() - interval '30 minutes';

  for d in select * from private.digest_due() limit least(greatest(coalesce(max_digests, 20), 1), 50) loop
    insert into private.digest_runs (user_id, local_date) values (d.user_id, d.local_date)
    on conflict do nothing
    returning id into run_id;
    if run_id is null then continue; end if;

    update public.notifications set digest_id = run_id
    where user_id = d.user_id and read_at is null and digest_id is null and created_at > now() - interval '7 days'
      and (issue_id is null or not private.issue_deleted(issue_id));
    get diagnostics total = row_count;

    select coalesce(jsonb_agg(jsonb_build_object(
      'kind', n.kind, 'title', n.title, 'body', n.body, 'detail', n.detail, 'context', n.context,
      'link', n.link, 'createdAt', n.created_at
    ) order by n.created_at desc), '[]'::jsonb)
    into items
    from (select * from public.notifications where digest_id = run_id order by created_at desc limit 40) n;
    update private.digest_runs set items = total where id = run_id;

    out := out || jsonb_build_array(jsonb_build_object(
      'id', run_id,
      'to', (select p.email from public.profiles p where p.id = d.user_id),
      'toName', (select p.data ->> 'name' from public.profiles p where p.id = d.user_id),
      'date', d.local_date,
      'total', total,
      'items', items
    ));
  end loop;
  return out;
end $$;

-- results is [{ "id": 1, "ok": true, "providerId": "..." } or { "id": 2, "ok": false }]
create or replace function public.digest_done(worker_token text, results jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  rid bigint;
begin
  if not private.email_token_ok(worker_token) then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(results) <> 'array' then return; end if;
  for r in select value from jsonb_array_elements(results) loop
    rid := (r ->> 'id')::bigint;
    if (r ->> 'ok')::boolean then
      update private.digest_runs set state = 'sent', sent_at = now(), provider_id = left(r ->> 'providerId', 200)
      where id = rid and state = 'sending';
    else
      update public.notifications set digest_id = null where digest_id = rid;
      delete from private.digest_runs where id = rid and state = 'sending';
    end if;
  end loop;
end $$;

-- Wakes send-issue-emails in digest mode
create or replace function private.kick_digest_worker() returns void
language plpgsql security definer set search_path = '' as $$
declare
  tok text := private.email_worker_token();
begin
  if tok is null or to_regnamespace('net') is null then return; end if;
  execute 'select net.http_post(url := $1, body := ''{"digest":true}''::jsonb, headers := $2, timeout_milliseconds := 10000)'
    using private.email_worker_url(), jsonb_build_object('Content-Type', 'application/json', 'x-worker-token', tok);
exception when others then
  raise warning 'could not wake the digest sender: %', sqlerrm;
end $$;

-- Every hour: wake the sender if anyone's digest is due, and tidy up old rows
create or replace function private.digest_hourly() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications where created_at < now() - interval '90 days';
  delete from private.digest_runs where created_at < now() - interval '60 days';
  if exists (select 1 from private.digest_due()) then
    perform private.kick_digest_worker();
  end if;
end $$;

-- ---------------------------------------------------------------- rights
revoke all on function private.notice_can_receive(uuid, text) from public, anon, authenticated;
revoke all on function private.person_name(uuid) from public, anon, authenticated;
revoke all on function private.project_label(text) from public, anon, authenticated;
revoke all on function private.issue_label(text) from public, anon, authenticated;
revoke all on function private.excerpt(text) from public, anon, authenticated;
revoke all on function private.date_range(text, text) from public, anon, authenticated;
revoke all on function private.add_notice(text, uuid, uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function private.notify_issue(text, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function private.issue_emails() from public, anon, authenticated;
revoke all on function private.comment_emails() from public, anon, authenticated;
revoke all on function private.booking_notices() from public, anon, authenticated;
revoke all on function private.request_notices() from public, anon, authenticated;
revoke all on function private.person_zone(uuid) from public, anon, authenticated;
revoke all on function private.digest_can_receive(uuid) from public, anon, authenticated;
revoke all on function private.digest_due() from public, anon, authenticated;
revoke all on function private.kick_digest_worker() from public, anon, authenticated;
revoke all on function private.digest_hourly() from public, anon, authenticated;
revoke all on function public.digest_claim(text, int) from public, anon, authenticated;
revoke all on function public.digest_done(text, jsonb) from public, anon, authenticated;
grant execute on function public.digest_claim(text, int) to service_role;
grant execute on function public.digest_done(text, jsonb) to service_role;

-- ---------------------------------------------------------------- schedule (Supabase only)
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('notification-digest', '0 * * * *', 'select private.digest_hourly()');
  end if;
end $$;
