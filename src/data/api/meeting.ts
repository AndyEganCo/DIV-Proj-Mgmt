import { daysPast, now, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, ISODate, Issue, IssuePersonRole, IssuePriority, IssueStatus, OutboxMessage } from '../types'
import { ISSUE_PRIORITIES } from '../types'
import { isClosed, issueNumber } from './issues'
import { pastDueDays } from './issueList'
import { requireCurrentUser } from './session'
import { projectRefOf } from '@/lib/projectRef'

/**
 * The weekly project meeting: open issues flagged for the agenda plus anything
 * past due, past due first, grouped by activity area. Also builds the Excel
 * tracker export and the digest the team gets before the meeting.
 */

export interface MeetingItem {
  id: Id
  number: string
  title: string
  activityArea: string
  system: string
  status: IssueStatus
  priority: IssuePriority
  dueDate: ISODate | null
  /** Positive when past due, null when there is no due date */
  pastDueDays: number | null
  nextStep: string
  assigneeId: Id | null
  assigneeName: string
  onAgenda: boolean
  link: string
}

export interface MeetingGroup {
  area: string
  pastDue: number
  items: MeetingItem[]
}

export interface MeetingStats {
  total: number
  pastDue: number
  onAgenda: number
  /** Critical or High */
  highPriority: number
  /** Due today through the next 7 days */
  dueThisWeek: number
}

export interface MeetingAgenda {
  project: { id: Id; code: string; number: string; name: string; clientName: string; pmName: string }
  date: ISODate
  groups: MeetingGroup[]
  stats: MeetingStats
}

export const NO_AREA = 'No activity area'
const PRIORITY_RANK = new Map(ISSUE_PRIORITIES.map((p, i) => [p, i]))
const isPastDue = (i: { pastDueDays: number | null }) => (i.pastDueDays ?? 0) > 0

/** Open, and either flagged for the agenda or past due. */
export function isMeetingItem(issue: Pick<Issue, 'status' | 'dueDate' | 'meetingAgenda'>, today: ISODate = todayISO()) {
  if (isClosed(issue.status)) return false
  return issue.meetingAgenda || (pastDueDays(issue, today) ?? 0) > 0
}

/** Most past due first, then priority, then soonest due date, then number. */
export function compareMeetingItems(a: MeetingItem & { seq?: number }, b: MeetingItem & { seq?: number }) {
  const late = Math.max(b.pastDueDays ?? 0, 0) - Math.max(a.pastDueDays ?? 0, 0)
  if (late) return late
  const pri = (PRIORITY_RANK.get(a.priority) ?? 9) - (PRIORITY_RANK.get(b.priority) ?? 9)
  if (pri) return pri
  if (a.dueDate !== b.dueDate) return !a.dueDate ? 1 : !b.dueDate ? -1 : a.dueDate.localeCompare(b.dueDate)
  return a.number.localeCompare(b.number)
}

/** Areas with past due work first (most first), then the biggest areas, then by name. Blank area last. */
export function groupMeetingItems(items: MeetingItem[]): MeetingGroup[] {
  const byArea = new Map<string, MeetingItem[]>()
  for (const item of items) {
    const area = item.activityArea || NO_AREA
    byArea.set(area, [...(byArea.get(area) ?? []), item])
  }
  return [...byArea.entries()]
    .map(([area, list]) => ({ area, pastDue: list.filter(isPastDue).length, items: [...list].sort(compareMeetingItems) }))
    .sort((a, b) => {
      if ((a.area === NO_AREA) !== (b.area === NO_AREA)) return a.area === NO_AREA ? 1 : -1
      return b.pastDue - a.pastDue || b.items.length - a.items.length || a.area.localeCompare(b.area)
    })
}

function toItem(db: DemoDatabase, issue: Issue, today: ISODate): MeetingItem {
  return {
    id: issue.id,
    number: issueNumber(issue.seq),
    title: issue.title,
    activityArea: issue.activityArea,
    system: issue.system,
    status: issue.status,
    priority: issue.priority,
    dueDate: issue.dueDate,
    pastDueDays: pastDueDays(issue, today),
    nextStep: issue.nextStep,
    assigneeId: issue.assigneeId,
    assigneeName: issue.assigneeId ? (db.users.find((u) => u.id === issue.assigneeId)?.name ?? '') : '',
    onAgenda: issue.meetingAgenda,
    link: `/projects/${projectRefOf(issue.projectId)}/issues/${issue.id}`,
  }
}

