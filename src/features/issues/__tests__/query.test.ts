import type { IssueRow } from '@/data/api'
import { DEFAULT_QUERY, facetOptions, filterIssues, hasFilters, parseIssueQuery, runIssueQuery, sortIssues, toSearchParams, viewRows, type IssueQuery } from '../query'

let n = 0
function row(over: Partial<IssueRow> = {}): IssueRow {
  n += 1
  return {
    id: `i${n}`,
    projectId: 'p1',
    seq: n,
    title: `Issue ${n}`,
    description: '',
    activityArea: 'Install',
    system: 'Audio',
    reason: 'Design',
    locationId: null,
    priority: 'Medium',
    status: 'In Progress',
    startDate: '2026-12-01',
    dueDate: '2026-12-20',
    closedDate: null,
    nextStep: '',
    ownerPmId: 'u-pm',
    assigneeId: 'u-me',
    meetingAgenda: false,
    clientVisible: false,
    tags: [],
    documentRevisionId: null,
    blockedByIssueIds: [],
    createdAt: '2026-12-01T09:00:00Z',
    createdById: 'u-pm',
    updatedAt: '2026-12-01T09:00:00Z',
    updatedById: 'u-pm',
    projectCode: 'HOWATLAN-0021142',
    projectName: 'Grace Fellowship',
    ownerPmName: 'Marcus Bell',
    assigneeName: 'Me Person',
    assigneeAvatarColor: null,
    photoCount: 0,
    pastDueDays: null,
    ...over,
  }
}

const q = (over: Partial<IssueQuery> = {}): IssueQuery => ({ ...DEFAULT_QUERY, ...over })
const ids = (rows: IssueRow[]) => rows.map((r) => r.id).sort()

describe('saved views', () => {
  const mineOpen = row()
  const mineClosed = row({ status: 'Complete', closedDate: '2026-12-05' })
  const others = row({ assigneeId: 'u-other', assigneeName: 'Other' })
  const blocking = row({ assigneeId: 'u-other', tags: ['blocking commissioning'] })
  const blockingClosed = row({ assigneeId: 'u-other', tags: ['blocking commissioning'], status: 'Cancelled' })
  const overdue = row({ assigneeId: 'u-other', pastDueDays: 4, dueDate: '2026-12-08' })
  const dueToday = row({ assigneeId: 'u-other', pastDueDays: 0 })
  const agenda = row({ assigneeId: 'u-other', meetingAgenda: true })
  const agendaClosed = row({ assigneeId: 'u-other', meetingAgenda: true, status: 'Complete' })
  const rows = [mineOpen, mineClosed, others, blocking, blockingClosed, overdue, dueToday, agenda, agendaClosed]

  it('My open items is open work assigned to me', () => {
    expect(ids(viewRows(rows, 'mine', 'u-me'))).toEqual(ids([mineOpen]))
  })
  it('Blocking commissioning is open work with the tag', () => {
    expect(ids(viewRows(rows, 'blocking', 'u-me'))).toEqual(ids([blocking]))
  })
  it('Overdue is past due only, not due today', () => {
    expect(ids(viewRows(rows, 'overdue', 'u-me'))).toEqual(ids([overdue]))
  })
  it('Meeting agenda is open flagged work', () => {
    expect(ids(viewRows(rows, 'agenda', 'u-me'))).toEqual(ids([agenda]))
  })
  it('All with the default open state hides closed work', () => {
    expect(filterIssues(rows, q(), 'u-me')).toHaveLength(rows.length - 3)
    expect(filterIssues(rows, q({ state: 'all' }), 'u-me')).toHaveLength(rows.length)
    expect(ids(filterIssues(rows, q({ state: 'closed' }), 'u-me'))).toEqual(ids([mineClosed, blockingClosed, agendaClosed]))
  })
})

describe('filters', () => {
  const a = row({ title: 'Rack 2 door will not close', priority: 'Critical', system: 'Video', activityArea: 'Commissioning' })
  const b = row({ nextStep: 'Order new rack door', assigneeId: 'u-x', assigneeName: 'Xavier' })
  const c = row({ projectId: 'p2', projectCode: 'P-2001', status: 'Waiting on Info' })
  const rows = [a, b, c]

  it('searches title, next step and number', () => {
    expect(ids(filterIssues(rows, q({ search: 'RACK' }), null))).toEqual(ids([a, b]))
    expect(ids(filterIssues(rows, q({ search: 'p-2001 t-' }), null))).toEqual(ids([c]))
  })
  it('combines list filters', () => {
    expect(filterIssues(rows, q({ priority: ['Critical'] }), null)).toEqual([a])
    expect(filterIssues(rows, q({ system: ['Video'], area: ['Commissioning'] }), null)).toEqual([a])
    expect(filterIssues(rows, q({ assignee: ['u-x'] }), null)).toEqual([b])
    expect(filterIssues(rows, q({ status: ['Waiting on Info'], project: ['p2'] }), null)).toEqual([c])
    expect(filterIssues(rows, q({ status: ['Waiting on Info'], project: ['p1'] }), null)).toEqual([])
  })
  it('knows when hand set filters are on', () => {
    expect(hasFilters(q())).toBe(false)
    expect(hasFilters(q({ view: 'overdue', sort: 'title' }))).toBe(false)
    expect(hasFilters(q({ search: 'rack' }))).toBe(true)
    expect(hasFilters(q({ state: 'all' }))).toBe(true)
  })
  it('builds menu options from the rows', () => {
    const opts = facetOptions(rows)
    expect(opts.assignee.map((o) => o.label)).toEqual(['Me Person', 'Xavier'])
    expect(opts.project.map((o) => o.value)).toEqual(['p1', 'p2'])
  })
})

describe('sorting', () => {
  const late = row({ dueDate: '2026-12-02', priority: 'Low' })
  const soon = row({ dueDate: '2026-12-10', priority: 'Critical' })
  const none = row({ dueDate: null, priority: 'High' })

  it('keeps blanks last in both directions', () => {
    expect(sortIssues([none, soon, late], 'due', 'asc')).toEqual([late, soon, none])
    expect(sortIssues([none, late, soon], 'due', 'desc')).toEqual([soon, late, none])
  })
  it('sorts priority by urgency, not alphabetically', () => {
    expect(sortIssues([late, none, soon], 'priority', 'asc')).toEqual([soon, none, late])
  })
  it('filters then sorts', () => {
    expect(runIssueQuery([none, soon, late], q({ sort: 'due', dir: 'asc' }), null)[0]).toBe(late)
  })
})

describe('URL round trip', () => {
  it('writes only what differs from the default', () => {
    expect(toSearchParams(DEFAULT_QUERY).toString()).toBe('')
  })
  it('reads back what it wrote', () => {
    const query = q({ view: 'overdue', search: 'rack', status: ['On Hold', 'In Progress'], system: ['Audio, DSP'], state: 'all', sort: 'priority', dir: 'desc' })
    expect(parseIssueQuery(toSearchParams(query))).toEqual(query)
  })
  it('ignores junk values', () => {
    const parsed = parseIssueQuery(new URLSearchParams('view=nope&status=Bogus&sort=evil&state=x'))
    expect(parsed).toEqual(DEFAULT_QUERY)
  })
})
