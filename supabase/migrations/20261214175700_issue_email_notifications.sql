-- Email notifications for issues (beta).
--
-- When an issue is created, assigned, closed, changes status, or a comment mentions someone,
-- triggers put one row per person in public.email_jobs. The send-issue-emails Edge Function
-- renders the branded email and sends it through Resend.
--
-- Who gets an email: a Project Hub person (never an outside contact) who can see the project
-- (a member, or an admin), whose sign in is on, who did not make the change, and who has not
-- turned that email off. The same checks run again just before sending.
--
-- Security:
--   * email_jobs has row level security and no policies, and no browser role has any right on it.
--     Only the triggers (security definer) add rows; only the service role reads them.
--   * The database wakes the function with pg_net, sending a random token kept in Supabase Vault.
--     The function hands the token back to email_jobs_claim, which checks it, so nobody else can
--     make the function do anything. The Resend key lives only in the function's secrets.
--   * notification_prefs: each person reads and changes only their own row.

-- ---------------------------------------------------------------- extensions (Supabase only)
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  end if;
end $$;

-- ---------------------------------------------------------------- helpers
create or replace function private.as_uuid(t text) returns uuid
language sql immutable set search_path = '' as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end
$$;

-- ---------------------------------------------------------------- per person settings
create table public.notification_prefs (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  -- { "email": { "enabled": true, "created": true, "assigned": true, "mentioned": true, "status": true, "closed": true } }
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint notification_prefs_object check (jsonb_typeof(data) = 'object'),
  constraint notification_prefs_size check (pg_column_size(data) < 4096)
);
alter table public.notification_prefs enable row level security;
revoke all on public.notification_prefs from anon;
create policy prefs_own_read on public.notification_prefs for select to authenticated using (user_id = (select auth.uid()));
create policy prefs_own_insert on public.notification_prefs for insert to authenticated with check (user_id = (select auth.uid()));
create policy prefs_own_update on public.notification_prefs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function private.prefs_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then raise exception 'user cannot change'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger stamp before insert or update on public.notification_prefs for each row execute function private.prefs_stamp();

-- Missing settings mean on. Only an explicit false turns an email off.
create or replace function private.email_wanted(uid uuid, kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (p.data -> 'email' -> 'enabled') is distinct from 'false'::jsonb
       and (p.data -> 'email' -> kind) is distinct from 'false'::jsonb
    from public.notification_prefs p where p.user_id = uid
  ), true)
$$;

-- A person can get email about a project: sign in on, and they can see the project.
create or replace function private.email_can_receive(uid uuid, pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = uid
      and coalesce(p.email, '') <> ''
      and (p.data -> 'signInOff') is distinct from 'true'::jsonb
      and (u.banned_until is null or u.banned_until <= now())
      and (p.app_role = 'admin' or exists (select 1 from public.project_members m where m.project_id = pid and m.user_id = uid))
  )
$$;

