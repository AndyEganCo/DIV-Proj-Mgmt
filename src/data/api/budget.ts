import { latency, read } from '../store'
import { TIME_CATEGORIES, type DemoDatabase, type Id, type ISODate, type ProjectBudget, type TimeCategory } from '../types'
import { buildItemsRequired } from './d365'
import { projectActuals } from './timesheets'

/**
 * Project budget: sold vs actual vs forecast for labor, equipment and other
 * costs, with signed change orders added on both sides, and the margin that
 * falls out. Revenue is the contract value plus signed COs. Equipment actuals
 * are the D365 Items Required cost. Labor actuals are D365 hours from before
 * timesheets plus submitted and approved timesheet hours.
 */

export interface LaborBudgetRow {
  category: TimeCategory
  /** Sold hours */
  sold: number
  /** Hours added by signed change orders */
  changeOrders: number
  budget: number
  actual: number
  /** Actual hours still waiting for timesheet approval */
  pending: number
  remaining: number
  /** Estimate at completion: actual plus what is left, never under actual */
  forecast: number
  /** Actual over budget, as a percent. null when nothing was budgeted. */
  usedPct: number | null
  over: boolean
}

export interface BudgetChangeOrder {
  documentId: Id
  number: string
  title: string
  value: number
  laborHours: number
  laborCost: number
  equipmentCost: number
  margin: number
}

export interface ProjectBudgetView {
  projectId: Id
  revenue: { contract: number; changeOrders: number; total: number }
  labor: {
    rate: number
    rows: LaborBudgetRow[]
    budgetHours: number
    actualHours: number
    pendingHours: number
    forecastHours: number
    budgetCost: number
    actualCost: number
    forecastCost: number
    priorHoursAsOf: ISODate | null
  }
  equipment: {
    sold: number
    changeOrders: number
    budget: number
    /** Every IR line's extended cost: what the gear will cost */
    irCost: number
    /** On a PO */
    committed: number
    received: number
    /** TBD allowance lines not yet named */
    tbd: number
    lines: number
    variance: number
    lastSyncedAt: string | null
  }
  other: { budget: number; forecast: number }
  changeOrders: BudgetChangeOrder[]
  cost: { budget: number; actualToDate: number; forecast: number }
  margin: { planned: number; plannedPct: number; forecast: number; forecastPct: number; deltaPct: number }
}

const sumValues = (o: Partial<Record<TimeCategory, number>>) => Object.values(o).reduce((s: number, h) => s + (h ?? 0), 0)
const money = (n: number) => Math.round(n * 100) / 100
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0)

/** Signed CO documents on a project with their value. */
export function signedChangeOrders(db: Pick<DemoDatabase, 'documents' | 'revisions'>, projectId: Id) {
  return db.documents
    .filter((d) => d.projectId === projectId && d.type === 'Change Order')
    .map((d) => ({ doc: d, rev: db.revisions.find((r) => r.id === d.currentRevisionId) }))
    .filter(({ rev }) => rev?.purpose === 'Signed')
    .map(({ doc, rev }) => ({ documentId: doc.id, number: doc.number, title: doc.title, value: rev?.value ?? 0 }))
}

/** IR lines a CO added, matched on the CO number in the CRM system column (CO-001 is CO-01 on the IR). */
function coKey(number: string) {
  const n = Number(number.replace(/\D+/g, ''))
  return `CO-${String(n).padStart(2, '0')}`
}

