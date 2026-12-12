import { buildProjectBudget, getProjectBudget, signInAs, signedChangeOrders, submitTimesheet, weekStartOf } from '../api'
import { read, resetDemo, write } from '../store'
import { todayISO } from '@/lib/dates'

const GRACE = 'p-p-1042'

beforeEach(async () => {
  resetDemo()
  await signInAs('u-marcus-bell')
})

describe('project budget', () => {
  it('adds signed COs to revenue and to the budget', async () => {
    const b = (await getProjectBudget(GRACE))!
    const cos = signedChangeOrders(read(), GRACE)
    expect(cos.length).toBeGreaterThan(0)
    expect(b.revenue.changeOrders).toBe(cos.reduce((s, c) => s + c.value, 0))
    expect(b.revenue.total).toBeCloseTo(b.revenue.contract + b.revenue.changeOrders, 2)
    const coHours = b.labor.rows.reduce((s, r) => s + r.changeOrders, 0)
    expect(coHours).toBe(b.changeOrders.reduce((s, c) => s + c.laborHours, 0))
    expect(b.equipment.budget).toBeCloseTo(b.equipment.sold + b.equipment.changeOrders, 2)
  })

  it('works out margin from revenue less cost', async () => {
    const b = (await getProjectBudget(GRACE))!
    expect(b.margin.planned).toBeCloseTo(b.revenue.total - b.cost.budget, 1)
    expect(b.margin.forecast).toBeCloseTo(b.revenue.total - b.cost.forecast, 1)
    expect(b.cost.forecast).toBeCloseTo(b.labor.forecastCost + b.equipment.irCost + b.other.forecast, 1)
    // The demo story: Grace Fellowship is running under plan
    expect(b.margin.deltaPct).toBeLessThan(-1)
    expect(b.equipment.variance).toBeLessThan(0)
  })

  it('never forecasts a category under its actual hours', async () => {
    const b = (await getProjectBudget(GRACE))!
    b.labor.rows.forEach((r) => {
      expect(r.forecast).toBeGreaterThanOrEqual(r.actual)
      expect(r.forecast).toBeGreaterThanOrEqual(r.budget)
    })
  })

  it('counts new timesheet hours as labor actuals', async () => {
    const before = buildProjectBudget(read(), GRACE)!.labor.actualHours
    await submitTimesheet(weekStartOf(todayISO()), [{ projectId: GRACE, category: 'Project management', hours: [4, 4, 0, 0, 0, 0, 0] }])
    const after = buildProjectBudget(read(), GRACE)!
    expect(after.labor.actualHours).toBe(before + 8)
    expect(after.labor.pendingHours).toBeGreaterThanOrEqual(8)
  })

  it('returns null for a project with no budget', () => {
    write((db) => (db.projectBudgets = db.projectBudgets.filter((b) => b.projectId !== GRACE)))
    expect(buildProjectBudget(read(), GRACE)).toBeNull()
  })

  it('keeps seeded projects at a believable margin', () => {
    const db = read()
    db.projectBudgets.forEach((pb) => {
      const v = buildProjectBudget(db, pb.projectId)!
      expect(v.margin.plannedPct, pb.projectId).toBeGreaterThan(10)
      expect(v.margin.plannedPct, pb.projectId).toBeLessThan(40)
    })
  })
})
