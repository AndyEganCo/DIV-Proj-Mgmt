import { emptyDatabase } from '@/data/seed'
import type { DemoDatabase, Issue, Project, User } from '@/data/types'
import { buildMyWork, calendarWeeks, mondayOf } from '../api/myWork'

const TODAY = '2026-12-14'

const user = (id: string, extra: Partial<User> = {}): User => ({
  id,
  name: id.toUpperCase(),
  email: `${id}@onediversified.com`,
  title: 'Design Engineer',
  region: 'Faith & Performance',
  orgId: 'org-div',
  appRole: 'member',
  holidaySet: 'US',
  skills: [],
  avatarColor: '#141A55',
  ...extra,
})

const project = (id: string): Project =>
  ({ id, number: `HOWATLAN-${id}`, code: `HOWATLAN-${id}`, name: `Project ${id}`, clientOrgId: 'org-div', stage: 'install', pmId: 'pm' }) as Project

let seq = 0
const issue = (id: string, extra: Partial<Issue> = {}): Issue =>
  ({
    id,
    projectId: 'p1',
    seq: ++seq,
    title: `Issue ${id}`,
    status: 'Open',
    priority: 'Medium',
    dueDate: null,
    ownerPmId: 'pm',
    assigneeId: null,
    createdById: 'pm',
    ...extra,
  }) as Issue

function db(): DemoDatabase {
  seq = 0
  const d = emptyDatabase()
  d.users = [user('me'), user('pm', { title: 'Project Manager' }), user('dir', { title: 'Director of Engineering' })]
  d.projects = [project('p1'), project('p2')]
  d.projectMembers = [{ projectId: 'p1', userId: 'me', role: 'de' }]
  d.sprints = [{ id: 's1', number: 7, start: '2026-12-07', end: '2026-12-20' }]
  d.teams = []
  d.assignments = []
  d.timeOff = []
  d.assignmentRequests = []
  d.moveRequests = []
  d.activity = []
  d.comments = []
  d.issuePeople = []
  d.issues = []
  return d
}

