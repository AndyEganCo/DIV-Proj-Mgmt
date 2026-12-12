import {
  actualHoursByUserWeek,
  approveTimesheet,
  buildUtilization,
  dayTotals,
  getApprovalQueue,
  getTimesheet,
  getUtilization,
  prefillRows,
  projectActuals,
  recallTimesheet,
  remindMissingTimesheets,
  returnTimesheet,
  saveTimesheet,
  sheetTotal,
  signInAs,
  submitTimesheet,
  validateRows,
  weekStartOf,
} from '../api'
import { read, resetDemo } from '../store'
import { shiftISO, todayISO } from '@/lib/dates'
import type { DemoDatabase, Timesheet } from '../types'

const DANA = 'u-dana-whitfield'
const MARCUS = 'u-marcus-bell'
const JORDAN = 'u-jordan-pike'
const thisWeek = () => weekStartOf(todayISO())

beforeEach(async () => {
  resetDemo()
  await signInAs(MARCUS)
})

const user = { id: 'u1', name: 'Test Person', holidaySet: 'US' as const }
const tinyDb = (over: Partial<DemoDatabase> = {}) =>
  ({
    users: [{ ...user, title: 'Design Engineer', region: 'Faith & Performance', orgId: 'org', appRole: 'member', skills: [], avatarColor: '#141A55', email: '' }],
    assignments: [],
    timeOff: [],
    projects: [],
    projectMembers: [],
    timesheets: [],
    ...over,
  }) as unknown as DemoDatabase

describe('timesheet math', () => {
  it('prefills eight hours a day times allocation on booked weekdays, minus holidays, capped at a normal day', () => {
    const monday = '2026-11-23' // Thanksgiving week: Thursday 26th is a holiday
    const db = tinyDb({
      assignments: [
        { id: 'a1', userId: 'u1', projectId: 'p1', workType: 'FP IFC', start: '2026-11-16', end: '2026-11-25', allocation: 100 },
        { id: 'a2', userId: 'u1', projectId: 'p2', workType: 'FP DI', start: '2026-11-25', end: '2026-12-04', allocation: 50 },
      ] as unknown as DemoDatabase['assignments'],
      timeOff: [{ id: 'h', userId: null, holidaySet: 'US', type: 'Holiday', label: 'Thanksgiving', start: '2026-11-26', end: '2026-11-26' }],
    })
    const rows = prefillRows(db, 'u1', monday)
    expect(rows.map((r) => [r.projectId, r.category, r.hours])).toEqual([
      ['p1', 'FP IFC', [8, 8, 5.25, 0, 0, 0, 0]],
      ['p2', 'FP DI', [0, 0, 2.75, 0, 4, 0, 0]],
    ])
    expect(sheetTotal(rows)).toBe(28)
    expect(dayTotals(rows)).toEqual([8, 8, 8, 0, 4, 0, 0])
  })

  it('prefills PMs with their active projects when they have no bookings', () => {
    const db = tinyDb({
      projects: [
        { id: 'p1', pmId: 'u1', stage: 'install' },
        { id: 'p2', pmId: 'u1', stage: 'engineering' },
        { id: 'p3', pmId: 'u1', stage: 'handoff' },
      ] as DemoDatabase['projects'],
    })
    const rows = prefillRows(db, 'u1', '2026-12-07')
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.category === 'Project management' && r.hours[0] === 4 && r.hours[5] === 0)).toBe(true)
  })

  it('flags rows that cannot be submitted', () => {
    expect(validateRows([])).toContain('Add some hours before you submit.')
    expect(validateRows([{ projectId: null, category: 'FP IFC', hours: [8, 0, 0, 0, 0, 0, 0] }])[0]).toMatch(/Pick a project/)
    expect(validateRows([{ projectId: 'p1', category: 'FP IFC', hours: [25, 0, 0, 0, 0, 0, 0] }])[0]).toMatch(/between 0 and 24/)
    expect(validateRows([{ projectId: null, category: 'Internal', hours: [2, 0, 0, 0, 0, 0, 0] }])).toEqual([])
  })

  it('counts only submitted and approved hours as actuals', () => {
    const sheets = [
      { userId: 'u1', weekStart: 'w1', status: 'Approved', rows: [{ projectId: 'p1', category: 'FP IFC', hours: [8, 8, 0, 0, 0, 0, 0] }, { projectId: null, category: 'Internal', hours: [2, 0, 0, 0, 0, 0, 0] }] },
      { userId: 'u1', weekStart: 'w2', status: 'Submitted', rows: [{ projectId: 'p1', category: 'FP DI', hours: [4, 0, 0, 0, 0, 0, 0] }] },
      { userId: 'u1', weekStart: 'w3', status: 'Draft', rows: [{ projectId: 'p1', category: 'FP DI', hours: [8, 0, 0, 0, 0, 0, 0] }] },
    ] as unknown as Timesheet[]
    expect(actualHoursByUserWeek(sheets).u1).toEqual({ w1: { total: 18, project: 16, status: 'Approved' }, w2: { total: 4, project: 4, status: 'Submitted' } })
    expect(projectActuals(sheets, 'p1')).toEqual({ byCategory: { 'FP IFC': 16, 'FP DI': 4 }, approved: 16, pending: 4, total: 20 })
  })
})

