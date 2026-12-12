import { pinToday } from '@/lib/dates'
import {
  ageBucket,
  buildPortfolioStats,
  canViewPortfolio,
  getPortfolioStats,
  nextMilestone,
  projectHealth,
  signInAs,
  sprintUtilization,
} from '../api'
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

/** Seeded database with one project's issues swapped for a known set, no shipments and no risks. */
function dbWith(issues: Issue[]): DemoDatabase {
  const base = structuredClone(read())
  return { ...base, issues: [...base.issues.filter((i) => i.projectId !== 'p-p-1042'), ...issues], shipments: [], risks: [] }
}

describe('portfolio api', () => {
  beforeEach(() => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
  })
  afterEach(() => pinToday(null))

  describe('projectHealth', () => {
    it('is green with nothing late', () => {
      expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 0 })).toEqual({ health: 'green', reasons: [] })
    })
    it('stays green with a single past due issue', () => {
      expect(projectHealth({ pastDue: 1, criticalPastDue: 0, lateShipments: 0 })).toEqual({ health: 'green', reasons: ['1 past due'] })
    })
    it('is orange with 2 past due issues or one late shipment', () => {
      expect(projectHealth({ pastDue: 2, criticalPastDue: 0, lateShipments: 0 }).health).toBe('orange')
      expect(projectHealth({ pastDue: 4, criticalPastDue: 0, lateShipments: 3 }).health).toBe('orange')
      expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 1 })).toEqual({ health: 'orange', reasons: ['1 late shipment'] })
    })
    it('is red at a Critical past due, 5 past due, or 4 late shipments', () => {
      expect(projectHealth({ pastDue: 5, criticalPastDue: 0, lateShipments: 0 }).health).toBe('red')
      expect(projectHealth({ pastDue: 1, criticalPastDue: 1, lateShipments: 0 })).toEqual({ health: 'red', reasons: ['1 past due', '1 Critical past due'] })
      expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 4 })).toEqual({ health: 'red', reasons: ['4 late shipments'] })
    })
  })

  it('picks install start before install, then substantial completion', () => {
    const p = { installDate: '2026-12-20', substantialCompletion: '2027-02-01' }
    expect(nextMilestone(p, TODAY)).toEqual({ label: 'Install start', date: '2026-12-20', daysToGo: 8 })
    expect(nextMilestone({ ...p, installDate: '2026-12-01' }, TODAY)).toMatchObject({ label: 'Substantial completion', daysToGo: 51 })
    expect(nextMilestone({ installDate: '2026-10-01', substantialCompletion: '2026-12-10' }, TODAY).daysToGo).toBe(-2)
  })

  it('buckets issue age by days since logged', () => {
    expect([0, 7, 8, 30, 31, 60, 61].map(ageBucket)).toEqual([
      '0 to 7 days',
      '0 to 7 days',
      '8 to 30 days',
      '8 to 30 days',
      '31 to 60 days',
      '31 to 60 days',
      'Over 60 days',
    ])
  })

  it('rolls up a project from its issues', () => {
    const db = dbWith([
      issue({ id: 'a', status: 'In Progress', dueDate: '2026-12-01', createdAt: '2026-11-01T09:00:00.000Z' }),
      issue({ id: 'b', status: 'Waiting on Info', dueDate: '2026-12-10', priority: 'Critical', createdAt: '2026-12-08T09:00:00.000Z' }),
      issue({ id: 'c', status: 'Not Started', dueDate: '2026-12-30' }),
      issue({ id: 'd', status: 'Complete', dueDate: '2026-12-01', closedDate: '2026-12-09', createdAt: '2026-12-07T09:00:00.000Z' }),
    ])
    const stats = buildPortfolioStats(db, TODAY)
    const row = stats.projects.find((p) => p.code === 'HOWATLAN-0021142')!
    expect(row).toMatchObject({ openIssues: 3, pastDue: 2, criticalOpen: 1, lateShipments: 0, health: 'red' })
    expect(row.healthReasons).toEqual(['2 past due', '1 Critical past due', 'Finish 8 days behind baseline'])
    expect(row.pm?.name).toBe('Marcus Bell')
    // Red projects sort to the top
    expect(stats.projects[0].health).toBe('red')
  })

  it('counts opened and closed per week, this week last', () => {
    const db = dbWith([
      issue({ id: 'a', createdAt: '2026-12-08T09:00:00.000Z' }),
      issue({ id: 'b', status: 'Complete', createdAt: '2026-12-01T09:00:00.000Z', closedDate: '2026-12-09' }),
    ])
    const stats = buildPortfolioStats({ ...db, issues: db.issues.filter((i) => i.projectId === 'p-p-1042') }, TODAY)
    expect(stats.openedVsClosed).toHaveLength(12)
    const last = stats.openedVsClosed.at(-1)!
    expect(last).toMatchObject({ weekStart: '2026-12-07', label: 'Dec 7', opened: 1, closed: 1 })
    expect(stats.openedVsClosed.at(-2)).toMatchObject({ weekStart: '2026-11-30', opened: 1, closed: 0 })
  })

  it('ages open issues by status', () => {
    const db = dbWith([
      issue({ id: 'a', status: 'In Progress', createdAt: '2026-12-10T09:00:00.000Z' }),
      issue({ id: 'b', status: 'In Progress', createdAt: '2026-09-01T09:00:00.000Z' }),
      issue({ id: 'c', status: 'On Hold', createdAt: '2026-11-20T09:00:00.000Z' }),
      issue({ id: 'd', status: 'Complete', createdAt: '2026-11-20T09:00:00.000Z' }),
    ])
    const stats = buildPortfolioStats({ ...db, issues: db.issues.filter((i) => i.projectId === 'p-p-1042') }, TODAY)
    const inProgress = stats.issueAging.find((r) => r.status === 'In Progress')!
    expect(inProgress.total).toBe(2)
    expect(inProgress.buckets['0 to 7 days']).toBe(1)
    expect(inProgress.buckets['Over 60 days']).toBe(1)
    expect(stats.issueAging.find((r) => r.status === 'On Hold')!.buckets['8 to 30 days']).toBe(1)
    expect(stats.issueAging.map((r) => r.status)).not.toContain('Complete')
  })

  it('flags late shipments by reason and counts them against the project', () => {
    const db = structuredClone(read())
    const stats = buildPortfolioStats(db, TODAY)
    const total = stats.shippingExceptions.reduce((n, e) => n + e.count, 0)
    expect(total).toBe(stats.totals.lateShipments)
    expect(stats.projects.reduce((n, p) => n + p.lateShipments, 0)).toBe(total)
    expect(stats.worstShipments.length).toBeLessThanOrEqual(5)
    const days = stats.worstShipments.map((s) => s.daysLate)
    expect(days).toEqual([...days].sort((a, b) => b - a))
  })

  it('filters every section by region', () => {
    const db = structuredClone(read())
    const all = buildPortfolioStats(db, TODAY)
    const fp = buildPortfolioStats(db, TODAY, { region: 'Faith & Performance' })
    expect(fp.projects.every((p) => p.region === 'Faith & Performance')).toBe(true)
    expect(fp.projects.length).toBeLessThan(all.projects.length)
    expect(fp.totals.openIssues).toBeLessThanOrEqual(all.totals.openIssues)
    expect(all.regions).toEqual(['Corporate', 'Faith & Performance', 'Media & Entertainment'])
    expect(fp.region).toBe('Faith & Performance')
  })

  it('computes engineering load per sprint around today', () => {
    const db = structuredClone(read())
    const util = sprintUtilization(db, TODAY)
    expect(util).toHaveLength(6)
    expect(util.filter((u) => u.current)).toHaveLength(1)
    expect(util[3].current).toBe(true)
    for (const u of util) {
      expect(u.pct).toBe(u.availableDays ? Math.round((u.bookedDays / u.availableDays) * 100) : 0)
      expect(u.pct).toBeGreaterThan(0)
    }
  })

  it('load is booked over available days, holidays removed', () => {
    const sprint = { id: 's-1', number: 1, start: '2026-12-07', end: '2026-12-18' }
    const db = {
      ...structuredClone(read()),
      users: [{ ...read().users.find((u) => u.id === 'u-jordan-pike')! }],
      sprints: [sprint],
      timeOff: [],
      assignments: [
        { ...read().assignments[0], userId: 'u-jordan-pike', start: '2026-12-07', end: '2026-12-11', allocation: 100 },
      ],
    } as DemoDatabase
    const [u] = sprintUtilization(db, TODAY)
    expect(u).toMatchObject({ availableDays: 10, bookedDays: 5, pct: 50, current: true })
  })

  it('is only for directors and admins', async () => {
    expect(canViewPortfolio({ appRole: 'member', title: 'Director of Engineering' })).toBe(true)
    expect(canViewPortfolio({ appRole: 'admin', title: 'Product Owner' })).toBe(true)
    expect(canViewPortfolio({ appRole: 'member', title: 'Senior Project Manager' })).toBe(false)
    await signInAs('u-marcus-bell')
    await expect(getPortfolioStats()).rejects.toThrow(/directors and admins/)
    await signInAs('u-dana-whitfield')
    const stats = await getPortfolioStats()
    expect(stats.totals.projects).toBe(read().projects.length)
  })
})
