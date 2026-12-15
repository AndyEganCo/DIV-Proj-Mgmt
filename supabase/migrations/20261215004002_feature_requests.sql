-- Feature requests board (Andy, Dec 15): Diversified staff post ideas for Project Hub and vote
-- them up or down, Reddit style. One vote per person per request. Admins set a status
-- (open, planned, in progress, done, declined) with an optional note. A status change tells the
-- author and everyone who upvoted it; a new comment tells the author. Bell and digest only.
--
-- Security:
--   * Only active Diversified staff (and admins) read or write any of it: private.is_staff().
--     Clients and contractors never see the board.
--   * Column grants decide what the browser can send. Score, counts, author and status stamps are
--     kept by the server (triggers) and can't be written through the API.
--   * Requests: the author edits title and details; only admins change status. Author or admin
--     deletes. Votes: a person reads and changes only their own vote. Comments: staff add, author
--     or admin deletes, nobody edits.

-- ---------------------------------------------------------------- tables
create table public.feature_requests (
  id bigint generated always as identity primary key,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  title text not null check (length(btrim(title)) between 3 and 140),
  body text not null default '' check (length(body) <= 4000),
  status text not null default 'open' check (status in ('open', 'planned', 'in_progress', 'done', 'declined')),
  status_note text check (length(status_note) <= 500),
  status_by uuid references public.profiles (id) on delete set null,
  status_at timestamptz,
  ups integer not null default 0,
  downs integer not null default 0,
  score integer not null default 0,
  comment_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index feature_requests_score_idx on public.feature_requests (score desc, created_at desc);
create index feature_requests_created_idx on public.feature_requests (created_at desc);
create index feature_requests_author_idx on public.feature_requests (author_id);
create index feature_requests_status_by_idx on public.feature_requests (status_by);

create table public.feature_request_votes (
  request_id bigint not null references public.feature_requests (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (request_id, user_id)
);
create index feature_request_votes_user_idx on public.feature_request_votes (user_id);

create table public.feature_request_comments (
  id bigint generated always as identity primary key,
  request_id bigint not null references public.feature_requests (id) on delete cascade,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index feature_request_comments_request_idx on public.feature_request_comments (request_id, created_at);
create index feature_request_comments_author_idx on public.feature_request_comments (author_id);

-- ---------------------------------------------------------------- grants
alter table public.feature_requests enable row level security;
alter table public.feature_request_votes enable row level security;
alter table public.feature_request_comments enable row level security;
revoke all on public.feature_requests, public.feature_request_votes, public.feature_request_comments from public, anon, authenticated;

grant select, delete on public.feature_requests to authenticated;
grant insert (title, body) on public.feature_requests to authenticated;
grant update (title, body, status, status_note) on public.feature_requests to authenticated;

grant select, delete on public.feature_request_votes to authenticated;
grant insert (request_id, value) on public.feature_request_votes to authenticated;
grant update (value) on public.feature_request_votes to authenticated;

grant select, delete on public.feature_request_comments to authenticated;
grant insert (request_id, body) on public.feature_request_comments to authenticated;

-- ---------------------------------------------------------------- policies
create policy feature_requests_read on public.feature_requests for select to authenticated
  using ((select private.is_staff()));
create policy feature_requests_add on public.feature_requests for insert to authenticated
  with check ((select private.is_staff()) and author_id = (select auth.uid()));
create policy feature_requests_edit on public.feature_requests for update to authenticated
  using ((select private.is_staff()) and (author_id = (select auth.uid()) or (select private.is_admin())))
  with check ((select private.is_staff()) and (author_id = (select auth.uid()) or (select private.is_admin())));
create policy feature_requests_remove on public.feature_requests for delete to authenticated
  using ((select private.is_staff()) and (author_id = (select auth.uid()) or (select private.is_admin())));
create policy active_only on public.feature_requests as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

create policy feature_request_votes_own_read on public.feature_request_votes for select to authenticated
  using (user_id = (select auth.uid()));
create policy feature_request_votes_own_add on public.feature_request_votes for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_staff()));
create policy feature_request_votes_own_change on public.feature_request_votes for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select private.is_staff()));
create policy feature_request_votes_own_remove on public.feature_request_votes for delete to authenticated
  using (user_id = (select auth.uid()));
create policy active_only on public.feature_request_votes as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

create policy feature_request_comments_read on public.feature_request_comments for select to authenticated
  using ((select private.is_staff()));
create policy feature_request_comments_add on public.feature_request_comments for insert to authenticated
  with check ((select private.is_staff()) and author_id = (select auth.uid()));
create policy feature_request_comments_remove on public.feature_request_comments for delete to authenticated
  using ((select private.is_staff()) and (author_id = (select auth.uid()) or (select private.is_admin())));
create policy active_only on public.feature_request_comments as restrictive for all to authenticated
  using ((select private.is_active())) with check ((select private.is_active()));

