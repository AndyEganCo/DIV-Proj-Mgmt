-- Andy (Dec 14): the schedule's Project teams tab is for PMs and PCs to track the projects they
-- are on, start to finish. Departments with projectTeams show there; engineers do not.
update public.lookups set data = data || '{"projectTeams": true}' where id in ('lk-department-1', 'lk-department-2');
