-- Admin area: an audit log of admin changes, and a guard so an admin cannot change their own role.
--
-- admin_audit is written only by triggers (security definer) on the tables admins manage:
-- people (profiles), teams, projects, project teams, global lists, view scopes and holidays.
-- Nobody can add, change or delete a log row through the API. Only admins can read it.
-- Personal PTO and Comp rows are left out on purpose: they are not admin changes.

create table public.admin_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  table_name text not null,
  row_id text not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_row jsonb,
  new_row jsonb
);
create index admin_audit_at_idx on public.admin_audit (at desc);
create index admin_audit_actor_idx on public.admin_audit (actor_id);

alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from public, anon, authenticated;
grant select on public.admin_audit to authenticated;
create policy admin_audit_read on public.admin_audit for select to authenticated using (private.is_admin());

create or replace function private.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
begin
  -- Saves that change nothing but the stamp are not news
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'updated_by') = (n - 'updated_at' - 'updated_by') then return null; end if;
  -- Only holidays from time off, and only global lists from lookups
  if tg_table_name = 'time_off' and r ->> 'user_id' is not null then return null; end if;
  if tg_table_name = 'lookups' and r ->> 'project_id' is not null then return null; end if;
  insert into public.admin_audit (actor_id, table_name, row_id, action, old_row, new_row)
  values ((select auth.uid()), tg_table_name, r ->> 'id', lower(tg_op), o, n);
  return null;
end $$;
revoke all on function private.audit_row() from public, anon, authenticated;

create trigger audit after insert or update or delete on public.profiles for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.teams for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.projects for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.project_members for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.view_scopes for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.time_off for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.lookups for each row execute function private.audit_row();

-- An admin cannot change their own role, so there is always at least one admin and nobody
-- locks themselves out by accident. Another admin makes the change.
create or replace function private.role_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.app_role is distinct from old.app_role and current_user in ('anon', 'authenticated') and new.id = (select auth.uid()) then
    raise exception 'you cannot change your own role';
  end if;
  return new;
end $$;
revoke all on function private.role_guard() from public, anon, authenticated;
create trigger role_guard before update of app_role on public.profiles for each row execute function private.role_guard();
