# Emails

Branded emails for Diversified Project Hub on the beta (beta.divprojecthub.com). Sent through Resend.

## Files

- `src/emails/layout.ts`: the shared look (navy top bar with the Circle D logo, white card, gradient pill button, footer) and blocks (heading, paragraph, button, code box, details, quote). Tables and inline styles so Outlook, Gmail and phones render it; dark mode rules for clients that support them. No imports, so it also runs in a Supabase Edge Function later.
- `src/emails/auth.ts`: the Supabase Auth templates. `npm run emails:build` writes them to `supabase/templates/`. A test fails if the files drift from the code.
- `src/emails/notifications.ts`: issue assigned, mentioned, status changed, closed. Each returns `{ subject, html, text }` for Resend.
- `public/email/diversified-logo-white@2x.png`: the header logo, served from beta.divprojecthub.com. Rebuild with `node scripts/build-email-logo.cjs`.
- Previews: `node scripts/build-emails.ts --preview /tmp/email-preview` writes every email with sample data.

## Why links go to /auth/confirm

Outlook Safe Links opens every link in an email to scan it. Supabase's own `{{ .ConfirmationURL }}` signs in on the first open, so the scanner used it up before the person clicked. Our templates link to `/auth/confirm?token_hash=...&type=...`, a page that signs in only when the person presses its button. The sign in email also carries a 6 digit code that works on any device.

## Supabase setup (dashboard)

Authentication > Emails > SMTP Settings (custom SMTP on):

| Field | Value |
| --- | --- |
| Sender email | `hub@mail.divprojecthub.com` (a verified Resend domain) |
| Sender name | `Project Hub` (Andy, Dec 15: no "Diversified" in the sender) |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | A Resend API key with sending access. Never commit it. |

Authentication > Rate Limits: emails per hour 100.

Authentication > URL Configuration: Site URL `https://beta.divprojecthub.com`, redirect URL `https://beta.divprojecthub.com/**`.

Authentication > Emails > Templates. Paste each body from `supabase/templates/`:

| Supabase template | Subject | Body file |
| --- | --- | --- |
| Magic link | `Sign in to Project Hub` | `magic-link.html` |
| Invite user | `You have access to Diversified Project Hub` | `invite.html` |
| Change email address | `Confirm your new Project Hub email` | `email-change.html` |
| Reset password | `Set your Project Hub password` | `reset-password.html` |
| Reauthentication | `Your Project Hub verification code` | `reauthentication.html` |
| Confirm sign up | `Confirm your Project Hub email` | `confirm-signup.html` |

Confirm sign up is not used (no self sign up), but it is branded so a stray one never shows Supabase's default text. Reset password is the email behind Set or reset password on the sign in page, for a first password and a forgotten one. Supabase sends it only to existing accounts and answers the same either way; people whose sign in is off get the email but Supabase refuses its link and code.

## Issue emails (sent by the app)

When an issue is created, assigned, closed, changes status, or a comment @mentions someone, database
triggers queue one email per person in `private.email_jobs`
(`supabase/migrations/20261214175700_issue_email_notifications.sql`). The Edge Function
`supabase/functions/send-issue-emails` renders it with `src/emails/jobs.ts` and sends it through Resend.

- Who gets one: a Project Hub person who can see the project (member or admin), whose sign in is on,
  who did not make the change, and who has not turned that email off at `/settings/email`
  (`notification_prefs`, each person only their own row). Checked when queued and again before sending.
  Outside contacts never get these. Rows from an Excel tracker import send nothing.
- Created goes to the owner PM; assigned to the new assignee; status changes to the owner, assignee,
  responsible and watchers; closed also to people asked to hear when it closes.
- Waking the sender: the database calls the function with pg_net, with a random token kept in Supabase
  Vault (`email_worker_token`). The function passes it to `email_jobs_claim`, which checks it. A cron
  job (`issue-email-sweep`, every 5 minutes) retries failures (up to 4 tries) and clears sent rows after
  30 days. Jobs not sent within a day are dropped.
- Secrets (Supabase > Edge Functions > Secrets): `RESEND_API_KEY` (sending access, mail.divprojecthub.com
  only). Optional `EMAIL_FROM`, default `Project Hub <hub@mail.divprojecthub.com>`. Without the
  key, emails stay queued.
- The function deploys its own copy of `src/emails/{layout,notifications,jobs}.ts` in its `emails/`
  folder. `npm run emails:build` refreshes it; a test fails if the copies drift.
- Tests: `supabase/tests/email_test.sql` (run by `npm run test:rls`), `src/emails/__tests__/jobs.test.ts`.

### Who can get issue emails (rollout guard)

Nobody gets an issue email unless they have a row in `public.email_allowed`. It is separate from admin rights and from the sign in switch. Only admins can add or remove rows (RLS); everyone else can see only their own row. The check runs when an email is queued and again when the sender claims it, so removing a person stops emails already waiting. To turn email on for someone before the admin screen has a switch, run in the Supabase SQL editor:

    insert into public.email_allowed (user_id) select id from public.profiles where email = 'name@onediversified.com';

To lift the guard for everyone later, drop the `join public.email_allowed` line from `private.email_can_receive` in a new migration.
