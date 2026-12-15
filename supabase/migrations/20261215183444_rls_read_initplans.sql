-- Faster reads, same rules. Each read policy used to call private.can_view(project_id) on every
-- row, and can_view looks the signed in person up in profiles several times per call, so a 265 row
-- table took 200 ms. The parts about the person (active, staff, admin, scheduler) now run once per
-- query as (select ...) init plans; only project membership is still checked per row, and only
-- for people who are not staff. The logic is exactly private.can_view:
--   pid is not null and is_active() and (is_member(pid) or is_staff())
-- Nothing is loosened: every policy reads the same rows as before (see supabase/tests).

drop policy activity_read on public.activity;
create policy activity_read on public.activity for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))) or (project_id is null and (data ->> 'entity') = any (array['assignment', 'timeOff', 'moveRequest', 'assignmentRequest', 'viewScope']) and (select private.is_staff())));

drop policy admin_audit_read on public.admin_audit;
create policy admin_audit_read on public.admin_audit for select to authenticated using ((select private.is_admin()));

drop policy assignment_requests_read on public.assignment_requests;
create policy assignment_requests_read on public.assignment_requests for select to authenticated using (created_by = (select auth.uid()) or (select private.is_scheduler()) or private.is_member(project_id));

drop policy assignments_read on public.assignments;
create policy assignments_read on public.assignments for select to authenticated using ((select private.is_staff()));

drop policy checklists_read on public.checklists;
create policy checklists_read on public.checklists for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy issue_attachments_read on public.issue_attachments;
create policy issue_attachments_read on public.issue_attachments for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))) and not private.issue_deleted(data ->> 'issueId'));

drop policy comments_read on public.issue_comments;
create policy comments_read on public.issue_comments for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))) and not private.issue_deleted(data ->> 'issueId'));

drop policy issue_people_read on public.issue_people;
create policy issue_people_read on public.issue_people for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))) and not private.issue_deleted(data ->> 'issueId'));

drop policy issues_read on public.issues;
create policy issues_read on public.issues for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))) and deleted_at is null);

drop policy locations_read on public.locations;
create policy locations_read on public.locations for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy lookups_read on public.lookups;
create policy lookups_read on public.lookups for select to authenticated using (project_id is null or (project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy meeting_minutes_read on public.meeting_minutes;
create policy meeting_minutes_read on public.meeting_minutes for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy po_lines_read on public.po_lines;
create policy po_lines_read on public.po_lines for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy portal_members_read on public.portal_members;
create policy portal_members_read on public.portal_members for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy portal_messages_read on public.portal_messages;
create policy portal_messages_read on public.portal_messages for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy project_directory_read on public.project_directory;
create policy project_directory_read on public.project_directory for select to authenticated using ((select private.is_staff()));

drop policy project_emails_read on public.project_emails;
create policy project_emails_read on public.project_emails for select to authenticated using ((project_id is not null and (project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id)))) or (project_id is null and (select private.is_admin())));

drop policy members_read on public.project_members;
create policy members_read on public.project_members for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated using ((id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(id))));

drop policy purchase_orders_read on public.purchase_orders;
create policy purchase_orders_read on public.purchase_orders for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy rfis_read on public.rfis;
create policy rfis_read on public.rfis for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy shipments_read on public.shipments;
create policy shipments_read on public.shipments for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));

drop policy status_reports_read on public.status_reports;
create policy status_reports_read on public.status_reports for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))) and (published_at is not null or (select private.is_staff())));

drop policy teams_read on public.teams;
create policy teams_read on public.teams for select to authenticated using ((select private.is_staff()));

drop policy time_off_read on public.time_off;
create policy time_off_read on public.time_off for select to authenticated using ((select private.is_staff()));

drop policy view_scopes_read on public.view_scopes;
create policy view_scopes_read on public.view_scopes for select to authenticated using ((select private.is_staff()));

drop policy workflow_messages_read on public.workflow_messages;
create policy workflow_messages_read on public.workflow_messages for select to authenticated using ((project_id is not null and (select private.is_active()) and ((select private.is_staff()) or private.is_member(project_id))));
