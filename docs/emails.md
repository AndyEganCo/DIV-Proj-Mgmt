# Emails

Branded emails for Diversified Project Hub on the beta (beta.divprojmgmt.com). Sent through Resend.

## Files

- `src/emails/layout.ts`: the shared look (navy top bar with the Circle D logo, white card, gradient pill button, footer) and blocks (heading, paragraph, button, code box, details, quote). Tables and inline styles so Outlook, Gmail and phones render it; dark mode rules for clients that support them. No imports, so it also runs in a Supabase Edge Function later.
- `src/emails/auth.ts`: the Supabase Auth templates. `npm run emails:build` writes them to `supabase/templates/`. A test fails if the files drift from the code.
- `src/emails/notifications.ts`: issue assigned, mentioned, status changed, closed. Each returns `{ subject, html, text }` for Resend.
- `public/email/diversified-logo-white@2x.png`: the header logo, served from beta.divprojmgmt.com. Rebuild with `node scripts/build-email-logo.cjs`.
- Previews: `node scripts/build-emails.ts --preview /tmp/email-preview` writes every email with sample data.

## Why links go to /auth/confirm

Outlook Safe Links opens every link in an email to scan it. Supabase's own `{{ .ConfirmationURL }}` signs in on the first open, so the scanner used it up before the person clicked. Our templates link to `/auth/confirm?token_hash=...&type=...`, a page that signs in only when the person presses its button. The sign in email also carries a 6 digit code that works on any device.

## Supabase setup (dashboard)

Authentication > Emails > SMTP Settings (custom SMTP on):

| Field | Value |
| --- | --- |
| Sender email | `hub@mail.divprojmgmt.com` (a verified Resend domain) |
| Sender name | `Diversified Project Hub` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | A Resend API key with sending access. Never commit it. |

Authentication > Rate Limits: emails per hour 100.

Authentication > URL Configuration: Site URL `https://beta.divprojmgmt.com`, redirect URL `https://beta.divprojmgmt.com/**`.

Authentication > Emails > Templates. Paste each body from `supabase/templates/`:

| Supabase template | Subject | Body file |
| --- | --- | --- |
| Magic link | `Sign in to Project Hub` | `magic-link.html` |
| Invite user | `You have access to Diversified Project Hub` | `invite.html` |
| Change email address | `Confirm your new Project Hub email` | `email-change.html` |
| Reauthentication | `Your Project Hub verification code` | `reauthentication.html` |

Confirm signup and Reset password are not used (no self sign up, no passwords).
