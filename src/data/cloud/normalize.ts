import type { Issue, IssueComment } from '../types'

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
  return data
}

/** Tables whose rows are normalized on load, so they are read with their time columns. */
export const NORMALIZED_TABLES = new Set(['issues', 'issue_comments'])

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
