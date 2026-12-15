-- Divisions: the level above departments and teams (Sports, Media, Faith and Performance).
-- A company wide list in lookups (list "division"), like departments, so the existing policies
-- apply: staff read it, only admins change it, outsiders read nothing (staff_only), and the audit
-- trigger logs every change. No new table. data.units holds the D365 business unit codes (HOW,
-- SLE, MaE) whose projects belong to the division. A person's division is
-- profiles.data.divisionId, which only admins can set (private.profile_guard keeps every key but
-- name, phone, photoPath and holidaySet out of self edits). It grants nothing.
-- Everyone on beta today works HOW projects, so they start in Faith and Performance.
do $$
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000000', true);
  perform set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000000"}', true);
  insert into public.lookups (id, data) values
    ('lk-division-0', '{"id": "lk-division-0", "list": "division", "value": "Faith and Performance", "sortOrder": 0, "projectId": null, "units": ["HOW"]}'),
    ('lk-division-1', '{"id": "lk-division-1", "list": "division", "value": "Sports", "sortOrder": 1, "projectId": null, "units": ["SLE"]}'),
    ('lk-division-2', '{"id": "lk-division-2", "list": "division", "value": "Media", "sortOrder": 2, "projectId": null, "units": ["MaE"]}')
  on conflict (id) do nothing;
  update public.profiles
  set data = data || '{"divisionId": "lk-division-0"}'
  where coalesce(data ->> 'divisionId', '') = '';
end $$;
