-- One read and one insert policy on history (the performance advisor flags two permissive
-- policies per action). Same rules as before: project history for the project's members, and
-- team schedule history (no project column, schedule entities only) for Diversified staff.
drop policy activity_read on public.activity;
drop policy activity_insert on public.activity;
drop policy activity_schedule_read on public.activity;
drop policy activity_schedule_insert on public.activity;

create policy activity_read on public.activity for select to authenticated using (
  private.is_member(project_id)
  or (project_id is null and data ->> 'entity' in ('assignment', 'timeOff', 'moveRequest', 'assignmentRequest', 'viewScope') and private.is_staff()));
create policy activity_insert on public.activity for insert to authenticated with check (
  private.is_member(project_id)
  or (project_id is null and data ->> 'entity' in ('assignment', 'timeOff', 'moveRequest', 'assignmentRequest', 'viewScope') and private.is_staff()));
