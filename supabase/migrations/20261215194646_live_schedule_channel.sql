-- Live team schedule (Andy, Dec 15): who else has the schedule open (presence) and a nudge after
-- someone saves a booking or time off, on the private Realtime channel "schedule".
-- Only active Diversified staff may join, see who is there, show themselves or send a nudge.
-- Clients, contractors, deactivated people and anyone not signed in get nothing.
-- The channel carries no project data: presence holds a person's id, and a nudge holds table
-- names; everyone then reads the rows again through the usual row level security.
-- No table is added to the supabase_realtime publication (no postgres_changes).

create policy "staff read the schedule channel" on realtime.messages
  for select to authenticated
  using (
    (select realtime.topic()) = 'schedule'
    and extension in ('presence', 'broadcast')
    and (select private.is_staff())
  );

create policy "staff write the schedule channel" on realtime.messages
  for insert to authenticated
  with check (
    (select realtime.topic()) = 'schedule'
    and extension in ('presence', 'broadcast')
    and (select private.is_staff())
  );
