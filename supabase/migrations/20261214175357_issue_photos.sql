-- Issue photos on real data, kept in Supabase Storage.
--
--   * Bucket issue-photos is private: no public URLs. The app downloads each photo with the
--     signed in person's session, so storage RLS checks every read.
--   * An object lives at {project_id}/{issue_id}/{attachment_id}.jpg. Only a member of that
--     project can upload there, and only for an issue that really is in that project.
--   * Only JPEG, at most 1 MB (the app resizes to about 200 KB, which also drops EXIF and GPS).
--   * Nobody overwrites a photo. The uploader, the issue's PM or an admin can remove it.
--   * public.issue_attachments holds one row per photo. The server works out its project,
--     path, uploader and time; the row can only point at a photo already uploaded there.

-- ---------------------------------------------------------------- bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('issue-photos', 'issue-photos', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

-- ---------------------------------------------------------------- table
create table public.issue_attachments (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  project_id text references public.projects (id) on delete cascade,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint issue_attachments_data_size check (pg_column_size(data) < 4096)
);
create index issue_attachments_project_idx on public.issue_attachments (project_id);

-- Who may remove a photo: an admin, or a member of the project who uploaded it or is the issue's PM.
create or replace function private.can_remove_issue_photo(pid text, issue_id text, uploader text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(pid) and (
    private.is_admin()
    or uploader = (select auth.uid())::text
    or exists (select 1 from public.issues i where i.id = issue_id and i.project_id = pid and i.data ->> 'ownerPmId' = (select auth.uid())::text)
  )
$$;

-- Whether this person may upload to this object path: the issue must be in that project and
-- they must be a member of it.
create or replace function private.can_upload_issue_photo(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select object_name ~ '^[^/]{1,64}/[^/]{1,64}/[A-Za-z0-9_-]{1,64}\.jpg$'
    and private.is_member(split_part(object_name, '/', 1))
    and exists (
      select 1 from public.issues i
      where i.id = split_part(object_name, '/', 2) and i.project_id = split_part(object_name, '/', 1)
    )
$$;

revoke all on function private.can_remove_issue_photo(text, text, text) from public, anon;
revoke all on function private.can_upload_issue_photo(text) from public, anon;
grant execute on function private.can_remove_issue_photo(text, text, text) to authenticated;
grant execute on function private.can_upload_issue_photo(text) to authenticated;

-- The server fills in what the browser may not choose. Photos never change once saved.
create or replace function private.attachment_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  issue_id text := new.data ->> 'issueId';
  p text;
begin
  if tg_op = 'UPDATE' then raise exception 'photos cannot be changed'; end if;
  if issue_id is null or new.project_id is null then raise exception 'issue not found'; end if;
  p := new.project_id || '/' || issue_id || '/' || new.id || '.jpg';
  if not exists (select 1 from storage.objects o where o.bucket_id = 'issue-photos' and o.name = p) then
    raise exception 'upload the photo first';
  end if;
  new.data := jsonb_build_object(
    'id', new.id,
    'issueId', issue_id,
    'projectId', new.project_id,
    'name', left(coalesce(nullif(btrim(new.data ->> 'name'), ''), 'Photo'), 120),
    'kind', 'photo',
    'url', '',
    'path', p,
    'uploadedById', (select auth.uid())::text,
    'uploadedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
  return new;
end $$;
revoke all on function private.attachment_fields() from public, anon, authenticated;

create trigger stamp before insert or update on public.issue_attachments for each row execute function private.stamp();
create trigger a_project_from_issue before insert or update on public.issue_attachments for each row execute function private.project_from_issue();
create trigger b_attachment_fields before insert or update on public.issue_attachments for each row execute function private.attachment_fields();

alter table public.issue_attachments enable row level security;
revoke all on public.issue_attachments from anon;
revoke update, truncate, references, trigger on public.issue_attachments from authenticated;

create policy issue_attachments_read on public.issue_attachments for select to authenticated
  using (private.is_member(project_id));
create policy issue_attachments_insert on public.issue_attachments for insert to authenticated
  with check (private.is_member(project_id));
create policy issue_attachments_delete on public.issue_attachments for delete to authenticated
  using (private.can_remove_issue_photo(project_id, data ->> 'issueId', created_by::text));

-- ---------------------------------------------------------------- storage policies
-- Scoped to this bucket only. No update policy: a photo cannot be overwritten.
create policy issue_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'issue-photos' and private.is_member(split_part(name, '/', 1)));
create policy issue_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'issue-photos' and private.can_upload_issue_photo(name));
create policy issue_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'issue-photos' and private.can_remove_issue_photo(split_part(name, '/', 1), split_part(name, '/', 2), owner_id));