-- ---------------------------------------------------------------- stamping and guards
-- Author, counts and status stamps come from the server. Only admins change status.
create or replace function private.feature_request_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := (select auth.uid());
    new.status := 'open';
    new.status_note := null;
    new.status_by := null;
    new.status_at := null;
    new.ups := 0;
    new.downs := 0;
    new.score := 0;
    new.comment_count := 0;
    new.created_at := now();
    new.updated_at := now();
    new.title := btrim(new.title);
    return new;
  end if;
  new.id := old.id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  new.title := btrim(new.title);
  if new.title is distinct from old.title or new.body is distinct from old.body then
    new.updated_at := now();
  end if;
  if new.status is distinct from old.status or new.status_note is distinct from old.status_note then
    -- Counter updates from the vote and comment triggers never reach here
    if (select auth.uid()) is not null and not (select private.is_admin()) then
      raise exception 'Only admins set the status of a feature request' using errcode = '42501';
    end if;
    new.status_by := (select auth.uid());
    new.status_at := now();
  end if;
  return new;
end $$;

create trigger feature_requests_stamp before insert or update on public.feature_requests
  for each row execute function private.feature_request_stamp();

create or replace function private.feature_request_vote_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := (select auth.uid());
    new.created_at := now();
  else
    new.user_id := old.user_id;
    new.request_id := old.request_id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger feature_request_votes_stamp before insert or update on public.feature_request_votes
  for each row execute function private.feature_request_vote_stamp();

create or replace function private.feature_request_comment_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.author_id := (select auth.uid());
  new.created_at := now();
  new.body := btrim(new.body);
  return new;
end $$;

create trigger feature_request_comments_stamp before insert on public.feature_request_comments
  for each row execute function private.feature_request_comment_stamp();

-- ---------------------------------------------------------------- counts
create or replace function private.feature_request_recount(rid bigint) returns void
language sql security definer set search_path = '' as $$
  update public.feature_requests r set
    ups = c.ups, downs = c.downs, score = c.ups - c.downs,
    comment_count = (select count(*) from public.feature_request_comments m where m.request_id = rid)
  from (
    select count(*) filter (where v.value = 1) as ups, count(*) filter (where v.value = -1) as downs
    from public.feature_request_votes v where v.request_id = rid
  ) c
  where r.id = rid
$$;

create or replace function private.feature_request_counts() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.feature_request_recount(coalesce(new.request_id, old.request_id));
  return null;
end $$;

create trigger feature_request_votes_count after insert or update or delete on public.feature_request_votes
  for each row execute function private.feature_request_counts();
create trigger feature_request_comments_count after insert or delete on public.feature_request_comments
  for each row execute function private.feature_request_counts();

-- The author upvotes their own request, like Reddit. They can take it back.
create or replace function private.feature_request_self_vote() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.author_id is not null then
    insert into public.feature_request_votes (request_id, user_id, value) values (new.id, new.author_id, 1)
    on conflict do nothing;
  end if;
  return null;
end $$;

create trigger feature_requests_self_vote after insert on public.feature_requests
  for each row execute function private.feature_request_self_vote();

-- ---------------------------------------------------------------- notices
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'created', 'assigned', 'mentioned', 'replied', 'commented', 'status', 'closed',
  'booked', 'booking_changed', 'booking_removed',
  'request_approved', 'request_declined', 'move_approved', 'move_declined',
  'feature_status', 'feature_comment'
));

create or replace function private.feature_status_label(s text) returns text
language sql immutable set search_path = '' as $$
  select case s when 'open' then 'Open' when 'planned' then 'Planned' when 'in_progress' then 'In progress'
    when 'done' then 'Done' when 'declined' then 'Declined' else s end
$$;

-- Status changed: the author and every upvoter hear about it, never the admin who changed it.
-- private.add_notice skips the actor and anyone deactivated, and never blocks the save.
create or replace function private.feature_request_status_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  who uuid;
begin
  if new.status is not distinct from old.status or actor is null then return null; end if;
  for who in
    select new.author_id
    union
    select v.user_id from public.feature_request_votes v where v.request_id = new.id and v.value = 1
  loop
    perform private.add_notice('feature_status', who, actor, null, null, new.id::text,
      case when who = new.author_id then 'Your feature request is now ' else 'A request you voted for is now ' end
        || private.feature_status_label(new.status),
      new.title, private.excerpt(new.status_note), '/feature-requests/' || new.id);
  end loop;
  return null;
end $$;

create trigger feature_requests_status_notices after update of status on public.feature_requests
  for each row execute function private.feature_request_status_notices();

-- New comment: the request's author hears about it, unless they wrote it
create or replace function private.feature_request_comment_notices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r public.feature_requests;
begin
  if new.author_id is null then return null; end if;
  select * into r from public.feature_requests where id = new.request_id;
  perform private.add_notice('feature_comment', r.author_id, new.author_id, null, null, r.id::text,
    private.person_name(new.author_id) || ' commented on your feature request',
    r.title, private.excerpt(new.body), '/feature-requests/' || r.id);
  return null;
end $$;

create trigger feature_request_comments_notices after insert on public.feature_request_comments
  for each row execute function private.feature_request_comment_notices();

revoke all on function private.feature_request_recount(bigint) from public, anon, authenticated;
revoke all on function private.feature_request_counts() from public, anon, authenticated;
revoke all on function private.feature_request_self_vote() from public, anon, authenticated;
revoke all on function private.feature_request_status_notices() from public, anon, authenticated;
revoke all on function private.feature_request_comment_notices() from public, anon, authenticated;
revoke all on function private.feature_status_label(text) from public, anon;
