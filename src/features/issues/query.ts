import { BOARD_GROUPS, isClosed, issueNumber, type BoardGroupBy, type IssueRow } from '@/data/api'
import { ISSUE_PRIORITIES, ISSUE_STATUSES, type Id, type IssuePriority, type IssueStatus } from '@/data/types'

/**
 * Issue list filters, saved views and sorting. Pure functions so the rules
 * are unit tested and the same in every list. The whole query lives in the
 * URL so a view can be shared as a link.
 */

export const BLOCKING_TAG = 'blocking commissioning'

export const SAVED_VIEWS = [
  { id: 'mine', label: 'My open items', test: (r: IssueRow, me: Id | null) => r.assigneeId === me && !isClosed(r.status) },
  { id: 'blocking', label: 'Blocking commissioning', test: (r: IssueRow) => r.tags.includes(BLOCKING_TAG) && !isClosed(r.status) },
  { id: 'overdue', label: 'Overdue', test: (r: IssueRow) => (r.pastDueDays ?? 0) > 0 },
  { id: 'agenda', label: 'Meeting agenda', test: (r: IssueRow) => r.meetingAgenda && !isClosed(r.status) },
  { id: 'all', label: 'All', test: () => true },
] as const satisfies readonly { id: string; label: string; test: (r: IssueRow, me: Id | null) => boolean }[]

export type SavedViewId = (typeof SAVED_VIEWS)[number]['id']
export type OpenState = 'open' | 'closed' | 'all'
export type IssueLayout = 'list' | 'board'

export const SORT_KEYS = [
  'number',
  'area',
  'title',
  'system',
  'owner',
  'reason',
  'start',
  'due',
  'status',
  'closed',
  'priority',
  'pastDue',
  'nextStep',
  'assignee',
] as const
export type SortKey = (typeof SORT_KEYS)[number]

export interface IssueQuery {
  view: SavedViewId
  search: string
  status: IssueStatus[]
  priority: IssuePriority[]
  assignee: Id[]
  system: string[]
  area: string[]
  project: Id[]
  state: OpenState
  sort: SortKey
  dir: 'asc' | 'desc'
  /** List or board. Kept when views and filters reset. */
  layout: IssueLayout
  /** Board columns */
  group: BoardGroupBy
}

export const DEFAULT_QUERY: IssueQuery = {
  view: 'all',
  search: '',
  status: [],
  priority: [],
  assignee: [],
  system: [],
  area: [],
  project: [],
  state: 'open',
  sort: 'due',
  dir: 'asc',
  layout: 'list',
  group: 'status',
}

/** The filters a person sets by hand, as opposed to the view and sort. */
export const FILTER_KEYS = ['search', 'status', 'priority', 'assignee', 'system', 'area', 'project'] as const

export function hasFilters(q: IssueQuery) {
  return FILTER_KEYS.some((k) => (k === 'search' ? q.search.trim() !== '' : q[k].length > 0)) || q.state !== DEFAULT_QUERY.state
}

// ---------- URL ----------

const oneOf = <T extends string>(list: readonly T[], value: string | null, fallback: T): T =>
  value && (list as readonly string[]).includes(value) ? (value as T) : fallback

export function parseIssueQuery(params: URLSearchParams): IssueQuery {
  return {
    view: oneOf(
      SAVED_VIEWS.map((v) => v.id),
      params.get('view'),
      DEFAULT_QUERY.view,
    ),
    search: params.get('q') ?? '',
    status: params.getAll('status').filter((s): s is IssueStatus => (ISSUE_STATUSES as readonly string[]).includes(s)),
    priority: params.getAll('priority').filter((p): p is IssuePriority => (ISSUE_PRIORITIES as readonly string[]).includes(p)),
    assignee: params.getAll('assignee'),
    system: params.getAll('system'),
    area: params.getAll('area'),
    project: params.getAll('project'),
    state: oneOf(['open', 'closed', 'all'] as const, params.get('state'), DEFAULT_QUERY.state),
    sort: oneOf(SORT_KEYS, params.get('sort'), DEFAULT_QUERY.sort),
    dir: params.get('dir') === 'desc' ? 'desc' : 'asc',
    layout: params.get('layout') === 'board' ? 'board' : 'list',
    group: oneOf(BOARD_GROUPS, params.get('group'), DEFAULT_QUERY.group),
  }
}