describe('timesheet workflow', () => {
  it('shows a new week prefilled and unsaved', async () => {
    const view = await getTimesheet(thisWeek())
    expect(view.prefilled).toBe(true)
    expect(view.id).toBeNull()
    expect(view.editable).toBe(true)
    expect(view.rows.length).toBeGreaterThan(0)
  })

  it('saves, submits, notifies directors, and approves', async () => {
    const week = thisWeek()
    const draft = await getTimesheet(week)
    const saved = await saveTimesheet(week, draft.rows)
    expect(saved.prefilled).toBe(false)
    expect(saved.status).toBe('Draft')

    const submitted = await submitTimesheet(week, saved.rows)
    expect(submitted.status).toBe('Submitted')
    expect(submitted.editable).toBe(false)
    expect(read().notifications.some((n) => n.userId === DANA && n.event === 'timesheet.submitted')).toBe(true)
    await expect(saveTimesheet(week, saved.rows)).rejects.toThrow(/submitted/)

    await signInAs(DANA)
    const queue = await getApprovalQueue()
    const mine = queue.pending.find((p) => p.user.id === MARCUS && p.weekStart === week)!
    expect(mine.total).toBe(sheetTotal(saved.rows))
    await approveTimesheet(mine.id)
    expect(read().timesheets.find((t) => t.id === mine.id)!.status).toBe('Approved')
    expect(read().notifications.some((n) => n.userId === MARCUS && n.event === 'timesheet.approved')).toBe(true)
    expect(read().activity.some((a) => a.entity === 'timesheet' && a.entityId === mine.id && a.newValue === 'Approved')).toBe(true)
  })

  it('lets the person recall a submitted week', async () => {
    const week = thisWeek()
    const draft = await getTimesheet(week)
    await submitTimesheet(week, draft.rows)
    const back = await recallTimesheet(week)
    expect(back.status).toBe('Draft')
    expect(back.editable).toBe(true)
  })

  it('needs a note to return, and only directors or admins decide', async () => {
    const pending = read().timesheets.find((t) => t.status === 'Submitted')!
    await expect(approveTimesheet(pending.id)).rejects.toThrow(/directors and admins/)
    await signInAs(DANA)
    await expect(returnTimesheet(pending.id, ' ')).rejects.toThrow(/what needs fixing/)
    await returnTimesheet(pending.id, 'Split Thursday across both projects')
    const t = read().timesheets.find((x) => x.id === pending.id)!
    expect(t.status).toBe('Returned')
    expect(read().notifications.some((n) => n.userId === t.userId && n.event === 'timesheet.returned')).toBe(true)
  })

  it('reminds people who have not submitted last week', async () => {
    await signInAs(DANA)
    const { missing } = await getApprovalQueue()
    expect(missing.length).toBeGreaterThan(0)
    const before = read().notifications.length
    await remindMissingTimesheets(missing.map((m) => m.user.id))
    expect(read().notifications.length).toBeGreaterThan(before)
  })
})

describe('seeded timesheets', () => {
  it('has approved history, a pending queue, and a returned week for Jordan', async () => {
    const db = read()
    const lastWeek = shiftISO(thisWeek(), -7)
    expect(db.timesheets.filter((t) => t.status === 'Approved').length).toBeGreaterThan(50)
    expect(db.timesheets.filter((t) => t.status === 'Submitted' && t.weekStart === lastWeek).length).toBeGreaterThan(5)
    const jordan = db.timesheets.find((t) => t.userId === JORDAN && t.weekStart === lastWeek)
    expect(jordan?.status).toBe('Returned')
    expect(db.timesheets.every((t) => t.weekStart < thisWeek())).toBe(true)
    // Weeks land near a normal working week
    const totals = db.timesheets.map((t) => sheetTotal(t.rows))
    expect(Math.max(...totals)).toBeLessThanOrEqual(60)
  })

  it('reports utilization from actual project hours', async () => {
    const report = await getUtilization()
    expect(report.weeks).toHaveLength(7)
    const team = report.totals.filter((t) => t.utilizationPct !== null)
    expect(team.length).toBeGreaterThanOrEqual(5)
    team.forEach((t) => expect(t.utilizationPct!).toBeGreaterThan(40))
    // This week has no actuals yet, only bookings
    expect(report.totals.at(-1)!.utilizationPct).toBeNull()
    expect(report.totals.at(-1)!.bookedHours).toBeGreaterThan(0)
  })

  it('uses capacity after time off as the utilization base', () => {
    const db = tinyDb({
      assignments: [{ id: 'a1', userId: 'u1', projectId: 'p1', workType: 'FP IFC', start: '2026-11-23', end: '2026-11-27', allocation: 100 }] as unknown as DemoDatabase['assignments'],
      timeOff: [{ id: 'h', userId: null, holidaySet: 'US', type: 'Holiday', label: 'Thanksgiving', start: '2026-11-26', end: '2026-11-26' }],
      timesheets: [{ id: 't', userId: 'u1', weekStart: '2026-11-23', status: 'Approved', rows: [{ projectId: 'p1', category: 'FP IFC', hours: [8, 8, 8, 0, 8, 0, 0] }] }] as unknown as Timesheet[],
    })
    const report = buildUtilization(db, { start: '2026-11-23', end: '2026-11-27' })
    expect(report.rows[0].cells[0]).toMatchObject({ capacityHours: 32, bookedHours: 32, actualProjectHours: 32, utilizationPct: 100 })
  })
})
