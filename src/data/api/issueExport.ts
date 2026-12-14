import { todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { Id } from '../types'
import { PROJECT_HEADERS, TRACKER_HEADERS, trackerRow, type TrackerExport } from './meeting'
import { getCurrentUserId } from './session'

/**
 * Excel export of an issue list, in the Project Issues Tracker layout so a one project
 * file imports straight back. It only reads the local store, which on the beta holds
 * exactly what row level security let this person load, so it can never include an
 * issue they cannot already see. Ids that are not in the store are skipped.
 */

/** Characters Windows and macOS do not allow in a file name */
export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim()

export interface IssueExportScope {
  /** The project the list is on. Leave out for the all issues list. */
  projectId?: Id
}

/** Rows for the issues given, in the order given (the list's current sort). */
export async function getIssueListExport(issueIds: Id[], scope: IssueExportScope = {}): Promise<TrackerExport> {
  await latency()
  const db = read()
  const today = todayISO()
  const me = getCurrentUserId()
  if (!me) throw new Error('Sign in to export')
  const mine = new Set(db.projectMembers.filter((m) => m.userId === me).map((m) => m.projectId))
  const byId = new Map(db.issues.map((i) => [i.id, i]))
  const issues = [...new Set(issueIds)]
    .map((id) => byId.get(id))
    .filter((i) => i !== undefined)
    .filter((i) => (scope.projectId ? i.projectId === scope.projectId : mine.has(i.projectId)))

  const projects = new Map(db.projects.map((p) => [p.id, p]))
  const projectIds = new Set(issues.map((i) => i.projectId))
  const one = scope.projectId ? projects.get(scope.projectId) : projectIds.size === 1 ? projects.get([...projectIds][0]) : undefined
  const multi = projectIds.size > 1 || (!scope.projectId && !one)

  const rows = issues.map((i) => {
    const row = trackerRow(db, i, today)
    if (!multi) return row
    const p = projects.get(i.projectId)
    return { ...row, 'PROJECT ID': p?.code ?? null, PROJECT: p?.name ?? null }
  })
  const label = one && !multi ? one.code : 'All projects'
  return {
    fileName: `${safeFileName(`${label} Issues ${today}`) || `Issues ${today}`}.xlsx`,
    sheetName: 'Tracker',
    headers: multi ? [...TRACKER_HEADERS, ...PROJECT_HEADERS] : TRACKER_HEADERS,
    rows,
  }
}
