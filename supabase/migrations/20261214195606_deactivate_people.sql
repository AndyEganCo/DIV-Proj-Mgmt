-- Deactivated people: someone who quit or was let go. An admin deactivates them in Admin > Users
-- (Edge Function schedule-people, action deactivate), which bans their Auth account, takes them
-- off the email allowlist and sets profiles.data.deactivated. Their history stays.
--
-- The database also shuts them out at once, even while an old access token is still valid:
-- every helper that grants access says no for a deactivated person, and a restrictive policy on
-- every public table and on Storage refuses them anything at all.

create or replace function private.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and coalesce(p.data ->> 'deactivated', '') = 'true'
  )
$$;
revoke all on function private.is_active() from public, anon;
grant execute on function private.is_active() to authenticated;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.app_role = 'admin' and coalesce(p.data ->> 'deactivated', '') <> 'true'
    from public.profiles p where p.id = (select auth.uid())
  ), false)
$$;

create or replace function private.is_member(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select pid is not null and private.is_active() and (
    private.is_admin()
    or exists (select 1 from public.project_members m where m.project_id = pid and m.user_id = (select auth.uid()))
  )
$$;

create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and coalesce(p.data ->> 'deactivated', '') <> 'true'
      and (p.app_role = 'admin' or p.email like '%@onediversified.com')
  )
$$;

create or replace function private.is_leader() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and coalesce(p.data ->> 'deactivated', '') <> 'true'
      and (p.app_role = 'admin'
        or (p.email like '%@onediversified.com' and coalesce(p.data ->> 'title', '') ~* '(director|vice president|\mvp\M)'))
  )
$$;

create or replace function private.is_pm_of(pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select pid is not null and private.is_active()
    and exists (select 1 from public.projects p where p.id = pid and p.data ->> 'pmId' = (select auth.uid())::text)
$$;

-- A restrictive policy on every table in public and on Storage: a deactivated person gets nothing.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop policy if exists active_only on public.%I', t.tablename);
    execute format('create policy active_only on public.%I as restrictive for all to authenticated using ((select private.is_active())) with check ((select private.is_active()))', t.tablename);
  end loop;
end $$;
drop policy if exists active_only on storage.objects;
create policy active_only on storage.objects as restrictive for all to authenticated using ((select private.is_active())) with check ((select private.is_active()));

-- Email allowlist changes show in the admin audit log too. Its key is user_id, not id.
-- Writes by the Edge Functions run as the service role, with no auth.uid(); they name the admin
-- in data.changedBy. Only the service role or the database owner has no auth.uid(), so a
-- browser cannot pass someone else off as the actor.
create or replace function private.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
begin
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'updated_by') = (n - 'updated_at' - 'updated_by') then return null; end if;
  if tg_table_name = 'time_off' and r ->> 'user_id' is not null then return null; end if;
  if tg_table_name = 'lookups' and r ->> 'project_id' is not null then return null; end if;
  insert into public.admin_audit (actor_id, table_name, row_id, action, old_row, new_row)
  values (coalesce((select auth.uid()), nullif(n #>> '{data,changedBy}', '')::uuid), tg_table_name, coalesce(r ->> 'id', r ->> 'user_id'), lower(tg_op), o, n);
  return null;
end $$;
drop trigger if exists audit on public.email_allowed;
create trigger audit after insert or update or delete on public.email_allowed for each row execute function private.audit_row();
