-- Weekly project status reports on real data (Andy, Dec 15).
--
-- One row per report. The PM writes the narrative and sets health; the schedule, team, client
-- action items and contacts come from project data. Publishing freezes that data in the row
-- (data.snapshot), so history shows exactly what went out.
--
-- Security:
--   * Reading follows the project: private.can_view (the team, admins, every active
--     Diversified staff member). A client or contractor on the team sees published reports
--     only, never a draft.
--   * Writing follows the project too: private.can_edit (the team, admins and leads), and only
--     Diversified staff: a client or contractor on the team never writes a report.
--   * A published report never changes and is never deleted, not even by an admin, from the
--     API. Only drafts can be changed or deleted.
--   * The server stamps who started a report, and who published it and when. A browser cannot
--     back date a report or put someone else's name on it.
--   * The restrictive active_only policy keeps deactivated people out, as on every table.

create table public.status_reports (
  id text primary key check (length(id) between 1 and 64),
  project_id text not null references public.projects (id) on delete cascade,
  data jsonb not null,
  -- Set by the server when the report is published. A published report is frozen.
  published_at timestamptz,
  published_by uuid references public.profiles (id) on delete set null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint status_reports_status check (data ->> 'status' in ('draft', 'published')),
  constraint status_reports_week check ((data ->> 'weekOf') ~ '^\d{4}-\d{2}-\d{2}$')
);
create index status_reports_project_idx on public.status_reports (project_id);
create index status_reports_published_by_idx on public.status_reports (published_by);
-- One open draft per project, so two people starting this week's report share it
create unique index status_reports_one_draft on public.status_reports (project_id) where published_at is null;

-- Publishing is stamped here; a published report is frozen
create or replace function private.status_report_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if tg_op = 'UPDATE' and old.published_at is not null then
    raise exception 'A published report cannot be changed. Start a new one.';
  end if;
  new.published_at := null;
  new.published_by := null;
  if new.data ->> 'status' = 'published' then
    new.published_at := now();
    new.published_by := me;
    new.data := new.data || jsonb_build_object(
      'publishedById', me::text,
      'publishedAt', to_char(new.published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  else
    new.data := new.data || jsonb_build_object('publishedById', null, 'publishedAt', null, 'snapshot', null);
  end if;
  return new;
end $$;

create trigger stamp before insert or update on public.status_reports for each row execute function private.stamp();
create trigger a_project_fixed before update on public.status_reports for each row execute function private.project_fixed();
create trigger b_stamp_data before insert or update on public.status_reports for each row execute function private.stamp_data('createdById', '');
create trigger c_status_report_guard before insert or update on public.status_reports for each row execute function private.status_report_guard();

alter table public.status_reports enable row level security;
revoke all on public.status_reports from public, anon;
revoke truncate, references, trigger on public.status_reports from authenticated;

-- A client or contractor on the team sees only reports that went out, never a draft
create policy status_reports_read on public.status_reports for select to authenticated
  using (private.can_view(project_id) and (published_at is not null or private.is_staff()));
create policy status_reports_insert on public.status_reports for insert to authenticated
  with check (private.can_edit(project_id) and private.is_staff());
create policy status_reports_update on public.status_reports for update to authenticated
  using (private.can_edit(project_id) and private.is_staff() and published_at is null)
  with check (private.can_edit(project_id) and private.is_staff());
create policy status_reports_delete on public.status_reports for delete to authenticated
  using (private.can_edit(project_id) and private.is_staff() and published_at is null);
create policy active_only on public.status_reports as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

-- ---------------------------------------------------------------- notices
-- Publishing tells the project team (not viewers) in the app and the morning digest. No instant
-- email.
-- Adds 'status_report' to whatever kinds the check allows now, so kinds other migrations added
-- (RFIs, minutes, feature requests) stay, whichever lands first.
do $$
declare
  kinds text[];
begin
  select array_agg(distinct m[1] order by m[1]) into kinds
  from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
  where c.conname = 'notifications_kind_check' and c.conrelid = 'public.notifications'::regclass;
  kinds := coalesce(kinds, array[]::text[]);
  if not 'status_report' = any (kinds) then kinds := array_append(kinds, 'status_report'); end if;
  alter table public.notifications drop constraint if exists notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

create or replace function private.status_report_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  who text;
  title text;
  m record;
begin
  -- Only the moment a report goes out, and only when a person did it
  if new.published_at is null or actor is null then return null; end if;
  if tg_op = 'UPDATE' and old.published_at is not null then return null; end if;
  who := private.person_name(actor);
  title := who || ' published the status report for the week of ' || coalesce(to_char((new.data ->> 'weekOf')::date, 'Mon FMDD'), 'this week');
  for m in
    select pm.user_id from public.project_members pm
    where pm.project_id = new.project_id and coalesce(pm.data ->> 'role', '') <> 'viewer'
  loop
    perform private.add_notice('status_report', m.user_id, actor, new.project_id, null, new.id, title,
      'Overall ' || lower(coalesce(new.data #>> '{health,overall}', 'on track')),
      private.excerpt(new.data #>> '{narrative,summary}'),
      '/projects/' || new.project_id || '/status/' || new.id);
  end loop;
  return null;
end $$;
revoke all on function private.status_report_notices() from public, anon, authenticated;
revoke all on function private.status_report_guard() from public, anon, authenticated;

create trigger z_status_report_notices after insert or update on public.status_reports
  for each row execute function private.status_report_notices();
