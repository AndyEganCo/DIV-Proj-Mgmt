import { now, formatDate, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { ClientUpdate, Contact, DemoDatabase, Id, StatusReport } from '../types'
import { notify } from './notify'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * One click weekly client update. Turns the latest published status report
 * into a short, plain email for the owner's people, so the PM does not
 * rewrite the report as an email every Friday.
 */

export interface ClientUpdateDraft {
  projectId: Id
  statusReportId: Id | null
  weekOf: string | null
  subject: string
  body: string
  recipients: Contact[]
  /** Why there is nothing to send, when there is no published report */
  blocked: string | null
  lastSent: (ClientUpdate & { sentByName: string }) | null
}

const OVERALL: Record<string, string> = {
  'On track': 'Overall we are on track.',
  'Needs attention': 'Overall a few things need attention, covered below.',
  'At risk': 'Overall the schedule is at risk, and the plan to recover is below.',
}

const bullets = (lines: string[]) => lines.filter((l) => l.trim()).map((l) => `- ${l.trim()}`)

/** Pure, exported for tests */
export function buildClientUpdate(db: DemoDatabase, projectId: Id, senderId: Id): ClientUpdateDraft {
  const project = db.projects.find((p) => p.id === projectId)
  const client = db.organizations.find((o) => o.id === project?.clientOrgId)
  const recipients = db.contacts.filter((c) => c.company === client?.name && !c.needsReview)
  const lastSentRaw = db.clientUpdates.filter((u) => u.projectId === projectId).sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0]
  const lastSent = lastSentRaw ? { ...lastSentRaw, sentByName: db.users.find((u) => u.id === lastSentRaw.sentById)?.name ?? '' } : null
  const report: StatusReport | undefined = db.statusReports
    .filter((r) => r.projectId === projectId && r.status === 'published')
    .sort((a, b) => b.weekOf.localeCompare(a.weekOf))[0]
  const empty = { projectId, statusReportId: null, weekOf: null, subject: '', body: '', recipients, lastSent }
  if (!project) return { ...empty, blocked: 'Project not found' }
  if (!report) return { ...empty, blocked: 'Publish a status report first. The update is built from it.' }

  const sender = db.users.find((u) => u.id === senderId)
  const snap = report.snapshot
  const firstNames = recipients.map((c) => c.name.replace(/^(Pastor|Dr\.|Mr\.|Ms\.|Mrs\.)\s+/, '').split(' ')[0])
  const greeting = firstNames.length ? `Hi ${firstNames.length > 2 ? 'all' : firstNames.join(' and ')},` : 'Hi,'
  const n = report.narrative
  const upcoming = (snap?.milestones ?? []).filter((m) => m.state !== 'Complete').slice(0, 3)
  const clientItems = (snap?.actionItems ?? []).slice(0, 5)

  const parts: string[] = [
    greeting,
    '',
    `Here is where ${project.name} stands for the week of ${formatDate(report.weekOf, 'MMMM d')}. ${OVERALL[report.health.overall] ?? ''}`.trim(),
    '',
    n.summary.trim(),
  ]
  const section = (title: string, lines: string[]) => {
    if (!lines.length) return
    parts.push('', title, ...lines)
  }
  section('Done this week', bullets(n.completed))
  section('Coming up', bullets(n.lookingAhead))
  section('What we need from you', [
    ...bullets(n.needFromClient),
    ...clientItems.map((a) => `- ${a.title}${a.dueDate ? `, by ${formatDate(a.dueDate, 'MMM d')}` : ''}`),
  ])
  section(
    'Key dates',
    upcoming.map((m) => `- ${m.name}: ${formatDate(m.target, 'MMM d')}${m.state === 'Behind' ? ' (behind, see above)' : ''}`),
  )
  parts.push(
    '',
    'The full status report is attached. Reply here or call me with any questions.',
    '',
    'Thanks,',
    sender?.name ?? '',
    [sender?.title, 'Diversified'].filter(Boolean).join(', '),
    sender?.phone ?? '',
  )

  return {
    projectId,
    statusReportId: report.id,
    weekOf: report.weekOf,
    subject: `${project.name}: weekly update, week of ${formatDate(report.weekOf, 'MMM d')}`,
    body: parts
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    recipients,
    blocked: null,
    lastSent,
  }
}

export async function getClientUpdateDraft(projectId: Id): Promise<ClientUpdateDraft> {
  await latency()
  return buildClientUpdate(read(), projectId, requireCurrentUser().id)
}

export async function sendClientUpdate(
  projectId: Id,
  input: { subject: string; body: string; toContactIds: Id[]; statusReportId: Id | null },
): Promise<ClientUpdate> {
  await latency()
  const me = requireCurrentUser()
  if (!input.toContactIds.length) throw new Error('Pick at least one recipient')
  if (!input.subject.trim() || !input.body.trim()) throw new Error('Subject and message cannot be empty')
  return write((db) => {
    const at = now().toISOString()
    const update: ClientUpdate = {
      id: newId('cu'),
      projectId,
      statusReportId: input.statusReportId,
      subject: input.subject.trim(),
      body: input.body.trim(),
      toContactIds: input.toContactIds,
      sentById: me.id,
      sentAt: at,
    }
    db.clientUpdates.push(update)
    notify(db, {
      event: 'client.weeklyUpdate',
      recipientIds: input.toContactIds,
      actorId: me.id,
      title: update.subject,
      body: update.body,
      link: input.statusReportId ? `/portal/projects/${projectRefOf(projectId)}` : `/projects/${projectRefOf(projectId)}`,
      projectId,
      at,
    })
    return update
  })
}

export async function listClientUpdates(projectId: Id): Promise<(ClientUpdate & { to: string[] })[]> {
  await latency()
  const db = read()
  return db.clientUpdates
    .filter((u) => u.projectId === projectId)
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    .map((u) => ({ ...u, to: u.toContactIds.map((id) => db.contacts.find((c) => c.id === id)?.name ?? id) }))
}

/** Days since the last client update, or null when none was sent */
export function daysSinceLastUpdate(db: Pick<DemoDatabase, 'clientUpdates'>, projectId: Id, today = todayISO()): number | null {
  const last = db.clientUpdates.filter((u) => u.projectId === projectId).sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0]
  if (!last) return null
  return Math.round((Date.parse(today) - Date.parse(last.sentAt.slice(0, 10))) / 86400000)
}
