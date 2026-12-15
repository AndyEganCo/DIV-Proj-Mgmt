import { issueAssignedEmail, issueClosedEmail, issueCreatedEmail, issueMentionedEmail, issueStatusChangedEmail, type IssueEmailData, type RenderedEmail } from './notifications.ts'

/**
 * Turns a queued email (as public.email_jobs_claim hands it out) into the email to send.
 * Shared by the send-issue-emails Edge Function (a copy lives in its emails/ folder, kept in
 * step by npm run emails:build) and the tests. No imports beyond the templates, so it runs in Deno.
 */

export type EmailJobKind = 'created' | 'assigned' | 'mentioned' | 'status' | 'closed'

export interface EmailJob {
  id: number
  kind: EmailJobKind
  to: string
  toName?: string | null
  actor: string
  from?: string | null
  comment?: string | null
  issue: {
    projectId: string
    projectLabel: string
    issueId: string
    seq?: number | string | null
    title?: string | null
    status?: string | null
    priority?: string | null
    dueDate?: string | null
    closedDate?: string | null
    nextStep?: string | null
    assignee?: string | null
    owner?: string | null
  }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-12-18" to "Fri, Dec 18". Anything else comes back empty. */
export function formatEmailDate(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (Number.isNaN(d.getTime())) return null
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

export function issueKey(seq: number | string | null | undefined): string {
  const n = Number(seq)
  return Number.isFinite(n) && n > 0 ? `#${Math.trunc(n)}` : 'Issue'
}

const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

/** The email for a job, or null when the job cannot become a sensible email. */
export function renderEmailJob(job: EmailJob): (RenderedEmail & { to: string }) | null {
  if (!job || typeof job.to !== 'string' || !EMAIL_RE.test(job.to) || !job.issue?.issueId) return null
  const i = job.issue
  const issue: IssueEmailData = {
    projectId: i.projectId,
    projectLabel: i.projectLabel || 'Project Hub',
    issueId: i.issueId,
    key: issueKey(i.seq),
    title: (i.title ?? '').trim() || 'Untitled issue',
    status: i.status || 'Not Started',
    priority: i.priority || 'Medium',
    due: formatEmailDate(i.dueDate),
    assignee: i.assignee ?? null,
    owner: i.owner ?? null,
    nextStep: i.nextStep?.trim() || null,
  }
  const actor = job.actor?.trim() || 'Someone'
  let email: RenderedEmail
  switch (job.kind) {
    case 'created':
      email = issueCreatedEmail({ issue, actor })
      break
    case 'assigned':
      email = issueAssignedEmail({ issue, actor })
      break
    case 'mentioned':
      email = issueMentionedEmail({ issue, actor, comment: job.comment?.trim() || '(The comment was removed.)' })
      break
    case 'status':
      email = issueStatusChangedEmail({ issue, actor, from: job.from || 'Not Started' })
      break
    case 'closed':
      email = issueClosedEmail({ issue, actor, closedOn: formatEmailDate(i.closedDate) })
      break
    default:
      return null
  }
  // Subjects are one line: a title with a line break must not add mail headers
  return { ...email, subject: email.subject.replace(/[\r\n]+/g, ' ').slice(0, 250), to: job.to }
}

/**
 * Project addresses use the D365 number (/projects/HOWATLAN-0017325). The queue carries the
 * internal project id, so the function looks the numbers up and swaps them in here. A project
 * missing from the map keeps its id, which the app still opens (it redirects to the number).
 */
export type ProjectNumbers = Record<string, string>

export function withProjectNumber(job: EmailJob, numbers: ProjectNumbers): EmailJob {
  const n = job?.issue?.projectId ? numbers[job.issue.projectId] : undefined
  return n ? { ...job, issue: { ...job.issue, projectId: n } } : job
}
