-- Vendor emails forwarded to projects@divprojmgmt.com, filed under a project (Andy, Dec 15).
--
-- Rows are written only by the Edge Function inbound-email (service role), after it has checked
-- the Resend webhook signature and that the sender is active Diversified staff with DMARC pass.
-- The browser never inserts. Attachments live in the private bucket project-emails under the
-- email's id.
--
-- Who:
--   * an email filed under a project: anyone who can see the project reads it (private.can_view);
--     the project team and leads (private.can_edit) mark it done or dismissed
--   * the admin inbox (no project: no number in the subject, or one we do not know): admins only.
--     An admin files it under a project or dismisses it.
--   * outsiders and deactivated people read nothing (staff_only, active_only)
--   * only project_id and status can change from the browser (column grant). Moving an email to
--     another project is for admins only. The server stamps who handled it and when.
--   * admins may delete an email; its files go with it (the app removes them first).

create table public.project_emails (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null unique check (length(provider_id) between 1 and 100),
  project_id text references public.projects (id) on delete set null,
  -- the project number found in the subject, kept for the admin inbox when it matched nothing
  project_ref text check (length(project_ref) <= 30),
  sender_id uuid references public.profiles (id) on delete set null,
  from_address text not null check (length(from_address) <= 320),
  from_name text not null default '' check (length(from_name) <= 200),
  subject text not null default '' check (length(subject) <= 500),
  body_text text not null default '' check (length(body_text) <= 100000),
  received_at timestamptz not null default now(),
  -- { tracking: [{ number, carrier }], poNumbers: [] }, found in the text by the function
  found jsonb not null default '{}'::jsonb check (jsonb_typeof(found) = 'object' and pg_column_size(found) < 16384),
  -- [{ name, path, size, type }]
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array' and pg_column_size(attachments) < 32768),
  status text not null default 'new' check (status in ('new', 'done', 'dismissed')),
  handled_by uuid references public.profiles (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index project_emails_project_idx on public.project_emails (project_id, received_at desc);
create index project_emails_inbox_idx on public.project_emails (received_at desc) where project_id is null;
create index project_emails_sender_idx on public.project_emails (sender_id);
create index project_emails_handled_idx on public.project_emails (handled_by);

alter table public.project_emails enable row level security;
revoke all on public.project_emails from anon, authenticated;
grant select on public.project_emails to authenticated;
grant update (project_id, status) on public.project_emails to authenticated;
grant delete on public.project_emails to authenticated;

create policy project_emails_read on public.project_emails for select to authenticated
  using ((project_id is not null and private.can_view(project_id)) or (project_id is null and (select private.is_admin())));
create policy project_emails_update on public.project_emails for update to authenticated
  using ((project_id is not null and private.can_edit(project_id)) or (select private.is_admin()))
  with check ((project_id is not null and private.can_edit(project_id)) or (select private.is_admin()));
create policy project_emails_delete on public.project_emails for delete to authenticated using ((select private.is_admin()));
create policy active_only on public.project_emails as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));
create policy staff_only on public.project_emails as restrictive for all to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));

-- Only an admin moves an email between projects or back to the inbox. Stamps who handled it.
create or replace function private.project_email_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select auth.uid()) is null then return new; end if; -- the Edge Function (service role)
  if new.project_id is distinct from old.project_id and not (select private.is_admin()) then
    raise exception 'Only an admin moves an email to another project';
  end if;
  if new.status is distinct from old.status or new.project_id is distinct from old.project_id then
    new.handled_by := (select auth.uid());
    new.handled_at := now();
  end if;
  return new;
end $$;
revoke all on function private.project_email_guard() from public, anon, authenticated;
create trigger a_guard before update on public.project_emails for each row execute function private.project_email_guard();

-- ---------------------------------------------------------------- attachments
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-emails', 'project-emails', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

-- Read a file when you can read its email (the row's own policy decides). Only the Edge Function
-- (service role) uploads; admins delete files before deleting an email.
create policy project_emails_files_read on storage.objects for select to authenticated
  using (bucket_id = 'project-emails' and exists (
    select 1 from public.project_emails e where e.id::text = split_part(name, '/', 1)));
create policy project_emails_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'project-emails' and (select private.is_admin()));