function buildAgenda(db: DemoDatabase, projectId: Id): MeetingAgenda | null {
  const project = db.projects.find((p) => p.id === projectId)
  if (!project) return null
  const today = todayISO()
  const items = db.issues.filter((i) => i.projectId === projectId && isMeetingItem(i, today)).map((i) => toItem(db, i, today))
  return {
    project: {
      id: project.id,
      code: project.code,
      number: project.number,
      name: project.name,
      clientName: db.organizations.find((o) => o.id === project.clientOrgId)?.name ?? '',
      pmName: db.users.find((u) => u.id === project.pmId)?.name ?? '',
    },
    date: today,
    groups: groupMeetingItems(items),
    stats: {
      total: items.length,
      pastDue: items.filter(isPastDue).length,
      onAgenda: items.filter((i) => i.onAgenda).length,
      highPriority: items.filter((i) => i.priority === 'Critical' || i.priority === 'High').length,
      dueThisWeek: items.filter((i) => i.dueDate && daysPast(i.dueDate, today) <= 0 && daysPast(i.dueDate, today) >= -7).length,
    },
  }
}

export async function getMeetingAgenda(projectId: Id): Promise<MeetingAgenda | null> {
  await latency()
  return buildAgenda(read(), projectId)
}

// ---------- Excel export, in the tracker's column layout ----------

/** The Tracker tab headers from the Excel issue tracker, in its order, so exports round trip. */
export const TRACKER_HEADERS = [
  'TASK NUM',
  'ACTIVITY-AREA',
  'SHORT DESC',
  'CONCEPT-SYST',
  'OWNER-PM',
  'MOTIVE',
  'START DATE',
  'DUE DATE',
  'STATUS',
  'CLOSED',
  'PRIORITY',
  'PAST DUE',
  'DETAILS',
  'UPDATE-NEXT',
  'ASSIGNED TO',
  'RESPONSIBLE',
  'INFORM-COMPLETE',
  'CONSULTED',
  'Include in Meeting Agenda',
  'Inform (Keep in the loop)',
  'DATE CREATED',
  'Created By',
  'Modified By',
  'ASSIGNED TO EMAIL',
  'INFORM-COMPLETE EMAIL',
] as const

export type TrackerHeader = (typeof TRACKER_HEADERS)[number]
export type TrackerCell = string | number | ISODate | null
/** One row keyed by tracker header. Date columns hold YYYY-MM-DD strings. */
export type TrackerRow = Record<TrackerHeader, TrackerCell>

export const TRACKER_DATE_COLUMNS: TrackerHeader[] = ['START DATE', 'DUE DATE', 'CLOSED', 'DATE CREATED']

/** Added after the tracker columns when an export spans more than one project. The import ignores them. */
export const PROJECT_HEADERS = ['PROJECT ID', 'PROJECT'] as const
export type ExportHeader = TrackerHeader | (typeof PROJECT_HEADERS)[number]

export interface TrackerExport {
  fileName: string
  sheetName: string
  /** Columns in order. Leave out for the tracker's own columns. */
  headers?: readonly ExportHeader[]
  /** Row 1 of the sheet is the header row, same as the tracker, so it imports back cleanly */
  rows: (TrackerRow & Partial<Record<ExportHeader, TrackerCell>>)[]
}

export function trackerRow(db: DemoDatabase, issue: Issue, today: ISODate): TrackerRow {
  const person = (id: Id | null | undefined) => (id ? (db.users.find((u) => u.id === id) ?? db.contacts.find((c) => c.id === id) ?? null) : null)
  const role = (r: IssuePersonRole) =>
    db.issuePeople
      .filter((p) => p.issueId === issue.id && p.role === r)
      .map((p) => person(p.personId))
      .filter((p) => p !== null)
  const names = (r: IssuePersonRole) =>
    role(r)
      .map((p) => p.name)
      .join(', ') || null
  const lastEdit = db.activity.filter((a) => a.entity === 'issue' && a.entityId === issue.id).at(-1)?.actorId ?? issue.updatedById
  return {
    'TASK NUM': issueNumber(issue.seq),
    'ACTIVITY-AREA': issue.activityArea || null,
    'SHORT DESC': issue.title,
    'CONCEPT-SYST': issue.system || null,
    'OWNER-PM': person(issue.ownerPmId)?.name ?? null,
    MOTIVE: issue.reason || null,
    'START DATE': issue.startDate,
    'DUE DATE': issue.dueDate,
    STATUS: issue.status,
    CLOSED: issue.closedDate,
    PRIORITY: issue.priority,
    'PAST DUE': pastDueDays(issue, today),
    DETAILS: issue.description || null,
    'UPDATE-NEXT': issue.nextStep || null,
    'ASSIGNED TO': person(issue.assigneeId)?.name ?? null,
    RESPONSIBLE: names('responsible'),
    'INFORM-COMPLETE': names('informComplete'),
    CONSULTED: names('consulted'),
    'Include in Meeting Agenda': issue.meetingAgenda ? 'Yes' : 'No',
    'Inform (Keep in the loop)': names('watcher'),
    'DATE CREATED': issue.createdAt.slice(0, 10),
    'Created By': person(issue.createdById)?.name ?? null,
    'Modified By': person(lastEdit)?.name ?? null,
    'ASSIGNED TO EMAIL': person(issue.assigneeId)?.email ?? null,
    'INFORM-COMPLETE EMAIL':
      role('informComplete')
        .map((p) => p.email)
        .join('; ') || null,
  }
}