export function buildProjectBudget(db: DemoDatabase, projectId: Id): ProjectBudgetView | null {
  const project = db.projects.find((p) => p.id === projectId)
  const budget: ProjectBudget | undefined = db.projectBudgets.find((b) => b.projectId === projectId)
  if (!project || !budget) return null

  // ---------- Revenue and change orders ----------
  const ir = buildItemsRequired(db, projectId)
  const cos = signedChangeOrders(db, projectId).map((co): BudgetChangeOrder => {
    const labor = budget.changeOrderLabor.find((c) => c.documentId === co.documentId)?.hours ?? {}
    const laborHours = sumValues(labor)
    const equipmentCost = money(ir.lines.filter((l) => l.crmSystem === coKey(co.number) && !l.ofe).reduce((s, l) => s + l.extCost, 0))
    const laborCost = money(laborHours * budget.laborCostRate)
    return { ...co, laborHours, laborCost, equipmentCost, margin: pct(co.value - laborCost - equipmentCost, co.value) }
  })
  const contract = project.contractValue ?? 0
  const coRevenue = money(cos.reduce((s, c) => s + c.value, 0))
  const revenue = money(contract + coRevenue)

  // ---------- Labor ----------
  const actuals = projectActuals(db.timesheets, projectId)
  const coHours = (cat: TimeCategory) => budget.changeOrderLabor.reduce((s, c) => s + (c.hours[cat] ?? 0), 0)
  const rows: LaborBudgetRow[] = TIME_CATEGORIES.map((category) => {
    const sold = budget.laborHours[category] ?? 0
    const changeOrders = coHours(category)
    const total = sold + changeOrders
    const actual = (budget.priorHours[category] ?? 0) + (actuals.byCategory[category] ?? 0)
    const remaining = Math.max(0, total - actual)
    return {
      category,
      sold,
      changeOrders,
      budget: total,
      actual,
      pending: 0,
      remaining,
      forecast: actual + remaining,
      usedPct: total ? Math.round((actual / total) * 100) : null,
      over: actual > total,
    }
  }).filter((r) => r.budget > 0 || r.actual > 0)
  // Pending hours by category, from submitted weeks
  const pendingBy = projectActuals(db.timesheets, projectId, ['Submitted']).byCategory
  rows.forEach((r) => (r.pending = pendingBy[r.category] ?? 0))
  const laborTotals = rows.reduce(
    (t, r) => ({ budget: t.budget + r.budget, actual: t.actual + r.actual, forecast: t.forecast + r.forecast }),
    { budget: 0, actual: 0, forecast: 0 },
  )
  const rate = budget.laborCostRate

  // ---------- Equipment ----------
  const coEquipment = money(cos.reduce((s, c) => s + c.equipmentCost, 0))
  const buyable = ir.lines.filter((l) => !l.ofe)
  const irCost = money(buyable.reduce((s, l) => s + l.extCost, 0))
  const committed = money(buyable.filter((l) => l.poNumber).reduce((s, l) => s + l.extCost, 0))
  const received = money(buyable.reduce((s, l) => s + (l.qty ? (l.extCost * l.receivedQty) / l.qty : 0), 0))
  const tbd = money(buyable.filter((l) => l.fulfilment === 'TBD').reduce((s, l) => s + l.extCost, 0))
  const equipmentBudget = money(budget.equipmentCost + coEquipment)

  // ---------- Other direct costs: spent in step with labor ----------
  const otherForecast = money(budget.otherCost * Math.max(1, laborTotals.budget ? laborTotals.forecast / laborTotals.budget : 1))

  // ---------- Totals and margin ----------
  const budgetCost = money(laborTotals.budget * rate + equipmentBudget + budget.otherCost)
  const forecastCost = money(laborTotals.forecast * rate + irCost + otherForecast)
  const actualToDate = money(laborTotals.actual * rate + received + (laborTotals.budget ? (budget.otherCost * Math.min(1, laborTotals.actual / laborTotals.budget)) : 0))
  const planned = money(revenue - budgetCost)
  const forecast = money(revenue - forecastCost)
  const plannedPct = pct(planned, revenue)
  const forecastPct = pct(forecast, revenue)

  return {
    projectId,
    revenue: { contract, changeOrders: coRevenue, total: revenue },
    labor: {
      rate,
      rows,
      budgetHours: laborTotals.budget,
      actualHours: laborTotals.actual,
      pendingHours: actuals.pending,
      forecastHours: laborTotals.forecast,
      budgetCost: money(laborTotals.budget * rate),
      actualCost: money(laborTotals.actual * rate),
      forecastCost: money(laborTotals.forecast * rate),
      priorHoursAsOf: budget.priorHoursAsOf,
    },
    equipment: {
      sold: budget.equipmentCost,
      changeOrders: coEquipment,
      budget: equipmentBudget,
      irCost,
      committed,
      received,
      tbd,
      lines: buyable.length,
      variance: money(equipmentBudget - irCost),
      lastSyncedAt: ir.lastSyncedAt,
    },
    other: { budget: budget.otherCost, forecast: otherForecast },
    changeOrders: cos,
    cost: { budget: budgetCost, actualToDate, forecast: forecastCost },
    margin: { planned, plannedPct, forecast, forecastPct, deltaPct: Math.round((forecastPct - plannedPct) * 10) / 10 },
  }
}

export async function getProjectBudget(projectId: Id): Promise<ProjectBudgetView | null> {
  await latency()
  return buildProjectBudget(read(), projectId)
}

/** Margin for every project with a budget, for portfolio rollups. */
export async function listProjectMargins(): Promise<{ projectId: Id; plannedPct: number; forecastPct: number; deltaPct: number }[]> {
  await latency()
  const db = read()
  return db.projectBudgets
    .map((b) => buildProjectBudget(db, b.projectId))
    .filter((v): v is ProjectBudgetView => !!v)
    .map((v) => ({ projectId: v.projectId, ...v.margin }))
}
