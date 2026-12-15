-- Issues are called Tasks in the app (Andy, Dec 15). Notices now say "task" and link to /tasks/.
-- Text and links only: no table, column, policy or grant changes. Old /issues/ links still work
-- (the app redirects them), and notices already sent are reworded below.

create or replace function private.issue_label(iid text) returns text
language sql stable security definer set search_path = '' as $$
  select left(
    case when (i.data ->> 'seq') ~ '^[0-9]{1,9}$' then '#' || (i.data ->> 'seq') || ' ' else '' end
      || coalesce(nullif(btrim(i.data ->> 'title'), ''), 'Untitled task'),
    400)
  from public.issues i where i.id = iid
$$;

create or replace function private.notify_issue(kind text, recipient uuid, actor uuid, pid text, iid text, payload jsonb default '{}'::jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  who text := private.person_name(actor);
  status text := (select i.data ->> 'status' from public.issues i where i.id = iid);
  comment text := (select c.data ->> 'body' from public.issue_comments c where c.id = payload ->> 'commentId' and c.project_id = pid);
  title text;
  link text := '/projects/' || pid || '/tasks/' || iid;
begin
  if recipient is null or recipient is not distinct from actor then return false; end if;
  title := case kind
    when 'created' then who || ' added a task you own'
    when 'assigned' then who || ' assigned you a task'
    when 'mentioned' then who || ' mentioned you'
    when 'replied' then who || ' replied to your update'
    when 'commented' then who || ' posted an update'
    when 'status' then who || ' moved a task to ' || coalesce(status, 'a new status')
    when 'closed' then who || case when status = 'Cancelled' then ' cancelled a task' else ' closed a task' end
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

-- Notices made before the rename
update public.notifications
set link = regexp_replace(link, '/issues/', '/tasks/')
where link like '/projects/%/issues/%';

update public.notifications
set title = regexp_replace(regexp_replace(regexp_replace(title,
      ' logged an issue you own$', ' added a task you own'),
      ' (assigned you|moved|cancelled|closed) an issue', ' \1 a task'),
      ' issue ', ' task ')
where title ~ '\missue\M';

update public.notifications
set body = regexp_replace(body, 'Untitled issue$', 'Untitled task')
where body like '%Untitled issue';