/** Writes only what differs from the default so links stay short. */
export function toSearchParams(q: IssueQuery): URLSearchParams {
  const p = new URLSearchParams()
  if (q.view !== DEFAULT_QUERY.view) p.set('view', q.view)
  if (q.search.trim()) p.set('q', q.search)
  q.status.forEach((v) => p.append('status', v))
  q.priority.forEach((v) => p.append('priority', v))
  q.assignee.forEach((v) => p.append('assignee', v))
  q.system.forEach((v) => p.append('system', v))
  q.area.forEach((v) => p.append('area', v))
  q.project.forEach((v) => p.append('project', v))
  if (q.state !== DEFAULT_QUERY.state) p.set('state', q.state)
  if (q.sort !== DEFAULT_QUERY.sort || q.dir !== DEFAULT_QUERY.dir) {
    p.set('sort', q.sort)
    p.set('dir', q.dir)
  }
  if (q.layout !== DEFAULT_QUERY.layout) p.set('layout', q.layout)
  if (q.layout === 'board' && q.group !== DEFAULT_QUERY.group) p.set('group', q.group)
  return p
}

// ---------- Filtering ----------

export function displayNumber(r: Pick<IssueRow, 'projectCode' | 'seq'>, withProject: boolean) {
  return withProject ? `${r.projectCode} ${issueNumber(r.seq)}` : issueNumber(r.seq)
}

export function matchesState(r: IssueRow, state: OpenState) {
  return state === 'all' || isClosed(r.status) === (state === 'closed')
}

/** Rows for a saved view on its own, before any hand set filter. Used for the view counts. */
export function viewRows(rows: IssueRow[], view: SavedViewId, me: Id | null) {
  const def = SAVED_VIEWS.find((v) => v.id === view) ?? SAVED_VIEWS[SAVED_VIEWS.length - 1]
  return rows.filter((r) => def.test(r, me))
}

export function filterIssues(rows: IssueRow[], q: IssueQuery, me: Id | null): IssueRow[] {
  const term = q.search.toLowerCase().trim()
  const inList = <T>(list: T[], value: T) => list.length === 0 || list.includes(value)
  return viewRows(rows, q.view, me).filter(
    (r) =>
      matchesState(r, q.state) &&
      inList(q.status, r.status) &&
      inList(q.priority, r.priority) &&
      inList(q.assignee, r.assigneeId ?? '') &&
      inList(q.system, r.system) &&
      inList(q.area, r.activityArea) &&
      inList(q.project, r.projectId) &&
      (!term ||
        [r.title, r.nextStep, r.system, r.activityArea, r.assigneeName, displayNumber(r, true)].some((s) => s.toLowerCase().includes(term))),
  )
}

// ---------- Sorting ----------

type SortValue = string | number | null

const SORT_VALUE: Record<SortKey, (r: IssueRow) => SortValue> = {
  number: (r) => `${r.projectCode}-${String(r.seq).padStart(6, '0')}`,
  area: (r) => r.activityArea || null,
  title: (r) => r.title.toLowerCase(),
  system: (r) => r.system || null,
  owner: (r) => r.ownerPmName || null,
  reason: (r) => r.reason || null,
  start: (r) => r.startDate,
  due: (r) => r.dueDate,
  status: (r) => ISSUE_STATUSES.indexOf(r.status),
  closed: (r) => r.closedDate,
  // Critical first when ascending reads naturally as "most urgent first"
  priority: (r) => ISSUE_PRIORITIES.indexOf(r.priority),
  pastDue: (r) => r.pastDueDays,
  nextStep: (r) => r.nextStep.toLowerCase() || null,
  assignee: (r) => r.assigneeName || null,
}

/** Sorts a copy. Blanks always go last, in either direction. Ties fall back to the issue number. */
export function sortIssues(rows: IssueRow[], key: SortKey, dir: 'asc' | 'desc'): IssueRow[] {
  const get = SORT_VALUE[key]
  const num = SORT_VALUE.number
  const sign = dir === 'asc' ? 1 : -1
  const cmp = (a: SortValue, b: SortValue) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)))
  return [...rows].sort((a, b) => {
    const va = get(a)
    const vb = get(b)
    if (va === null && vb !== null) return 1
    if (vb === null && va !== null) return -1
    const c = va === null || vb === null ? 0 : cmp(va, vb) * sign
    return c || cmp(num(a), num(b))
  })
}

export function runIssueQuery(rows: IssueRow[], q: IssueQuery, me: Id | null) {
  return sortIssues(filterIssues(rows, q, me), q.sort, q.dir)
}

/** Distinct values for the filter menus, from the rows in scope. */
export function facetOptions(rows: IssueRow[]) {
  const uniq = (pairs: [string, string][]) =>
    [...new Map(pairs.filter(([v]) => v)).entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
  return {
    assignee: uniq(rows.map((r) => [r.assigneeId ?? '', r.assigneeName])),
    system: uniq(rows.map((r) => [r.system, r.system])),
    area: uniq(rows.map((r) => [r.activityArea, r.activityArea])),
    project: uniq(rows.map((r) => [r.projectId, `${r.projectCode} ${r.projectName}`])),
  }
}
