import { BOARD_NONE, isClosed, type BoardGroupBy, type IssueRow } from '@/data/api'
import { ISSUE_STATUSES, type Id, type IssueStatus } from '@/data/types'

/**
 * Board columns from the rows the list query already filtered and sorted, so
 * the board and the list always agree. Pure, so the rules are unit tested.
 */

export interface BoardColumn {
  key: string
  label: string
  rows: IssueRow[]
  /** A status column for Complete or Cancelled: dropping here asks for a close note */
  closes?: boolean
  /** Person id for assignee columns, for the avatar */
  avatarColor?: string | null
}

export const GROUP_LABELS: Record<BoardGroupBy, string> = { status: 'Status', assignee: 'Assignee', system: 'System' }

/** Column key for a row under a grouping. */
export function boardKey(r: Pick<IssueRow, 'status' | 'assigneeId' | 'system'>, groupBy: BoardGroupBy): string {
  if (groupBy === 'status') return r.status
  if (groupBy === 'assignee') return r.assigneeId ?? BOARD_NONE
  return r.system || BOARD_NONE
}

export interface BoardOptions {
  /** People who can take an issue even with nothing assigned yet, such as the project team */
  people?: { id: Id; name: string; avatarColor: string }[]
  /** Systems offered even when empty, such as the project's system list */
  systems?: string[]
  /** Card moves still saving, shown in their new column right away */
  pending?: Record<Id, string>
}

export function boardColumns(rows: IssueRow[], groupBy: BoardGroupBy, opts: BoardOptions = {}): BoardColumn[] {
  const pending = opts.pending ?? {}
  const keyOf = (r: IssueRow) => pending[r.id] ?? boardKey(r, groupBy)
  const byKey = new Map<string, IssueRow[]>()
  rows.forEach((r) => {
    const k = keyOf(r)
    byKey.set(k, [...(byKey.get(k) ?? []), r])
  })
  const rowsFor = (k: string) => byKey.get(k) ?? []

  if (groupBy === 'status') {
    return ISSUE_STATUSES.map((s: IssueStatus) => ({ key: s, label: s, rows: rowsFor(s), closes: isClosed(s) }))
  }

  if (groupBy === 'assignee') {
    const people = new Map<Id, { name: string; avatarColor: string | null }>()
    opts.people?.forEach((p) => people.set(p.id, { name: p.name, avatarColor: p.avatarColor }))
    rows.forEach((r) => r.assigneeId && !people.has(r.assigneeId) && people.set(r.assigneeId, { name: r.assigneeName, avatarColor: r.assigneeAvatarColor }))
    const named = [...people.entries()]
      .sort(([, a], [, b]) => a.name.localeCompare(b.name))
      .map(([id, p]) => ({ key: id, label: p.name, avatarColor: p.avatarColor, rows: rowsFor(id) }))
    return [{ key: BOARD_NONE, label: 'Unassigned', avatarColor: null, rows: rowsFor(BOARD_NONE) }, ...named]
  }

  const systems = new Set([...(opts.systems ?? []), ...rows.map((r) => r.system)].filter(Boolean))
  const named = [...systems].sort((a, b) => a.localeCompare(b)).map((s) => ({ key: s, label: s, rows: rowsFor(s) }))
  const none = rowsFor(BOARD_NONE)
  return none.length ? [...named, { key: BOARD_NONE, label: 'No system', rows: none }] : named
}

/** Plain words for a move, for the toast and the screen reader. */
export function moveMessage(label: string, groupBy: BoardGroupBy, column: Pick<BoardColumn, 'key' | 'label'>) {
  if (groupBy === 'assignee') return column.key === BOARD_NONE ? `${label} is now unassigned` : `${label} assigned to ${column.label}`
  return `${label} moved to ${column.label}`
}
