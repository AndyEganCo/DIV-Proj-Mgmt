import { APP_ORIGIN, button, details, emailLayout, esc, eyebrow, heading, linkFallback, paragraph, quote, raw, type Content } from './layout.ts'

/**
 * Issue notification emails, ready for the server to send through Resend once notifications
 * leave the app. Each one returns a subject, the HTML body and a plain text body (Resend sends
 * both, which helps delivery and suits people who read plain text).
 *
 * Everything people typed (titles, names, comments) is escaped here. Callers pass plain values.
 */

export interface IssueEmailData {
  projectId: string
  /** As people say it, such as "HOWATLAN-0020648 The Village Phase 2" */
  projectLabel: string
  issueId: string
  /** Display key, such as T-0042 */
  key: string
  title: string
  status: string
  priority: string
  /** Already formatted for people, such as "Thu, Dec 18" */
  due?: string | null
  assignee?: string | null
  owner?: string | null
  nextStep?: string | null
}

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

/** Where people turn issue emails on and off. */
export const EMAIL_SETTINGS_URL = `${APP_ORIGIN}/settings/email`

export const issueUrl = (i: Pick<IssueEmailData, 'projectId' | 'issueId'>) =>
  `${APP_ORIGIN}/projects/${encodeURIComponent(i.projectId)}/issues/${encodeURIComponent(i.issueId)}`

// Status colors from the app, used only to mark status (red blocking, orange waiting, capri done, plum on hold).
const STATUS_TONE: Record<string, [fg: string, bg: string]> = {
  'Not Started': ['#4A5068', '#EEF0F5'],
  'In Progress': ['#0762C8', '#E6F1FC'],
  'Waiting on Info': ['#A85A00', '#FFF1E2'],
  'On Hold': ['#A5119E', '#F8E8F7'],
  Complete: ['#00796F', '#E0F6F4'],
  Cancelled: ['#4A5068', '#EEF0F5'],
  Critical: ['#C10016', '#FDE7EA'],
  High: ['#A85A00', '#FFF1E2'],
}

/** A small rounded label, like StatusBadge in the app. */
export function badge(text: string): Content {
  const [fg, bg] = STATUS_TONE[text] ?? ['#4A5068', '#EEF0F5']
  return raw(
    `<span style="display:inline-block;padding:2px 8px;border-radius:6px;background-color:${bg};color:${fg};font-size:12px;line-height:18px;font-weight:600;white-space:nowrap;">${esc(text)}</span>`,
  )
}

function issueTitle(i: IssueEmailData): string {
  return `<p class="em-text" style="margin:0 0 16px;font-family:Inter,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:24px;font-weight:600;color:#141A55;"><span class="em-muted" style="color:#5F6680;font-weight:600;">${esc(i.key)}</span>&nbsp; <span class="em-head" style="color:#141A55;">${esc(i.title)}</span></p>`
}

function issueDetails(i: IssueEmailData, extra: [string, Content][] = []): string {
  return details([
    ...extra,
    ['Priority', badge(i.priority)],
    ['Due', i.due ?? ''],
    ['Assigned to', i.assignee ?? ''],
    ['Owner', i.owner ?? ''],
    ['Next step', i.nextStep ?? ''],
  ])
}

function textBlock(lines: (string | null | undefined | false)[]): string {
  return lines.filter((l) => l !== null && l !== undefined && l !== false).join('\n')
}

const textDetails = (i: IssueEmailData) =>
  [
    `Priority: ${i.priority}`,
    i.due ? `Due: ${i.due}` : null,
    i.assignee ? `Assigned to: ${i.assignee}` : null,
    i.owner ? `Owner: ${i.owner}` : null,
    i.nextStep ? `Next step: ${i.nextStep}` : null,
  ].filter(Boolean) as string[]

const FOOTER_TEXT = 'Diversified Project Hub, beta.divprojmgmt.com'

