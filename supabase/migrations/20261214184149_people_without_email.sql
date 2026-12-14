-- People on the team schedule who have no email yet (for example names that come in from the
-- FP Engineering Smartsheet). They get an Auth account with no email and sign in off, so no
-- message can ever be sent to them and nobody can sign in as them. An admin adds the email later.
--
-- Both functions run only for the service role (the schedule-people Edge Function, after it has
-- checked that the caller is an admin). Nobody signed in, and nobody anonymous, can call them.
-- Everything happens in SQL, so the Auth server never sends a confirmation or any other email.

-- A profile for an account with no email has an empty email
create or replace function private.new_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  local text := split_part(coalesce(new.email, ''), '@', 1);
  pretty text := initcap(replace(replace(local, '.', ' '), '_', ' '));
begin
  insert into public.profiles (id, email, data)
  values (new.id, lower(coalesce(new.email, '')), jsonb_build_object('name', pretty, 'title', '', 'region', 'Faith & Performance', 'orgId', 'org-div', 'holidaySet', 'US', 'skills', '[]'::jsonb, 'avatarColor', '#141A55'))
  on conflict (id) do nothing;
  return new;
end $$;

-- Same guard as before, except that the email may change outside the API (set_person_email
-- below). Through the API (anon, authenticated) id and email still never change.
create or replace function private.profile_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  api boolean := current_user in ('anon', 'authenticated');
  self_fields text[] := array['name', 'phone', 'photoPath', 'holidaySet'];
  photo text := new.data ->> 'photoPath';
begin
  if new.id is distinct from old.id then raise exception 'id and email cannot change'; end if;
  if new.email is distinct from old.email and (api or old.email <> '') then raise exception 'id and email cannot change'; end if;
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

-- Adds a person with no email and sign in off. Returns their id.
create or replace function public.add_person_without_email(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := gen_random_uuid();
  clean text := btrim(coalesce(p_name, ''));
begin
  if length(clean) not between 1 and 120 then raise exception 'enter a name'; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, banned_until,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
    email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token,
    reauthentication_token, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', null, '', null,
    now() + interval '876000 hours', '{"provider":"email","providers":["email"]}', '{}', now(), now(),
    '', '', '', '', '', '', '', '', false, false);
  update public.profiles set data = data || jsonb_build_object('name', clean, 'signInOff', true) where id = uid;
  return uid;
end $$;

-- Gives a person who has no email their Diversified email. Sign in stays off and nothing is sent:
-- the email is written straight to the account, the Auth server is not asked to confirm it.
create or replace function public.set_person_email(p_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  clean text := lower(btrim(coalesce(p_email, '')));
begin
  if clean !~ '^[^\s@]+@onediversified\.com$' or length(clean) > 254 then raise exception 'use a @onediversified.com email'; end if;
  if not exists (select 1 from public.profiles where id = p_id and email = '') then raise exception 'this person already has an email'; end if;
  if exists (select 1 from auth.users where lower(email) = clean) then raise exception 'someone already has that email'; end if;
  update auth.users set email = clean, email_confirmed_at = now(), updated_at = now(),
    banned_until = greatest(coalesce(banned_until, now()), now() + interval '876000 hours')
  where id = p_id;
  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  values (p_id::text, p_id, jsonb_build_object('sub', p_id::text, 'email', clean, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
  update public.profiles set email = clean, data = data || '{"signInOff": true}' where id = p_id;
end $$;

revoke all on function public.add_person_without_email(text) from public, anon, authenticated;
revoke all on function public.set_person_email(uuid, text) from public, anon, authenticated;
grant execute on function public.add_person_without_email(text) to service_role;
grant execute on function public.set_person_email(uuid, text) to service_role;
