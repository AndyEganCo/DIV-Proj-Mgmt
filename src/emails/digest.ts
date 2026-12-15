import { APP_ORIGIN, EMAIL_BRAND, button, emailLayout, esc, heading, linkFallback, paragraph, raw } from './layout.ts'
import { EMAIL_SETTINGS_URL, type RenderedEmail } from './notifications.ts'

/**
 * The morning digest: one email listing a person's notifications that are still unread and that
 * no earlier digest listed. public.digest_claim hands these out; the send-issue-emails Edge
 * Function renders and sends them. No imports beyond the layout, so it runs in Deno.
 */

export interface DigestItem {
  kind: string
  title: string
  body?: string | null
  detail?: string | null
  context?: string | null
  /** An app path, such as /projects/p-1/tasks/i-9 */
  link: string
  createdAt?: string | null
}

export interface DigestJob {
  id: number
  to: string
  toName?: string | null
  /** The person's local date, YYYY-MM-DD */
  date: string
  /** Every notice in the digest. items holds the newest 40 of them. */
  total: number
  items: DigestItem[]
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const FONT = "Inter, 'Segoe UI', Roboto, Arial, sans-serif"
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

export const NOTIFICATIONS_URL = `${APP_ORIGIN}/notifications`

/** "2026-12-15" to "Tuesday, December 15" */
export function digestDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  if (!m) return 'Today'
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

/**
 * An app path to a full https link. Anything else goes to the notifications page. Notices made
 * before issues were renamed Tasks (Dec 15) say /issues/: they link to /tasks/ (same rule as
 * issuesPathToTasks in src/lib/taskPaths.ts, kept here so this file has no app imports).
 */
export function appLink(path: string): string {
  if (!(/^\/[A-Za-z0-9/_?=&%.:-]*$/.test(path ?? '') && !path.startsWith('//'))) return NOTIFICATIONS_URL
  return `${APP_ORIGIN}${path.replace(/(^|\/)issues(?=\/|$|\?|#)/, '$1tasks')}`
}

/** Groups by project (context), keeping newest first inside each group and groups in first seen order. */
export function groupDigest(items: DigestItem[]): { label: string; items: DigestItem[] }[] {
  const groups = new Map<string, DigestItem[]>()
  for (const item of items) {
    const label = item.context?.trim() || 'General'
    groups.set(label, [...(groups.get(label) ?? []), item])
  }
  return [...groups].map(([label, list]) => ({ label, items: list }))
}

const QUOTED = new Set(['mentioned', 'replied', 'commented'])
/** What people wrote is quoted; dates and notes from the system are not. */
const quoteDetail = (i: DigestItem) => (i.detail ? (QUOTED.has(i.kind) ? `"${i.detail}"` : i.detail) : null)

function row(item: DigestItem, first: boolean): string {
  const href = esc(appLink(item.link))
  const sub = [item.body, quoteDetail(item)].filter(Boolean).map((s) => esc(String(s)))
  return `<tr><td class="em-rule" style="padding:10px 0;${first ? '' : `border-top:1px solid ${EMAIL_BRAND.border};`}font-family:${FONT};">
<a href="${href}" target="_blank" class="em-head" style="font-size:14px;line-height:20px;font-weight:600;color:${EMAIL_BRAND.ink};text-decoration:none;">${esc(item.title)}</a>
${sub.map((s) => `<div class="em-muted" style="font-size:13px;line-height:19px;color:${EMAIL_BRAND.muted};">${s}</div>`).join('\n')}
</td></tr>`
}

function section(label: string, items: DigestItem[]): string {
  return `<p class="em-muted" style="margin:8px 0 2px;font-family:${FONT};font-size:12px;line-height:18px;font-weight:600;letter-spacing:0.4px;text-transform:uppercase;color:${EMAIL_BRAND.muted};">${esc(label)}</p>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 16px;">
${items.map((it, i) => row(it, i === 0)).join('\n')}
</table>`
}

/** The digest email, or null when there is nothing to send or no good address. */
export function renderDigest(job: DigestJob): (RenderedEmail & { to: string }) | null {
  if (!job || typeof job.to !== 'string' || !EMAIL_RE.test(job.to)) return null
  const items = (Array.isArray(job.items) ? job.items : []).filter((i) => i && typeof i.title === 'string' && i.title.trim())
  if (!items.length) return null
  const total = Math.max(Number(job.total) || 0, items.length)
  const more = total - items.length
  const count = `${total} unread ${total === 1 ? 'notification' : 'notifications'}`
  const day = digestDate(job.date)
  const subject = `Your morning digest: ${count}`
  const first = job.toName?.trim().split(/\s+/)[0]
  const groups = groupDigest(items)

  const html = emailLayout({
    title: subject,
    preheader: items
      .slice(0, 3)
      .map((i) => i.title)
      .join('. ')
      .slice(0, 140),
    body: [
      heading(`${count}`),
      paragraph(`${first ? `${first}, here` : 'Here'} is what you have not read yet in Project Hub, as of ${day}.`),
      ...groups.map((g) => section(g.label, g.items)),
      more > 0 ? paragraph(`And ${more} more in Project Hub.`, { muted: true, small: true }) : '',
      button('Open notifications', NOTIFICATIONS_URL),
      linkFallback(NOTIFICATIONS_URL),
    ]
      .filter(Boolean)
      .join('\n'),
    reason: raw(
      `You got this email because you have unread notifications. It only comes when you do. <a href="${EMAIL_SETTINGS_URL}" style="color:#8A90A6;text-decoration:underline;">Turn off the morning digest</a>.`,
    ),
  })

  const text = [
    count,
    `As of ${day}.`,
    '',
    ...groups.flatMap((g) => [
      g.label.toUpperCase(),
      ...g.items.flatMap((i) => [`- ${i.title}`, ...[i.body, quoteDetail(i)].filter(Boolean).map((s) => `  ${s}`), `  ${appLink(i.link)}`]),
      '',
    ]),
    more > 0 ? `And ${more} more in Project Hub.` : null,
    `Open notifications: ${NOTIFICATIONS_URL}`,
    '',
    'You got this email because you have unread notifications. It only comes when you do.',
    `Turn off the morning digest: ${EMAIL_SETTINGS_URL}`,
    'Diversified Project Hub, beta.divprojecthub.com',
  ]
    .filter((l) => l !== null)
    .join('\n')

  return { subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 250), html, text, to: job.to }
}

/** The project id in an app path such as /projects/p-1/tasks/i-9, if any. */
export function projectIdInPath(path: string): string | null {
  return /^\/(?:portal\/)?projects\/([^/?#]+)/.exec(path ?? '')?.[1] ?? null
}

/** Swaps project ids in the digest links for D365 numbers (see withProjectNumber in jobs.ts). */
export function withProjectNumbers(digest: DigestJob, numbers: Record<string, string>): DigestJob {
  if (!digest?.items) return digest
  return {
    ...digest,
    items: digest.items.map((item) => {
      const id = projectIdInPath(item.link)
      const n = id ? numbers[id] : undefined
      return n ? { ...item, link: item.link.replace(`/projects/${id}`, `/projects/${n}`) } : item
    }),
  }
}