function render(input: {
  subject: string
  preheader: string
  issue: IssueEmailData
  headline: string
  intro?: string
  block?: string
  extra?: [string, Content][]
  reason: string
  text: string[]
}): RenderedEmail {
  const url = issueUrl(input.issue)
  const html = emailLayout({
    title: input.subject,
    preheader: input.preheader,
    body: [
      eyebrow(input.issue.projectLabel),
      heading(input.headline),
      input.intro ? paragraph(input.intro) : '',
      issueTitle(input.issue),
      input.block ?? '',
      issueDetails(input.issue, input.extra),
      button('Open issue', url),
      linkFallback(url),
    ]
      .filter(Boolean)
      .join('\n'),
    reason: raw(
      `${esc(input.reason)} <a href="${EMAIL_SETTINGS_URL}" style="color:#8A90A6;text-decoration:underline;">Choose which emails you get</a>.`,
    ),
  })
  const text = textBlock([
    input.headline,
    input.issue.projectLabel,
    '',
    `${input.issue.key} ${input.issue.title}`,
    ...input.text,
    ...textDetails(input.issue),
    '',
    `Open issue: ${url}`,
    '',
    input.reason,
    `Choose which emails you get: ${EMAIL_SETTINGS_URL}`,
    FOOTER_TEXT,
  ])
  return { subject: input.subject, html, text }
}

export function issueCreatedEmail(p: { issue: IssueEmailData; actor: string }): RenderedEmail {
  const { issue, actor } = p
  return render({
    subject: `New issue ${issue.key}: ${issue.title}`,
    preheader: `${actor} logged a new issue on ${issue.projectLabel}.`,
    issue,
    headline: `${actor} logged a new issue`,
    intro: 'You own this issue as the project PM.',
    extra: [['Status', badge(issue.status)]],
    reason: 'You got this email because a new issue names you as its owner.',
    text: [`Status: ${issue.status}`],
  })
}

export function issueAssignedEmail(p: { issue: IssueEmailData; actor: string }): RenderedEmail {
  const { issue, actor } = p
  return render({
    subject: `${issue.key} assigned to you: ${issue.title}`,
    preheader: `${actor} assigned you an issue on ${issue.projectLabel}.`,
    issue,
    headline: `${actor} assigned you an issue`,
    extra: [['Status', badge(issue.status)]],
    reason: 'You got this email because an issue was assigned to you.',
    text: [`Status: ${issue.status}`],
  })
}

export function issueMentionedEmail(p: { issue: IssueEmailData; actor: string; comment: string }): RenderedEmail {
  const { issue, actor, comment } = p
  const short = comment.length > 1200 ? `${comment.slice(0, 1200).trimEnd()}...` : comment
  return render({
    subject: `${actor} mentioned you on ${issue.key}: ${issue.title}`,
    preheader: short.replace(/\s+/g, ' ').slice(0, 120),
    issue,
    headline: `${actor} mentioned you`,
    block: quote(short, actor),
    extra: [['Status', badge(issue.status)]],
    reason: 'You got this email because someone mentioned you in a comment.',
    text: ['', `"${short}"`, `${actor}`, '', `Status: ${issue.status}`],
  })
}

export function issueStatusChangedEmail(p: { issue: IssueEmailData; actor: string; from: string; note?: string | null }): RenderedEmail {
  const { issue, actor, from, note } = p
  return render({
    subject: `${issue.key} is now ${issue.status}: ${issue.title}`,
    preheader: `${actor} moved it from ${from} to ${issue.status}.`,
    issue,
    headline: `${issue.key} is now ${issue.status}`,
    intro: `${actor} changed the status from ${from} to ${issue.status}.`,
    block: note ? quote(note, actor) : '',
    extra: [['Status', raw(`${esc(from)} &nbsp;to&nbsp; ${(badge(issue.status) as { __html: string }).__html}`)]],
    reason: 'You got this email because you own, are assigned to, or watch this issue.',
    text: [`Status: ${from} to ${issue.status}`, note ? `Note from ${actor}: ${note}` : null].filter(Boolean) as string[],
  })
}

export function issueClosedEmail(p: { issue: IssueEmailData; actor: string; note?: string | null; closedOn?: string | null }): RenderedEmail {
  const { issue, actor, note, closedOn } = p
  const cancelled = issue.status === 'Cancelled'
  const verb = cancelled ? 'cancelled' : 'closed'
  return render({
    subject: `${issue.key} ${verb}: ${issue.title}`,
    preheader: `${actor} ${verb} it${closedOn ? ` on ${closedOn}` : ''}.`,
    issue,
    headline: `${issue.key} was ${verb}`,
    intro: cancelled ? `${actor} cancelled this issue. No more work is planned on it.` : `${actor} marked this issue complete.`,
    block: note ? quote(note, actor) : '',
    extra: [
      ['Status', badge(issue.status)],
      ['Closed', closedOn ?? ''],
    ],
    reason: 'You got this email because you own, are assigned to, or asked to hear when this issue closes.',
    text: [`Status: ${issue.status}`, closedOn ? `Closed: ${closedOn}` : null, note ? `Note from ${actor}: ${note}` : null].filter(Boolean) as string[],
  })
}
