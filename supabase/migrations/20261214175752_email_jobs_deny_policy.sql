-- Say it out loud: no browser role may read or write the email queue. (They also have no
-- table rights on it; this policy makes the intent explicit and keeps the advisors clean.)
create policy email_jobs_no_browser on private.email_jobs as restrictive for all to anon, authenticated using (false) with check (false);