/**
 * Rows for the Excel export. `agenda` (the default) exports the meeting items
 * in meeting order; `all` exports every issue on the project by number.
 */
export async function getTrackerExport(projectId: Id, scope: 'agenda' | 'all' = 'agenda'): Promise<TrackerExport | null> {
  await latency()
  const db = read()
  const agenda = buildAgenda(db, projectId)
  if (!agenda) return null
  const today = agenda.date
  const byId = new Map(db.issues.map((i) => [i.id, i]))
  const issues =
    scope === 'agenda'
      ? agenda.groups.flatMap((g) => g.items.map((i) => byId.get(i.id)!))
      : db.issues.filter((i) => i.projectId === projectId).sort((a, b) => a.seq - b.seq)
  const kind = scope === 'agenda' ? 'Meeting agenda' : 'Issue tracker'
  return {
    fileName: `${agenda.project.code} ${kind} ${today}.xlsx`,
    sheetName: 'Tracker',
    rows: issues.map((i) => trackerRow(db, i, today)),
  }
}

// ---------- Weekly digest the team gets before the meeting ----------

const MEETING_LINK = (projectId: Id) => `/projects/${projectRefOf(projectId)}/meeting`

function teamEmails(db: DemoDatabase, projectId: Id, exceptUserId?: Id) {
  return db.projectMembers
    .filter((m) => m.projectId === projectId && m.role !== 'client' && m.role !== 'contractor' && m.userId !== exceptUserId)
    .map((m) => db.users.find((u) => u.id === m.userId)?.email)
    .filter((e): e is string => !!e)
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function buildDigest(db: DemoDatabase, agenda: MeetingAgenda, exceptUserId?: Id): Omit<OutboxMessage, 'id'> {
  const { stats, project } = agenda
  const items = agenda.groups.flatMap((g) => g.items)
  const subject = `${project.code} weekly meeting: ${stats.pastDue} past due, ${plural(stats.total, 'item')} to cover`
  const parts = [`Here is the agenda for this week's ${project.name} meeting.`]
  if (stats.pastDue) parts.push(`${plural(stats.pastDue, 'item is', 'items are')} past due and will come up first.`)
  if (stats.dueThisWeek) parts.push(`${plural(stats.dueThisWeek, 'item is', 'items are')} due in the next 7 days.`)
  if (!stats.total) parts.push('Nothing is flagged or past due, so this one may be short.')
  parts.push('Please update your next steps before the call.')
  return {
    channel: 'email',
    to: teamEmails(db, project.id, exceptUserId),
    subject,
    body: parts.join(' '),
    link: MEETING_LINK(project.id),
    event: 'meeting.digest',
    createdAt: now().toISOString(),
    digestItems: items.map((i) => ({
      title: `${i.number} ${i.title}${isPastDue(i) ? `, ${i.pastDueDays}d past due` : ''}${i.assigneeName ? `, ${i.assigneeName}` : ''}`,
      link: i.link,
    })),
  }
}

/**
 * The meeting digest for a project, for the weekly job (runDailyJobs) to queue.
 * Null when the project is missing or nothing is on the agenda. Call inside write().
 */
export function meetingDigestFor(db: DemoDatabase, projectId: Id): Omit<OutboxMessage, 'id'> | null {
  const agenda = buildAgenda(db, projectId)
  if (!agenda || !agenda.stats.total) return null
  return buildDigest(db, agenda)
}

/** What the project team would get by email before the meeting. Nothing is sent. */
export async function getMeetingDigestPreview(projectId: Id): Promise<OutboxMessage | null> {
  await latency()
  const db = read()
  const agenda = buildAgenda(db, projectId)
  if (!agenda) return null
  return { id: 'preview', ...buildDigest(db, agenda) }
}

/**
 * Mock of the weekly digest job: queues the digest in the outbox for the
 * project team (never the sender). Returns how many people it went to.
 */
export async function sendMeetingDigest(projectId: Id): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const agenda = buildAgenda(db, projectId)
    if (!agenda) throw new Error('Project not found')
    const message = buildDigest(db, agenda, me.id)
    if (!message.to.length) return 0
    db.outbox.unshift({ id: newId('ob'), ...message })
    return message.to.length
  })
}
