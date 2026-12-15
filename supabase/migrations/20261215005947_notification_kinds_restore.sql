-- The checklists migration read the kind list in the old ARRAY['a'::text] form only, missed the
-- '{a,b}'::text[] form the status_reports migration wrote, and left only its own two kinds.
-- Puts back every kind the notice triggers use, plus any kind already allowed (both forms read).
-- When adding a notice kind later, read both forms like this, or every other kind is lost.
do $$
declare
  def text;
  kinds text[];
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c
  where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind_check';
  select array_agg(distinct k) into kinds from (
    select m[1] as k from regexp_matches(coalesce(def, ''), '''([a-z_]+)''', 'g') m
    union
    select unnest(string_to_array(m[1], ',')) from regexp_matches(coalesce(def, ''), '''\{([a-z_,]*)\}''', 'g') m
    union
    select unnest(array[
      'created', 'assigned', 'mentioned', 'replied', 'commented', 'status', 'closed',
      'booked', 'booking_changed', 'booking_removed',
      'request_approved', 'request_declined', 'move_approved', 'move_declined',
      'feature_status', 'feature_comment', 'minutes', 'rfi_sent', 'rfi_answered', 'rfi_closed',
      'status_report', 'checklist_problem', 'checklist_signed'
    ])
  ) x where k <> '';
  kinds := array(select k from unnest(kinds) k order by k);
  alter table public.notifications drop constraint if exists notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;
