import type { ActionItem, Issue, IssueComment, MeetingMinutes } from '../types'

/**
 * Rows written outside the app (a script, the SQL editor, an older build) can miss fields the
 * screens expect. Fill safe defaults on load so one odd row never breaks a page. The row's own
 * created_at and updated_at stand in for missing times.
 */
export function normalizeRow(table: string, data: unknown, row: { created_at?: unknown; updated_at?: unknown }): unknown {
  if (!data || typeof data !== 'object') return data
  const createdAt = typeof row.created_at === 'string' ? new Date(row.created_at).toISOString() : new Date(0).toISOString()
  const updatedAt = typeof row.updated_at === 'string' ? new Date(row.updated_at).toISOString() : createdAt
  if (table === 'issues') return normalizeIssue(data as Partial<Issue>, createdAt, updatedAt)
  if (table === 'issue_comments') {
    const c = data as Partial<IssueComment>
    return { ...c, body: c.body ?? '', mentionIds: Array.isArray(c.mentionIds) ? c.mentionIds : [], createdAt: c.createdAt ?? createdAt, parentId: typeof c.parentId === 'string' && c.parentId ? c.parentId : undefined } satisfies Partial<IssueComment>
  }
  if (table === 'meeting_minutes') return normalizeMinutes(data as Partial<MeetingMinutes>, createdAt, updatedAt)
  return data
}

/** Tables whose rows are normalized on load, so they are read with their time columns. */
export const NORMALIZED_TABLES = new Set(['issues', 'issue_comments', 'meeting_minutes'])

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)
const strOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null)

export function normalizeIssue(i: Partial<Issue>, createdAt: string, updatedAt: string): Issue {
  return {
    ...i,
    id: str(i.id),
    projectId: str(i.projectId),
    seq: typeof i.seq === 'number' ? i.seq : 0,
    title: str(i.title, 'Untitled issue'),
    description: str(i.description),
    activityArea: str(i.activityArea),
    system: str(i.system),
    reason: str(i.reason),
    locationId: strOrNull(i.locationId),
    priority: i.priority ?? 'Medium',
    status: i.status ?? 'Not Started',
    startDate: strOrNull(i.startDate),
    dueDate: strOrNull(i.dueDate),
    closedDate: strOrNull(i.closedDate),
    nextStep: str(i.nextStep),
    ownerPmId: str(i.ownerPmId),
    assigneeId: strOrNull(i.assigneeId),
    meetingAgenda: !!i.meetingAgenda,
    clientVisible: !!i.clientVisible,
    tags: Array.isArray(i.tags) ? i.tags : [],
    documentRevisionId: strOrNull(i.documentRevisionId),
    blockedByIssueIds: Array.isArray(i.blockedByIssueIds) ? i.blockedByIssueIds : [],
    createdAt: str(i.createdAt, createdAt),
    createdById: str(i.createdById),
    updatedAt: str(i.updatedAt, updatedAt),
    updatedById: str(i.updatedById),
  }
}

const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function normalizeMinutes(m: Partial<MeetingMinutes>, createdAt: string, updatedAt: string): MeetingMinutes {
  const actions: ActionItem[] = (Array.isArray(m.actionItems) ? m.actionItems : [])
    .filter((a): a is ActionItem => !!a && typeof a === 'object')
    .map((a, i) => ({
      id: str(a.id, `ai-${i}`),
      text: str(a.text),
      ownerId: strOrNull(a.ownerId),
      dueDate: strOrNull(a.dueDate),
      issueId: strOrNull(a.issueId),
      done: !!a.done,
    }))
  return {
    ...m,
    id: str(m.id),
    projectId: str(m.projectId),
    title: str(m.title, 'Weekly project call'),
    date: str(m.date, createdAt.slice(0, 10)),
    attendeeIds: strList(m.attendeeIds),
    guests: strList(m.guests),
    notes: str(m.notes),
    decisions: strList(m.decisions),
    actionItems: actions,
    status: m.status === 'published' ? 'published' : 'draft',
    publishedAt: strOrNull(m.publishedAt),
    createdById: str(m.createdById),
    createdAt: str(m.createdAt, createdAt),
    updatedAt: str(m.updatedAt, updatedAt),
  }
}
