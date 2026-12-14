-- Rollout guard (Andy, Dec 14): nobody gets an issue email unless an admin turned email on for
-- them. One row per person. Separate from admin rights and from the sign in switch, so an admin
-- can turn email on for a regular user. Fail closed: no row, no email, whatever else is true.
create table public.email_allowed (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  added_by uuid default auth.uid() references public.profiles (id) on delete set null,
  added_at timestamptz not null default now()
);
alter table public.email_allowed enable row level security;
revoke all on public.email_allowed from anon;
grant select, insert, delete on public.email_allowed to authenticated;

-- Admins see and change the list; everyone else can only see whether they themselves are on it
create policy email_allowed_read on public.email_allowed for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy email_allowed_add on public.email_allowed for insert to authenticated
  with check ((select private.is_admin()));
create policy email_allowed_remove on public.email_allowed for delete to authenticated
  using ((select private.is_admin()));

create or replace function private.email_allowed_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.added_by := auth.uid();
  new.added_at := now();
  return new;
end $$;
revoke all on function private.email_allowed_stamp() from public, anon, authenticated;
create trigger stamp before insert on public.email_allowed for each row execute function private.email_allowed_stamp();

create or replace function private.email_can_receive(uid uuid, pid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    join public.email_allowed a on a.user_id = p.id
    where p.id = uid
      and coalesce(p.email, '') <> ''
      and (p.data -> 'signInOff') is distinct from 'true'::jsonb
      and (u.banned_until is null or u.banned_until <= now())
      and (p.app_role = 'admin' or exists (select 1 from public.project_members m where m.project_id = pid and m.user_id = uid))
  )
$$;
revoke all on function private.email_can_receive(uuid, text) from public, anon, authenticated;

-- Who starts on the list is set in the database by hand, not here (no addresses in the repo).
