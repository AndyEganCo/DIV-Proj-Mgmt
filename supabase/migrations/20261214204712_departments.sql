-- Departments: the group a person works in (Engineers, Project Managers, Project Coordinators),
-- separate from the engineering schedule team. A company wide list in lookups (list
-- "department"), so the existing policies apply: everyone signed in reads it, only admins
-- change it, and the audit trigger logs it. A person's department is profiles.data.departmentId,
-- which only admins can set (private.profile_guard keeps it out of self edits). It grants nothing.
do $$
begin
  -- The stamp trigger takes created_by from the caller; a migration has none, so name the system.
  -- Local to this statement's transaction.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000000', true);
  perform set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000000"}', true);
  insert into public.lookups (id, data) values
    ('lk-department-0', '{"id": "lk-department-0", "list": "department", "value": "Engineers", "sortOrder": 0, "projectId": null}'),
    ('lk-department-1', '{"id": "lk-department-1", "list": "department", "value": "Project Managers", "sortOrder": 1, "projectId": null}'),
    ('lk-department-2', '{"id": "lk-department-2", "list": "department", "value": "Project Coordinators", "sortOrder": 2, "projectId": null}')
  on conflict (id) do nothing;
end $$;
