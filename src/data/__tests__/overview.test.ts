import { pinToday, shiftISO } from '@/lib/dates'
import { buildOverview, getProjectOverview } from '../api'
import { read, resetDemo } from '../store'
import type { DemoDatabase, Issue } from '../types'

const TODAY = '2026-12-12'

function issue(over: Partial<Issue>): Issue {
  return {
    id: 'x',
    projectId: 'p-p-1042',
    seq: 900,
    title: 'Test issue',
    description: '',
    activityArea: '',
    system: '',
    reason: '',
    locationId: null,
    priority: 'Medium',
    status: 'In Progress',
    startDate: null,
    dueDate: null,
    closedDate: null,
    nextStep: '',
    ownerPmId: 'u-marcus-bell',
    assigneeId: null,
    meetingAgenda: false,
    clientVisible: false,
    tags: [],
    documentRevisionId: null,
    blockedByIssueIds: [],
    createdAt: `${TODAY}T09:00:00.000Z`,
    createdById: 'u-marcus-bell',
    updatedAt: `${TODAY}T09:00:00.000Z`,
    updatedById: 'u-marcus-bell',
    ...over,
  }
}

/** Seeded database with one project's issues swapped for a known set. */
function dbWith(issues: Issue[]): DemoDatabase {
  const base = read()
  return { ...base, issues: [...base.issues.filter((i) => i.projectId !== 'p-p-1042'), ...issues] }
}

describe('project overview api', () => {
  beforeEach(() => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
  })
  afterEach(() => pinToday(null))

  it('returns an overview for every seeded project, including the handoff project', async () => {
    for (const p of read().projects) {
      const o = await getProjectOverview(p.id)
      expect(o).not.toBeNull()
      expect(o!.team.length).toBeGreaterThan(0)
      expect(o!.keyDates).toHaveLength(3)
      expect(o!.sharePoint.folders.map((f) => f.name)).toEqual(['4200-IFC', '4100-PROJECT_SUBMITTALS', '1600-CHANGE_ORDERS', '2250-FieldRedlines', '4310-Drawings'])
    }
    const handoff = await getProjectOverview('p-p-1085')
    expect(handoff!.stageIndex).toBe(0)
    expect(handoff!.shipping.purchaseOrders).toBe(0)
    expect(handoff!.sharePoint.folders.find((f) => f.name === '4310-Drawings')!.files).toHaveLength(0)
    expect(handoff!.sharePoint.folders.find((f) => f.name === '2250-FieldRedlines')!.files).toHaveLength(0)
  })

  it('returns null for an unknown project', async () => {
    expect(await getProjectOverview('nope')).toBeNull()
  })

  it('counts open, past due, critical and closed this week', () => {
    const db = dbWith([
      issue({ id: 'a', seq: 1, dueDate: shiftISO(TODAY, -3), priority: 'Critical' }),
      issue({ id: 'b', seq: 2, dueDate: shiftISO(TODAY, -10) }),
      issue({ id: 'c', seq: 3, dueDate: TODAY }),
      issue({ id: 'd', seq: 4, status: 'Complete', dueDate: shiftISO(TODAY, -20), closedDate: shiftISO(TODAY, -6), priority: 'Critical' }),
      issue({ id: 'e', seq: 5, status: 'Complete', closedDate: shiftISO(TODAY, -7) }),
      issue({ id: 'f', seq: 6, status: 'Cancelled', closedDate: TODAY }),
    ])
    const o = buildOverview(db, db.projects.find((p) => p.id === 'p-p-1042')!, TODAY)
    expect(o.stats).toEqual({ open: 3, pastDue: 2, critical: 1, closedThisWeek: 1, total: 6 })
    expect(o.statusCounts.find((s) => s.status === 'In Progress')!.count).toBe(3)
    expect(o.statusCounts.reduce((n, s) => n + s.count, 0)).toBe(6)
  })

  it('lists the five most past due open issues, worst first', () => {
    const db = dbWith(Array.from({ length: 7 }, (_, n) => issue({ id: `i${n}`, seq: n + 1, dueDate: shiftISO(TODAY, -(n + 1)) })))
    const o = buildOverview(db, db.projects.find((p) => p.id === 'p-p-1042')!, TODAY)
    expect(o.topPastDue.map((i) => i.daysPastDue)).toEqual([7, 6, 5, 4, 3])
    expect(o.topPastDue[0].number).toBe('T-0007')
  })

  it('works out days to go for key dates', () => {
    const db = read()
    const project = { ...db.projects[0], startDate: shiftISO(TODAY, -30), installDate: TODAY, substantialCompletion: shiftISO(TODAY, 45) }
    const o = buildOverview(db, project, TODAY)
    expect(o.keyDates.map((d) => d.daysToGo)).toEqual([-30, 0, 45])
  })

  it('puts the PM first on the team and includes client contacts', async () => {
    const o = (await getProjectOverview('p-p-1042'))!
    expect(o.team[0]).toMatchObject({ role: 'pm', user: { id: 'u-marcus-bell' } })
    expect(o.contacts.some((c) => c.company === 'Grace Fellowship Church')).toBe(true)
  })

  it('builds a recent activity feed from changes and comments, newest first', async () => {
    const o = (await getProjectOverview('p-p-1042'))!
    expect(o.recentActivity.length).toBeGreaterThan(0)
    expect(o.recentActivity.length).toBeLessThanOrEqual(8)
    const times = o.recentActivity.map((a) => a.at)
    expect([...times].sort().reverse()).toEqual(times)
    expect(o.recentActivity.every((a) => a.summary.includes('T-'))).toBe(true)
    expect(o.recentActivity.every((a) => a.at <= new Date(`${TODAY}T12:00:00`).toISOString())).toBe(true)
  })

  it('reports the mock D365 sync with the project record', async () => {
    const o = (await getProjectOverview('p-p-1042'))!
    expect(o.d365).toMatchObject({ projectNumber: 'HOWATLAN-0021142', client: 'Grace Fellowship Church' })
    expect(new Date(o.d365.lastSyncedAt).getTime()).toBeLessThan(new Date(`${TODAY}T12:00:00`).getTime())
  })
})

describe('project people', () => {
  beforeEach(() => resetDemo())

  it('lists each Div person once with all their roles, key people included', async () => {
    const o = (await getProjectOverview('p-p-1042'))!
    const ids = o.people.team.map((p) => p.user.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(o.people.team[0].roles[0]).toBe('pm')
    const roles = o.people.team.flatMap((p) => p.roles)
    expect(roles).toEqual(expect.arrayContaining(['pm', 'accountExec', 'coordinator', 'de', 'lead', 'leadership', 'techOps']))
    const project = read().projects.find((p) => p.id === 'p-p-1042')!
    expect(o.people.team.find((p) => p.user.id === project.accountExecId)?.roles).toContain('accountExec')
    expect(o.people.team.some((p) => p.roles.includes('client'))).toBe(false)
  })

  it('puts the client portal login and outside contacts under client contacts', async () => {
    const o = (await getProjectOverview('p-p-1042'))!
    const names = o.people.clientContacts.map((c) => c.name)
    expect(new Set(names).size).toBe(names.length)
    expect(o.people.clientContacts.some((c) => c.portal)).toBe(true)
    expect(names).toContain('Carla Mendes')
  })
})
