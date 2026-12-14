import { emptyDatabase } from '@/data/seed'
import type { DemoDatabase, Issue, Project, User } from '@/data/types'
import { buildMyWork } from '../api/myWork'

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
})
