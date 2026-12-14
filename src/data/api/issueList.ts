import { daysPast, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { Id, ISODate, Issue } from '../types'
import { getCurrentUserId, isAdmin } from './session'
import { isClosed } from './issues'

/**
 * Issue list data. Rows carry the names the table shows so the list renders
 * from one query. Saved filters and views live in features/issues/query.ts.
 */

export interface IssueRow extends Issue {
  projectCode: string
  projectName: string
  ownerPmName: string
  assigneeName: string
  /** For the assignee avatar on board cards */
  assigneeAvatarColor: string | null
  /** Photos attached to the issue */
  photoCount: number
  /** Days past due for open issues. null when closed or no due date, same as the tracker sheet. */
  pastDueDays: number | null
}

/**
 * The tracker sheet rule: blank once closed or with no due date, otherwise
 * today minus due date. Positive means past due.
 */
export function pastDueDays(issue: Pick<Issue, 'status' | 'dueDate'>, today: ISODate = todayISO()): number | null {
  if (isClosed(issue.status) || !issue.dueDate) return null
  return daysPast(issue.dueDate, today)
}

export interface IssueRowScope {
  /** One project. Leave out for every project the current user is on. */
  projectId?: Id
}

export async function listIssueRows(scope: IssueRowScope = {}): Promise<IssueRow[]> {
  await latency()
  const db = read()
  const me = getCurrentUserId()
  const today = todayISO()
  // Admins see every project (as on the Projects page), so they see every issue even on projects
  // whose team they are not on. Everyone else sees the projects they are on.
  const projectIds = scope.projectId
    ? new Set([scope.projectId])
    : isAdmin()
      ? new Set(db.projects.map((p) => p.id))
      : new Set(db.projectMembers.filter((m) => m.userId === me).map((m) => m.projectId))
  const projects = new Map(db.projects.map((p) => [p.id, p]))
  const names = new Map(db.users.map((u) => [u.id, u.name]))
  const colors = new Map(db.users.map((u) => [u.id, u.avatarColor]))
  const photos = new Map<Id, number>()
  db.attachments.forEach((a) => a.kind === 'photo' && photos.set(a.issueId, (photos.get(a.issueId) ?? 0) + 1))
  return db.issues
    .filter((i) => projectIds.has(i.projectId))
    .map((i) => ({
      ...i,
      projectCode: projects.get(i.projectId)?.code ?? '',
      projectName: projects.get(i.projectId)?.name ?? '',
      ownerPmName: names.get(i.ownerPmId) ?? '',
      assigneeName: i.assigneeId ? (names.get(i.assigneeId) ?? '') : '',
      assigneeAvatarColor: i.assigneeId ? (colors.get(i.assigneeId) ?? null) : null,
      photoCount: photos.get(i.id) ?? 0,
      pastDueDays: pastDueDays(i, today),
    }))
}

// ---------- Column preferences, saved per user ----------

const columnsKey = (userId: Id) => `dph.issueColumns.${userId}`

export function getIssueColumnPrefs(userId: Id | null): string[] | null {
  if (!userId) return null
  try {
    const raw = localStorage.getItem(columnsKey(userId))
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) && parsed.every((c) => typeof c === 'string') ? parsed : null
  } catch {
    return null
  }
}

export function saveIssueColumnPrefs(userId: Id | null, columns: string[]) {
  if (!userId) return
  try {
    localStorage.setItem(columnsKey(userId), JSON.stringify(columns))
  } catch {
    // storage unavailable: the choice lasts for this session only
  }
}
