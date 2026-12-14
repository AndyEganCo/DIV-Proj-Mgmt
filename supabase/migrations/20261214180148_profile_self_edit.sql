-- Profile page: people edit their own name, phone, photo and holiday calendar. Admins edit anyone.
--
-- Title, team, region, skills and sign in stay admin only, because titles decide scheduling
-- rights (private.is_leader looks for director or vice president). The guard below compares
-- the whole record, so any field not on the self edit list is locked for non admins, including
-- fields added later.
--
-- Photos live in a private Storage bucket, avatars, at {user id}/{file}. A person writes only
-- their own folder (admins any). Diversified staff can see every photo, nobody else.

-- ---------------------------------------------------------------- profiles
create or replace function private.profile_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  api boolean := current_user in ('anon', 'authenticated');
  self_fields text[] := array['name', 'phone', 'photoPath', 'holidaySet'];
  photo text := new.data ->> 'photoPath';
begin
  if new.id is distinct from old.id or new.email is distinct from old.email then raise exception 'id and email cannot change'; end if;
  -- Through the API (roles anon and authenticated) only an admin changes a role. The database
  -- owner, working in the Supabase dashboard or a migration, names the first admin.
  if new.app_role is distinct from old.app_role and api and not private.is_admin() then
    raise exception 'only admins change roles';
  end if;
  if api and not private.is_admin() then
    if new.id is distinct from (select auth.uid()) then raise exception 'only admins change other people'; end if;
    if (new.data - self_fields) is distinct from (old.data - self_fields) then
      raise exception 'only admins change title, team and sign in';
    end if;
  end if;
  if api then
    if jsonb_typeof(new.data) <> 'object' or pg_column_size(new.data) > 16384 then raise exception 'profile is too large'; end if;
    if length(btrim(coalesce(new.data ->> 'name', ''))) not between 1 and 120 then raise exception 'enter a name'; end if;
    if length(coalesce(new.data ->> 'phone', '')) > 40 then raise exception 'phone is too long'; end if;
    if coalesce(new.data ->> 'holidaySet', 'US') not in ('US', 'IN') then raise exception 'unknown holiday calendar'; end if;
    -- A photo must be a file in this person's own folder
    if photo is not null and photo !~ ('^' || new.id::text || '/[A-Za-z0-9_-]{1,64}\.(jpg|png|webp)$') then
      raise exception 'photo must be in your own folder';
    end if;
  end if;
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end $$;

-- One update policy: a person updates their own row, admins any row. The guard decides which fields.
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or private.is_admin())
  with check (id = (select auth.uid()) or private.is_admin());

-- ---------------------------------------------------------------- photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.is_staff());
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_admin()));
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_admin()))
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_admin()));
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_admin()));