-- ---------------------------------------------------------------- the queue
create table public.email_jobs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('created', 'assigned', 'mentioned', 'status', 'closed')),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  project_id text not null references public.projects (id) on delete cascade,
  issue_id text not null references public.issues (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  state text not null default 'queued' check (state in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts int not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_id text,
  error text,
  created_at timestamptz not null default now()
);
create index email_jobs_pending_idx on public.email_jobs (id) where state in ('queued', 'sending', 'failed');
create index email_jobs_recipient_idx on public.email_jobs (recipient_id);
create index email_jobs_actor_idx on public.email_jobs (actor_id);
create index email_jobs_project_idx on public.email_jobs (project_id);
create index email_jobs_issue_idx on public.email_jobs (issue_id);
alter table public.email_jobs enable row level security;
revoke all on public.email_jobs from anon, authenticated;

create or replace function private.queue_email(kind text, recipient uuid, actor uuid, pid text, iid text, payload jsonb default '{}'::jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if recipient is null or recipient = actor then return false; end if;
  if not private.email_can_receive(recipient, pid) or not private.email_wanted(recipient, kind) then return false; end if;
  insert into public.email_jobs (kind, recipient_id, actor_id, project_id, issue_id, payload)
  values (kind, recipient, (select p.id from public.profiles p where p.id = actor), pid, iid, payload);
  return true;
end $$;

-- ---------------------------------------------------------------- waking the sender
create or replace function private.email_worker_url() returns text
language sql immutable set search_path = '' as $$
  select 'https://mydpbpogcxrnkhjnuecs.supabase.co/functions/v1/send-issue-emails'
$$;

create or replace function private.email_worker_token() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  tok text;
begin
  if to_regclass('vault.decrypted_secrets') is null then return null; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into tok using 'email_worker_token';
  return tok;
end $$;

-- Asks the Edge Function to send what is queued. Never stops an issue from saving.
create or replace function private.kick_email_worker() returns void
language plpgsql security definer set search_path = '' as $$
declare
  tok text := private.email_worker_token();
begin
  if tok is null or to_regnamespace('net') is null then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 10000)'
    using private.email_worker_url(), jsonb_build_object('Content-Type', 'application/json', 'x-worker-token', tok);
exception when others then
  raise warning 'could not wake the email sender: %', sqlerrm;
end $$;

create or replace function private.email_jobs_added() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.kick_email_worker();
  return null;
end $$;
create trigger kick after insert on public.email_jobs for each statement execute function private.email_jobs_added();

-- ---------------------------------------------------------------- issue triggers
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
  if tg_op = 'INSERT' then
    -- Rows from an Excel tracker import would flood inboxes: no email for those
    if coalesce(new.data -> 'tags', '[]'::jsonb) ? 'imported' then return null; end if;
    if assignee is not null then
      perform private.queue_email('assigned', assignee, actor, new.project_id, new.id);
      done := done || assignee;
    end if;
    if owner is not null and not owner = any (done) then
      perform private.queue_email('created', owner, actor, new.project_id, new.id);
    end if;
    return null;
  end if;

  -- Updates
  if assignee is not null and assignee is distinct from private.as_uuid(old.data ->> 'assigneeId') then
    perform private.queue_email('assigned', assignee, actor, new.project_id, new.id);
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
        perform private.queue_email(kind, r, actor, new.project_id, new.id, jsonb_build_object('from', coalesce(old_status, '')));
        done := done || r;
      end if;
    end loop;
  end if;
  return null;
end $$;
create trigger z_issue_emails after insert or update on public.issues for each row execute function private.issue_emails();

create or replace function private.comment_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r uuid;
  iid text := new.data ->> 'issueId';
begin
  if iid is null or new.project_id is null or jsonb_typeof(new.data -> 'mentionIds') <> 'array' then return null; end if;
  for r in
    select distinct private.as_uuid(m) from jsonb_array_elements_text(new.data -> 'mentionIds') m
    limit 50
  loop
    if r is not null then
      perform private.queue_email('mentioned', r, (select auth.uid()), new.project_id, iid, jsonb_build_object('commentId', new.id));
    end if;
  end loop;
  return null;
end $$;
create trigger z_comment_emails after insert on public.issue_comments for each row execute function private.comment_emails();

-- ---------------------------------------------------------------- the sender's side (service role only)
create or replace function private.email_token_ok(worker_token text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  tok text := private.email_worker_token();
begin
  return tok is not null and length(tok) >= 32 and worker_token is not null and worker_token = tok;
end $$;

-- Takes up to max_jobs emails to send, with everything the email shows. Jobs whose person can
-- no longer get them are skipped; jobs a day old are dropped (old news is noise).
create or replace function public.email_jobs_claim(worker_token text, max_jobs int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  out jsonb;
begin
  if not private.email_token_ok(worker_token) then raise exception 'not allowed' using errcode = '42501'; end if;

  update public.email_jobs set state = 'skipped', error = 'expired'
  where state in ('queued', 'failed') and created_at < now() - interval '1 day';

  update public.email_jobs j set state = 'skipped', error = 'recipient cannot get it'
  where j.state in ('queued', 'failed')
    and not (private.email_can_receive(j.recipient_id, j.project_id) and private.email_wanted(j.recipient_id, j.kind));

  with picked as (
    select j.id from public.email_jobs j
    where j.state = 'queued'
       or (j.state = 'sending' and j.claimed_at < now() - interval '10 minutes' and j.attempts < 4)
       or (j.state = 'failed' and j.attempts < 4 and j.claimed_at < now() - make_interval(mins => 2 * j.attempts))
    order by j.id
    limit least(greatest(coalesce(max_jobs, 20), 1), 50)
    for update skip locked
  ), claimed as (
    update public.email_jobs j set state = 'sending', claimed_at = now(), attempts = j.attempts + 1
    from picked where j.id = picked.id
    returning j.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'kind', c.kind,
    'to', rp.email,
    'toName', rp.data ->> 'name',
    'actor', coalesce(ap.data ->> 'name', 'Someone'),
    'from', c.payload ->> 'from',
    'comment', (select left(ic.data ->> 'body', 4000) from public.issue_comments ic where ic.id = c.payload ->> 'commentId' and ic.project_id = c.project_id),
    'issue', jsonb_build_object(
      'projectId', c.project_id,
      'projectLabel', trim(coalesce(pr.number, '') || ' ' || coalesce(pr.data ->> 'name', '')),
      'issueId', c.issue_id,
      'seq', i.data -> 'seq',
      'title', i.data ->> 'title',
      'status', i.data ->> 'status',
      'priority', i.data ->> 'priority',
      'dueDate', i.data ->> 'dueDate',
      'closedDate', i.data ->> 'closedDate',
      'nextStep', i.data ->> 'nextStep',
      'assignee', (select p.data ->> 'name' from public.profiles p where p.id = private.as_uuid(i.data ->> 'assigneeId')),
      'owner', (select p.data ->> 'name' from public.profiles p where p.id = private.as_uuid(i.data ->> 'ownerPmId'))
    )
  ) order by c.id), '[]'::jsonb)
  into out
  from claimed c
  join public.profiles rp on rp.id = c.recipient_id
  left join public.profiles ap on ap.id = c.actor_id
  join public.issues i on i.id = c.issue_id
  join public.projects pr on pr.id = c.project_id;
  return out;
end $$;

-- Records what happened: results is [{ "id": 1, "ok": true, "providerId": "..." } or { "id": 2, "ok": false, "error": "..." }]
create or replace function public.email_jobs_done(worker_token text, results jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
begin
  if not private.email_token_ok(worker_token) then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(results) <> 'array' then return; end if;
  for r in select value from jsonb_array_elements(results) loop
    update public.email_jobs set
      state = case when (r ->> 'ok')::boolean then 'sent' else 'failed' end,
      sent_at = case when (r ->> 'ok')::boolean then now() end,
      provider_id = left(r ->> 'providerId', 200),
      error = left(r ->> 'error', 500)
    where id = (r ->> 'id')::bigint and state = 'sending';
  end loop;
end $$;

-- Every five minutes: retry what failed, and forget sent emails after 30 days.
create or replace function private.email_sweep() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.email_jobs where state in ('sent', 'skipped') and created_at < now() - interval '30 days';
  if exists (select 1 from public.email_jobs where state in ('queued', 'sending', 'failed') and created_at > now() - interval '1 day') then
    perform private.kick_email_worker();
  end if;
end $$;

revoke all on function private.as_uuid(text) from public, anon;
revoke all on function private.prefs_stamp() from public, anon, authenticated;
revoke all on function private.email_wanted(uuid, text) from public, anon, authenticated;
revoke all on function private.email_can_receive(uuid, text) from public, anon, authenticated;
revoke all on function private.queue_email(text, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function private.email_worker_url() from public, anon, authenticated;
revoke all on function private.email_worker_token() from public, anon, authenticated;
revoke all on function private.kick_email_worker() from public, anon, authenticated;
revoke all on function private.email_jobs_added() from public, anon, authenticated;
revoke all on function private.issue_emails() from public, anon, authenticated;
revoke all on function private.comment_emails() from public, anon, authenticated;
revoke all on function private.email_token_ok(text) from public, anon, authenticated;
revoke all on function private.email_sweep() from public, anon, authenticated;
revoke all on function public.email_jobs_claim(text, int) from public, anon, authenticated;
revoke all on function public.email_jobs_done(text, jsonb) from public, anon, authenticated;
grant execute on function private.as_uuid(text) to authenticated;
grant execute on function public.email_jobs_claim(text, int) to service_role;
grant execute on function public.email_jobs_done(text, jsonb) to service_role;

-- ---------------------------------------------------------------- token and schedule (Supabase only)
do $$
begin
  if to_regclass('vault.secrets') is not null
     and not exists (select 1 from vault.secrets where name = 'email_worker_token') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'email_worker_token',
      'Lets the database wake the send-issue-emails Edge Function'
    );
  end if;
  if to_regnamespace('cron') is not null then
    perform cron.schedule('issue-email-sweep', '*/5 * * * *', 'select private.email_sweep()');
  end if;
end $$;
