-- Mention anyone at Diversified on an issue update (Andy, Dec 14).
-- The @ list suggests the project team first and searches everyone at Diversified. Someone off the
-- team could not open the issue under RLS, so a mention in an update or reply brings them onto the
-- project team, with exactly the checks assigning uses (private.issue_person_member): the author
-- must be active staff on the project, and only active, non admin Diversified staff join. Clients,
-- contractors and deactivated people are never brought in, and membership is never removed here.
-- Runs before z_comment_emails so the mention email finds them on the team.
create or replace function private.comment_mention_members() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m text;
  uid uuid;
begin
  if new.project_id is null or jsonb_typeof(new.data -> 'mentionIds') is distinct from 'array' then return null; end if;
  for m in select distinct x from jsonb_array_elements_text(new.data -> 'mentionIds') x limit 20
  loop
    begin
      uid := m::uuid;
    exception when invalid_text_representation then
      continue;
    end;
    perform private.issue_person_member(new.project_id, uid);
  end loop;
  return null;
end $$;
revoke all on function private.comment_mention_members() from public, anon, authenticated;

create trigger y_comment_mention_members after insert on public.issue_comments
  for each row execute function private.comment_mention_members();
