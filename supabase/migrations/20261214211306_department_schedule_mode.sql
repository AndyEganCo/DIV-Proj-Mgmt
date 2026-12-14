-- Departments get a team schedule mode: always (Engineers), booked (shown only with a booking in
-- view, Outside Support Engineering, per Andy Dec 14) or off. onSchedule stays in step for old builds.
update public.lookups set data = data || '{"scheduleMode": "always", "onSchedule": true}' where id = 'lk-department-0';
update public.lookups set data = data || '{"scheduleMode": "booked", "onSchedule": false}' where id = 'lk-department-3';
