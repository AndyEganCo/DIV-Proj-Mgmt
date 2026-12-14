-- The email queue moves to the private schema: the API never exposes it, so no browser
-- request can reach it even by mistake (and the advisor that flags a public table with RLS
-- and no policies stays quiet). Functions that use it are recreated to point at the new place.
alter table public.email_jobs set schema private;
revoke all on private.email_jobs from public, anon, authenticated;

create or replace function private.queue_email(kind text, recipient uuid, actor uuid, pid text, iid text, payload jsonb default '{}'::jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if recipient is null or recipient = actor then return false; end if;
  if not private.email_can_receive(recipient, pid) or not private.email_wanted(recipient, kind) then return false; end if;
  insert into private.email_jobs (kind, recipient_id, actor_id, project_id, issue_id, payload)
  values (kind, recipient, (select p.id from public.profiles p where p.id = actor), pid, iid, payload);
  return true;
end $$;

create or replace function public.email_jobs_claim(worker_token text, max_jobs int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  out jsonb;
begin
  if not private.email_token_ok(worker_token) then raise exception 'not allowed' using errcode = '42501'; end if;

  update private.email_jobs set state = 'skipped', error = 'expired'
  where state in ('queued', 'failed') and created_at < now() - interval '1 day';

  update private.email_jobs j set state = 'skipped', error = 'recipient cannot get it'
  where j.state in ('queued', 'failed')
    and not (private.email_can_receive(j.recipient_id, j.project_id) and private.email_wanted(j.recipient_id, j.kind));

  with picked as (
    select j.id from private.email_jobs j
    where j.state = 'queued'
       or (j.state = 'sending' and j.claimed_at < now() - interval '10 minutes' and j.attempts < 4)
       or (j.state = 'failed' and j.attempts < 4 and j.claimed_at < now() - make_interval(mins => 2 * j.attempts))
    order by j.id
    limit least(greatest(coalesce(max_jobs, 20), 1), 50)
    for update skip locked
  ), claimed as (
    update private.email_jobs j set state = 'sending', claimed_at = now(), attempts = j.attempts + 1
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

create or replace function public.email_jobs_done(worker_token text, results jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
begin
  if not private.email_token_ok(worker_token) then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(results) <> 'array' then return; end if;
  for r in select value from jsonb_array_elements(results) loop
    update private.email_jobs set
      state = case when (r ->> 'ok')::boolean then 'sent' else 'failed' end,
      sent_at = case when (r ->> 'ok')::boolean then now() end,
      provider_id = left(r ->> 'providerId', 200),
      error = left(r ->> 'error', 500)
    where id = (r ->> 'id')::bigint and state = 'sending';
  end loop;
end $$;

create or replace function private.email_sweep() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.email_jobs where state in ('sent', 'skipped') and created_at < now() - interval '30 days';
  if exists (select 1 from private.email_jobs where state in ('queued', 'sending', 'failed') and created_at > now() - interval '1 day') then
    perform private.kick_email_worker();
  end if;
end $$;
