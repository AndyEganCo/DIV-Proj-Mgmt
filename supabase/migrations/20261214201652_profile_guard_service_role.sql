-- The profile guard named private.is_admin() in an expression that also runs for the service role
-- (the schedule-people function). Postgres resolves every name in an expression before it runs,
-- and the service role has no use of the private schema, so every server side profile update
-- failed ("permission denied for schema private"): deactivate, sign in, add person details.
-- Same rules as before; the admin checks now sit inside "if api", so they run only for API callers.
create or replace function private.profile_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  api boolean := current_user in ('anon', 'authenticated');
  self_fields text[] := array['name', 'phone', 'photoPath', 'holidaySet'];
  photo text := new.data ->> 'photoPath';
  is_admin boolean;
begin
  if new.id is distinct from old.id then raise exception 'id and email cannot change'; end if;
  if new.email is distinct from old.email and (api or old.email <> '') then raise exception 'id and email cannot change'; end if;
  if api then
    is_admin := private.is_admin();
    -- Through the API (roles anon and authenticated) only an admin changes a role. The database
    -- owner, working in the Supabase dashboard or a migration, names the first admin.
    if new.app_role is distinct from old.app_role and not is_admin then
      raise exception 'only admins change roles';
    end if;
    if not is_admin then
      if new.id is distinct from (select auth.uid()) then raise exception 'only admins change other people'; end if;
      if (new.data - self_fields) is distinct from (old.data - self_fields) then
        raise exception 'only admins change title, team and sign in';
      end if;
    end if;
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
