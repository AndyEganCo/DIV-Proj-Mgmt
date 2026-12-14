-- Only departments marked onSchedule show on the engineering team schedule (Andy: Engineers go on
-- the schedule, PMs and PCs on project teams). Engineers is marked, and everyone already on a
-- schedule team who has no department yet joins Engineers, so nobody drops off the schedule.
-- People with no department keep the old rule in the app (on a team or has bookings).
update public.lookups set data = data || '{"onSchedule": true}' where id = 'lk-department-0';
update public.profiles
set data = data || jsonb_build_object('departmentId', 'lk-department-0')
where coalesce(data ->> 'teamId', '') <> ''
  and coalesce(data ->> 'departmentId', '') = '';