describe('buildMyWork', () => {
  it('collects my open issues with why each is mine, past due first', () => {
    const d = db()
    d.issues = [
      issue('a', { assigneeId: 'me', dueDate: '2026-12-20' }),
      issue('b', { assigneeId: 'me', dueDate: '2026-12-10' }),
      issue('c', { createdById: 'me' }),
      issue('d', { status: 'Complete', assigneeId: 'me' }),
      issue('e'),
      issue('f'),
      issue('g', { projectId: 'p2' }),
    ]
    d.comments = [{ id: 'c1', issueId: 'e', authorId: 'pm', body: '@me look', mentionIds: ['me'], createdAt: '2026-12-13T10:00:00Z' }]
    d.issuePeople = [{ issueId: 'f', personId: 'me', personKind: 'user', role: 'watcher' }]
    const w = buildMyWork(d, d.users[0], TODAY)
    expect(w.issues.map((i) => i.id)).toEqual(['b', 'a', 'c', 'e', 'f'])
    expect(w.issues.find((i) => i.id === 'e')?.reasons).toEqual(['mentioned'])
    expect(w.counts).toMatchObject({ assigned: 2, created: 1, mentioned: 1, watching: 1, pastDue: 1, dueSoon: 1, open: 5 })
  })

  it('lists my projects with my role and past due counts', () => {
    const d = db()
    d.issues = [issue('a', { dueDate: '2026-12-01' }), issue('b', { assigneeId: 'me' })]
    const w = buildMyWork(d, d.users[0], TODAY)
    expect(w.projects).toEqual([expect.objectContaining({ id: 'p1', roleLabel: 'DE', openIssues: 2, pastDueIssues: 1, mine: 1 })])
  })

  it('shows this sprint, what comes next and my upcoming time off', () => {
    const d = db()
    const base = { workType: 'Engineering', onSite: false, status: 'Planned', percentComplete: 0, notes: '', requestedById: null, approvedById: null } as const
    d.assignments = [
      { ...base, id: 'x1', userId: 'me', projectId: 'p1', title: 'DI drawings', start: '2026-12-08', end: '2026-12-18', allocation: 60 },
      { ...base, id: 'x2', userId: 'me', projectId: null, title: 'Training', start: '2026-12-14', end: '2026-12-15', allocation: 20 },
      { ...base, id: 'x3', userId: 'me', projectId: 'p2', title: 'IFC', start: '2027-01-05', end: '2027-01-20', allocation: 100 },
      { ...base, id: 'x4', userId: 'pm', projectId: 'p1', title: 'Not mine', start: '2026-12-08', end: '2026-12-18', allocation: 100 },
    ] as unknown as DemoDatabase['assignments']
    d.timeOff = [
      { id: 't1', userId: 'me', holidaySet: null, type: 'PTO', label: 'Vacation', start: '2026-12-28', end: '2026-12-31' },
      { id: 't2', userId: null, holidaySet: 'US', type: 'Holiday', label: 'Christmas Day', start: '2026-12-25', end: '2026-12-25' },
      { id: 't3', userId: 'pm', holidaySet: null, type: 'PTO', label: 'Not mine', start: '2026-12-20', end: '2026-12-22' },
      { id: 't4', userId: null, holidaySet: 'IN', type: 'Holiday', label: 'Other set', start: '2026-12-21', end: '2026-12-21' },
    ]
    const w = buildMyWork(d, d.users[0], TODAY)
    expect(w.sprint?.number).toBe(7)
    expect(w.sprintBookings.map((b) => b.id)).toEqual(['x1', 'x2'])
    expect(w.sprintLoad).toBe(80)
    expect(w.nextBookings.map((b) => b.id)).toEqual(['x3'])
    expect(w.timeOff.map((t) => t.id)).toEqual(['t2', 't1'])
    expect(w.onSchedule).toBe(true)
  })

  it('shows schedule decisions only to people who make them', () => {
    const d = db()
    d.assignmentRequests = [
      { id: 'r1', projectId: 'p1', requestedById: 'pm', workType: 'Engineering', start: null, end: null, allocation: 50, notes: '', status: 'Pending', createdAt: '2026-12-13T00:00:00Z' },
    ] as unknown as DemoDatabase['assignmentRequests']
    expect(buildMyWork(d, d.users[0], TODAY).waiting).toBeNull()
    expect(buildMyWork(d, d.users[2], TODAY).waiting).toEqual({ bookingRequests: 1, moveRequests: 0 })
  })

  it('lists recent changes by others on my issues and projects, never my own or other projects', () => {
    const d = db()
    d.issues = [issue('a', { assigneeId: 'me' }), issue('g', { projectId: 'p2' })]
    const entry = (id: string, entityId: string, actorId: string, at: string, extra = {}) =>
      ({ id, entity: 'issue', entityId, projectId: null, actorId, action: 'updated', at, ...extra }) as DemoDatabase['activity'][number]
    d.activity = [
      entry('1', 'a', 'pm', '2026-12-13T09:00:00Z', { field: 'status', newValue: 'Complete' }),
      entry('2', 'a', 'me', '2026-12-13T10:00:00Z', { field: 'status' }),
      entry('3', 'g', 'pm', '2026-12-13T11:00:00Z'),
      entry('4', 'a', 'pm', '2026-11-01T11:00:00Z'),
      entry('5', 'a', 'pm', '2026-12-12T11:00:00Z', { field: 'assigneeId', newValue: 'me' }),
    ]
    const w = buildMyWork(d, d.users[0], TODAY)
    expect(w.activity.map((a) => [a.id, a.summary])).toEqual([
      ['1', 'closed T-0001'],
      ['5', 'assigned T-0001 to you'],
    ])
  })

  const booking = (id: string, extra: Record<string, unknown>) =>
    ({ workType: 'Engineering', onSite: false, status: 'Planned', percentComplete: 0, notes: '', requestedById: null, approvedById: null, id, userId: 'me', projectId: null, title: id, allocation: 50, ...extra }) as unknown as DemoDatabase['assignments'][number]

  it('adds projects I am booked on, with the client, and only opens ones I can read', () => {
    const d = db()
    d.organizations = [{ id: 'org-div', name: 'Diversified', kind: 'diversified' }] as DemoDatabase['organizations']
    d.projects[1].d365 = { customerName: 'Grace Church' } as Project['d365']
    d.projectDirectory = [{ id: 'p9', number: 'HOWATLAN-0000009', name: 'Directory only', clientName: 'Arena Co' }]
    d.assignments = [
      booking('b1', { projectId: 'p2', start: '2026-12-21', end: '2026-12-23' }),
      booking('b2', { projectId: 'p9', start: '2026-12-10', end: '2026-12-16' }),
      booking('b3', { projectId: 'p1', start: '2026-12-14', end: '2026-12-15' }),
      booking('old', { projectId: 'p3', start: '2026-10-01', end: '2026-10-05' }),
      booking('far', { projectId: 'p3', start: '2027-06-01', end: '2027-06-05' }),
      booking('other', { userId: 'pm', projectId: 'p2', start: '2026-12-14', end: '2026-12-15' }),
    ]
    d.projects.push(project('p3'))
    const w = buildMyWork(d, d.users[0], TODAY)
    expect(w.projects.map((p) => [p.id, p.roleLabel, p.client, p.canOpen])).toEqual([
      ['p9', 'Booked', 'Arena Co', false],
      ['p1', 'DE', 'Diversified', true],
      ['p2', 'Booked', 'Grace Church', true],
    ])
    expect(w.projects[1].booking).toEqual({ start: '2026-12-14', end: '2026-12-15', title: 'b3' })
    expect(w.projects[0].code).toBe('HOWATLAN-0000009')
  })

  it('builds a three week calendar of my bookings, time off and holidays', () => {
    const d = db()
    d.assignments = [
      booking('b1', { projectId: 'p1', title: 'DI drawings', start: '2026-12-08', end: '2026-12-16', allocation: 60 }),
      booking('b2', { start: '2026-12-29', end: '2027-01-08' }),
      booking('done', { start: '2026-12-01', end: '2026-12-11' }),
      booking('later', { start: '2027-01-05', end: '2027-01-06' }),
      booking('other', { userId: 'pm', start: '2026-12-14', end: '2026-12-15' }),
    ]
    d.timeOff = [
      { id: 't1', userId: 'me', holidaySet: null, type: 'PTO', label: 'Vacation', start: '2026-12-28', end: '2026-12-31' },
      { id: 'h1', userId: null, holidaySet: 'US', type: 'Holiday', label: 'Christmas Day', start: '2026-12-25', end: '2026-12-25' },
      { id: 'h2', userId: null, holidaySet: 'IN', type: 'Holiday', label: 'Other set', start: '2026-12-21', end: '2026-12-21' },
    ]
    const { calendar } = buildMyWork(d, d.users[0], '2026-12-16')
    expect(calendar.start).toBe('2026-12-14')
    expect(calendar.end).toBe('2027-01-03')
    expect(calendar.days).toHaveLength(21)
    expect(calendar.days.map((x) => x.date)).toContain('2026-12-19')
    expect(calendar.items.map((i) => [i.id, i.kind])).toEqual([
      ['b1', 'booking'],
      ['h1', 'holiday'],
      ['t1', 'timeOff'],
      ['b2', 'booking'],
    ])
    expect(calendar.items[0]).toMatchObject({ label: 'Project p1', detail: 'DI drawings', allocation: 60 })
    expect(calendar.days.find((x) => x.date === '2026-12-29')?.itemIds).toEqual(['t1', 'b2'])
    expect(calendar.days.find((x) => x.date === '2026-12-15')?.sprintStart).toBe('2026-12-07')
  })

  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-12-14')).toBe('2026-12-14')
    expect(mondayOf('2026-12-20')).toBe('2026-12-14')
    expect(mondayOf('2027-01-01')).toBe('2026-12-28')
  })

  it('lays the calendar out as week rows with bars across days and +N more past the lanes', () => {
    const d = db()
    d.assignments = [
      booking('long', { start: '2026-12-10', end: '2026-12-22' }),
      booking('a', { start: '2026-12-15', end: '2026-12-15' }),
      booking('b', { start: '2026-12-15', end: '2026-12-16' }),
      booking('c', { start: '2026-12-15', end: '2026-12-15' }),
      booking('d', { start: '2026-12-17', end: '2026-12-17' }),
    ]
    const weeks = calendarWeeks(buildMyWork(d, d.users[0], TODAY).calendar, 3)
    expect(weeks).toHaveLength(3)
    const bar = (w: number, id: string) => weeks[w].bars.find((b) => b.item.id === id)
    expect(bar(0, 'long')).toMatchObject({ col: 0, span: 7, lane: 0, startsHere: false, endsHere: false })
    expect(bar(1, 'long')).toMatchObject({ col: 0, span: 2, lane: 0, startsHere: false, endsHere: true })
    expect(bar(0, 'b')).toMatchObject({ col: 1, span: 2, lane: 1 })
    expect(bar(0, 'd')).toMatchObject({ col: 3, lane: 1 })
    // Tuesday holds long, b, and two one day items: one fits in lane 2, one goes to +1 more
    expect(weeks[0].bars.filter((b) => b.col === 1).map((b) => b.lane)).toEqual([1, 2])
    expect(weeks[0].more).toEqual([0, 1, 0, 0, 0, 0, 0])
  })
})
