-- Andy (Dec 14): three more departments, off the team schedule until he says otherwise.
do $$
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000000', true);
  perform set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000000"}', true);
  insert into public.lookups (id, data) values
    ('lk-department-3', '{"id": "lk-department-3", "list": "department", "value": "Outside Support Engineering", "sortOrder": 3, "projectId": null}'),
    ('lk-department-4', '{"id": "lk-department-4", "list": "department", "value": "Contractors", "sortOrder": 4, "projectId": null}'),
    ('lk-department-5', '{"id": "lk-department-5", "list": "department", "value": "Installers", "sortOrder": 5, "projectId": null}')
  on conflict (id) do nothing;
end $$;
