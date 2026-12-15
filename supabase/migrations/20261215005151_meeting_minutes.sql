-- Weekly meeting minutes on the beta (Andy, Dec 15: bring the meeting agenda to beta).
--
-- The agenda itself needs no table: it is built from the project's open issues (flagged for the
-- agenda or past due) and its next steps save to the issue, under the issue rules. This adds the
-- minutes of each call: attendees, notes, decisions and action items, one row per meeting.
--
-- Security:
--   * public.meeting_minutes follows the project rules (private.can_view / private.can_edit):
--     every active Diversified staff member and the project team read them; the project team,
--     admins and leads add and change them. Only a draft can be deleted. Signed out visitors get
--     nothing, deactivated people get nothing (restrictive active_only policy).
--   * The server stamps the id, project, author and times; a row cannot move to another project.
--   * History: activity rows about minutes take their project from the minutes row on the server
--     (trigger a_project_from_minutes), so the activity insert policy checks the right project.
--   * Publishing tells the attendees and action item owners in the app (kind 'minutes'). Only
--     people on the project team are told, so a list of names cannot be used to message the
--     whole company. No email is sent for it; the morning digest lists unread notices under its
--     usual rollout guard.

create table public.meeting_minutes (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index meeting_minutes_project_idx on public.meeting_minutes (project_id);

create trigger stamp before insert or update on public.meeting_minutes for each row execute function private.stamp();
create trigger a_project_fixed before update on public.meeting_minutes for each row execute function private.project_fixed();
create trigger b_stamp_data before insert or update on public.meeting_minutes for each row execute function private.stamp_data('createdById', '');

alter table public.meeting_minutes enable row level security;
revoke all on public.meeting_minutes from anon;

create policy meeting_minutes_read on public.meeting_minutes for select to authenticated using (private.can_view(project_id));
create policy meeting_minutes_insert on public.meeting_minutes for insert to authenticated with check (private.can_edit(project_id));
create policy meeting_minutes_update on public.meeting_minutes for update to authenticated
  using (private.can_edit(project_id)) with check (private.can_edit(project_id));
create policy meeting_minutes_delete on public.meeting_minutes for delete to authenticated
  using (private.can_edit(project_id) and coalesce(data ->> 'status', 'draft') = 'draft');
create policy active_only on public.meeting_minutes as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

-- ---------------------------------------------------------------- history about minutes
-- Runs as the caller, after a_project_from_issue: minutes they cannot see leave project_id
-- empty and the insert fails.
create or replace function private.project_from_minutes() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.data ->> 'entity' = 'minutes' and tg_op = 'INSERT' then
    new.project_id := (select m.project_id from public.meeting_minutes m where m.id = new.data ->> 'entityId');
  end if;
  return new;
end $$;
revoke all on function private.project_from_minutes() from public, anon, authenticated;
create trigger a_project_from_minutes before insert on public.activity for each row execute function private.project_from_minutes();

-- ---------------------------------------------------------------- notice when published
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'created', 'assigned', 'mentioned', 'replied', 'commented', 'status', 'closed',
  'booked', 'booking_changed', 'booking_removed',
  'request_approved', 'request_declined', 'move_approved', 'move_declined',
  -- feature requests (applied live by its own thread)
  'feature_status', 'feature_comment',
  'minutes'
));

create or replace function private.minutes_published() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  title text := coalesce(nullif(btrim(new.data ->> 'title'), ''), 'Meeting');
  day text := case when (new.data ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$' then to_char((new.data ->> 'date')::date, 'Mon FMDD') end;
  decisions text;
  r uuid;
begin
  if actor is null or new.data ->> 'status' <> 'published' or new.data ->> 'publishedAt' is null then return null; end if;
  if tg_op = 'UPDATE' and (new.data ->> 'publishedAt') is not distinct from (old.data ->> 'publishedAt') then return null; end if;
  select string_agg(btrim(d), '; ') into decisions
  from jsonb_array_elements_text(case when jsonb_typeof(new.data -> 'decisions') = 'array' then new.data -> 'decisions' else '[]'::jsonb end) d
  where btrim(d) <> '';
  for r in
    select distinct u from (
      select private.as_uuid(a) as u
      from jsonb_array_elements_text(case when jsonb_typeof(new.data -> 'attendeeIds') = 'array' then new.data -> 'attendeeIds' else '[]'::jsonb end) a
      union all
      select private.as_uuid(x ->> 'ownerId')
      from jsonb_array_elements(case when jsonb_typeof(new.data -> 'actionItems') = 'array' then new.data -> 'actionItems' else '[]'::jsonb end) x
    ) s
    where u is not null
      and exists (select 1 from public.project_members m where m.project_id = new.project_id and m.user_id = s.u)
    limit 200
  loop
    perform private.add_notice('minutes', r, actor, new.project_id, null, new.id,
      private.person_name(actor) || ' published meeting minutes',
      title || coalesce(', ' || day, ''),
      private.excerpt(case when decisions is not null then 'Decisions: ' || decisions else new.data ->> 'notes' end),
      '/projects/' || new.project_id || '/meeting/minutes/' || new.id);
  end loop;
  return null;
end $$;
revoke all on function private.minutes_published() from public, anon, authenticated;
create trigger minutes_published after insert or update on public.meeting_minutes for each row execute function private.minutes_published();
