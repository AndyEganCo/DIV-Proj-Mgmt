// Writes the Supabase Auth email templates to supabase/templates/ from src/emails/auth.ts.
// With --preview <dir>, also writes every template and sample notification there for a look.
// Run from the repo root: npm run emails:build
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { AUTH_TEMPLATES } from '../src/emails/auth.ts'
import { issueAssignedEmail, issueClosedEmail, issueCreatedEmail, issueMentionedEmail, issueStatusChangedEmail } from '../src/emails/notifications.ts'
import { SAMPLE_DIGEST, SAMPLE_ISSUE } from '../src/emails/samples.ts'
import { renderDigest } from '../src/emails/digest.ts'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'supabase/templates')
mkdirSync(out, { recursive: true })
for (const t of AUTH_TEMPLATES) writeFileSync(join(out, t.file), t.html)
console.log(`Wrote ${AUTH_TEMPLATES.length} templates to supabase/templates`)

// The send-issue-emails Edge Function deploys its own copy of the notification templates
const FUNCTION_EMAIL_FILES = ['layout.ts', 'notifications.ts', 'jobs.ts', 'digest.ts']
// The portal-access function sends the portal invite
const PORTAL_EMAIL_FILES = ['layout.ts', 'portal.ts']
const portalDir = join(root, 'supabase/functions/portal-access/emails')
mkdirSync(portalDir, { recursive: true })
for (const f of PORTAL_EMAIL_FILES) copyFileSync(join(root, 'src/emails', f), join(portalDir, f))
const fnDir = join(root, 'supabase/functions/send-issue-emails/emails')
mkdirSync(fnDir, { recursive: true })
for (const f of FUNCTION_EMAIL_FILES) copyFileSync(join(root, 'src/emails', f), join(fnDir, f))
console.log(`Copied ${FUNCTION_EMAIL_FILES.length} email files to the send-issue-emails function`)

const i = process.argv.indexOf('--preview')
if (i > 0) {
  const dir = resolve(process.argv[i + 1] ?? 'email-preview')
  mkdirSync(dir, { recursive: true })
  const fill = (html: string) =>
    html.replaceAll('{{ .TokenHash }}', 'pkce_3f9a1c').replaceAll('{{ .Token }}', '482913').replaceAll('{{ .Email }}', 'marcus.bell@onediversified.com').replaceAll('{{ .NewEmail }}', 'mbell@onediversified.com')
  for (const t of AUTH_TEMPLATES) writeFileSync(join(dir, `auth-${t.file}`), fill(t.html))
  const notes = {
    'issue-created.html': issueCreatedEmail({ issue: SAMPLE_ISSUE, actor: 'Wes Harlan' }),
    'issue-assigned.html': issueAssignedEmail({ issue: SAMPLE_ISSUE, actor: 'Marcus Bell' }),
    'issue-mentioned.html': issueMentionedEmail({
      issue: SAMPLE_ISSUE,
      actor: 'Dana Whitfield',
      comment: '@Jordan Pike can you check the electrical drawings for the FOH circuit? The EC says it is shared with house lights.',
    }),
    'issue-status.html': issueStatusChangedEmail({ issue: SAMPLE_ISSUE, actor: 'Wes Harlan', from: 'In Progress', note: 'Waiting on the EC to confirm before we land the rack.' }),
    'issue-closed.html': issueClosedEmail({ issue: { ...SAMPLE_ISSUE, status: 'Complete', nextStep: null }, actor: 'Jordan Pike', closedOn: 'Mon, Dec 15', note: 'EC added circuit 14 at FOH. Verified at the panel.' }),
  }
  const digest = renderDigest(SAMPLE_DIGEST)
  if (digest) Object.assign(notes, { 'digest.html': digest })
  for (const [f, e] of Object.entries(notes)) writeFileSync(join(dir, f), e.html)
  console.log(`Wrote previews to ${dir}`)
}
