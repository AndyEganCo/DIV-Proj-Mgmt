import { addDays, format, parseISO } from 'date-fns'
import { daysPast, isoDate, shiftISO, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { DemoDatabase, HealthStatus, Id, Issue, IssueStatus, Project, ProjectStage, Region, User } from '../types'
import { isClosed } from './issues'
import { projectScheduleSummary } from './projectSchedule'
import { highOpenRisks } from './risks'
import { computeWeekLoad, weekStartOf } from './scheduling'
import { getCurrentUser, isAdmin } from './session'
import { isArrived, lateLabel, shipmentLateness, type LateReason } from './shipping'

/**
 * Leadership dashboard: portfolio health across every project. Computed here so
 * a set of Supabase views can replace it later without touching the screen.
 */

export type Health = 'green' | 'orange' | 'red'

export interface PortfolioFilter {
  region?: Region
}

export interface Milestone {
  label: string
  date: string
  /** Positive when ahead, negative when it has passed, 0 today */
  daysToGo: number
}

export interface PortfolioProject {
  id: Id
  code: string
  name: string
  number: string
  client: string
  region: Region
  stage: ProjectStage
  pm: Pick<User, 'id' | 'name' | 'avatarColor'> | null
  health: Health
  /** Plain reasons behind the health color, e.g. "3 past due" */
  healthReasons: string[]
  openIssues: number
  pastDue: number
  criticalOpen: number
  lateShipments: number
  nextMilestone: Milestone | null
}

export const OPEN_STATUSES = ['Not Started', 'In Progress', 'Waiting on Info', 'On Hold'] as const satisfies readonly IssueStatus[]
export const AGE_BUCKETS = ['0 to 7 days', '8 to 30 days', '31 to 60 days', 'Over 60 days'] as const
export type AgeBucket = (typeof AGE_BUCKETS)[number]

export interface AgingRow {
  status: (typeof OPEN_STATUSES)[number]
  total: number
  buckets: Record<AgeBucket, number>
}

export interface WeekFlow {
  weekStart: string
  /** Short axis label, e.g. "Dec 7" */
  label: string
  opened: number
  closed: number
}

export interface SprintUtilization {
  sprintId: Id
  number: number
  start: string
  end: string
  label: string
  /** Booked days over available days, as a percent */
  pct: number
  bookedDays: number
  availableDays: number
  current: boolean
}

export interface ShippingExceptionCount {
  reason: Exclude<LateReason, null>
  label: string
  count: number
}

export interface ShippingException {
  shipmentId: Id
  projectId: Id
  projectCode: string
  poNumber: string
  vendor: string
  detail: string
  daysLate: number
}

export interface PortfolioStats {
  today: string
  region: Region | null
  /** Regions offered in the filter: every region with a project */
  regions: Region[]
  totals: {
    projects: number
    atRisk: number
    watch: number
    openIssues: number
    pastDue: number
    lateShipments: number
    /** Engineering load for the current sprint, null when nobody is scheduled */
    utilizationPct: number | null
  }
  projects: PortfolioProject[]
  issueAging: AgingRow[]
  openedVsClosed: WeekFlow[]
  utilization: SprintUtilization[]
  shippingExceptions: ShippingExceptionCount[]
  worstShipments: ShippingException[]
}

export const EXCEPTION_LABEL: Record<Exclude<LateReason, null>, string> = {
  delayed: 'Vendor delay',
  'eta after needed by': 'ETA after needed by',
  'not shipped': 'Not shipped',
  'no eta': 'No ETA',
}

/** Directors and admins see the portfolio. */
export function canViewPortfolio(user: Pick<User, 'appRole' | 'title'> | null = getCurrentUser()): boolean {
  if (!user) return false
  return isAdmin(user as User) || /director/i.test(user.title)
}

/**
 * Health rules, kept simple enough to explain in one breath:
 * red when a Critical issue is past due, 5 or more issues are past due, or 4 or more shipments are late.
 * Open high risks from the register count too: 3 or more is red, any is orange.
 * orange when 2 or more issues are past due or any shipment is late. green otherwise.
 */
export function projectHealth(input: {
  pastDue: number
  criticalPastDue: number
  lateShipments: number
  highRisks?: number
  /** From the project schedule: its health and the reasons for it */
  schedule?: { health: HealthStatus; reasons: string[] } | null
}): { health: Health; reasons: string[] } {
  const reasons: string[] = []
  const highRisks = input.highRisks ?? 0
  if (input.pastDue) reasons.push(`${input.pastDue} past due`)
  if (input.criticalPastDue) reasons.push(`${input.criticalPastDue} Critical past due`)
  if (input.lateShipments) reasons.push(`${input.lateShipments} late ${input.lateShipments === 1 ? 'shipment' : 'shipments'}`)
  if (highRisks) reasons.push(`${highRisks} high ${highRisks === 1 ? 'risk' : 'risks'}`)
  if (input.schedule && input.schedule.health !== 'On track') reasons.push(...input.schedule.reasons)
  const red = input.criticalPastDue > 0 || input.pastDue >= 5 || input.lateShipments >= 4 || highRisks >= 3 || input.schedule?.health === 'At risk'
  const orange = input.pastDue >= 2 || input.lateShipments > 0 || highRisks > 0 || input.schedule?.health === 'Needs attention'
  return { health: red ? 'red' : orange ? 'orange' : 'green', reasons }
}

/** The next date leadership will ask about: install start, then substantial completion. */
export function nextMilestone(project: Pick<Project, 'installDate' | 'substantialCompletion'>, today: string): Milestone {
  const toGo = (d: string) => 0 - daysPast(d, today)
  if (project.installDate > today) return { label: 'Install start', date: project.installDate, daysToGo: toGo(project.installDate) }
  return { label: 'Substantial completion', date: project.substantialCompletion, daysToGo: toGo(project.substantialCompletion) }
}

export function ageBucket(days: number): AgeBucket {
  if (days <= 7) return '0 to 7 days'
  if (days <= 30) return '8 to 30 days'
  if (days <= 60) return '31 to 60 days'
  return 'Over 60 days'
}

const HEALTH_RANK: Record<Health, number> = { red: 0, orange: 1, green: 2 }

/** Pure calculation, exported for tests. */
export function buildPortfolioStats(db: DemoDatabase, today: string, filter: PortfolioFilter = {}): PortfolioStats {
  const region = filter.region ?? null
  const projects = db.projects.filter((p) => !region || p.region === region)
  const projectIds = new Set(projects.map((p) => p.id))
  const issues = db.issues.filter((i) => projectIds.has(i.projectId))
  const isPastDue = (i: Issue) => !isClosed(i.status) && !!i.dueDate && daysPast(i.dueDate, today) > 0

  // Late shipments per project, and the exceptions list
  const exceptions: (ShippingException & { reason: Exclude<LateReason, null> })[] = []
  for (const s of db.shipments) {
    if (isArrived(s.status)) continue
    const po = db.purchaseOrders.find((p) => p.id === s.poId)
    if (!po || !projectIds.has(po.projectId)) continue
    const late = shipmentLateness(s, po.neededBy, today)
    if (!late.late || !late.reason) continue
    exceptions.push({
      shipmentId: s.id,
      projectId: po.projectId,
      projectCode: db.projects.find((p) => p.id === po.projectId)?.code ?? '',
      poNumber: po.number,
      vendor: po.vendor,
      detail: lateLabel(late),
      daysLate: late.daysLate,
      reason: late.reason,
    })
  }

  const rows: PortfolioProject[] = projects.map((p) => {
    const mine = issues.filter((i) => i.projectId === p.id)
    const open = mine.filter((i) => !isClosed(i.status))
    const pastDue = open.filter(isPastDue)
    const lateShipments = exceptions.filter((e) => e.projectId === p.id).length
    const { health, reasons } = projectHealth({
      pastDue: pastDue.length,
      criticalPastDue: pastDue.filter((i) => i.priority === 'Critical').length,
      lateShipments,
      schedule: projectScheduleSummary(db, p.id, today),
      highRisks: highOpenRisks(db, p.id).length,
    })
    const pm = db.users.find((u) => u.id === p.pmId)
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      number: p.number,
      client: db.organizations.find((o) => o.id === p.clientOrgId)?.name ?? 'Unknown client',
      region: p.region,
      stage: p.stage,
      pm: pm ? { id: pm.id, name: pm.name, avatarColor: pm.avatarColor } : null,
      health,
      healthReasons: reasons,
      openIssues: open.length,
      pastDue: pastDue.length,
      criticalOpen: open.filter((i) => i.priority === 'Critical').length,
      lateShipments,
      nextMilestone: nextMilestone(p, today),
    }
  })
  rows.sort((a, b) => HEALTH_RANK[a.health] - HEALTH_RANK[b.health] || b.pastDue - a.pastDue || a.code.localeCompare(b.code))

  // Issue aging: open issues by status and age since logged
  const issueAging: AgingRow[] = OPEN_STATUSES.map((status) => {
    const buckets = Object.fromEntries(AGE_BUCKETS.map((b) => [b, 0])) as Record<AgeBucket, number>
    const list = issues.filter((i) => i.status === status)
    for (const i of list) buckets[ageBucket(daysPast(i.createdAt.slice(0, 10), today))]++
    return { status, total: list.length, buckets }
  })

  // Opened vs closed for the last 12 weeks, this week included
  const thisWeek = weekStartOf(today)
  const openedVsClosed: WeekFlow[] = Array.from({ length: 12 }, (_, k) => {
    const weekStart = shiftISO(thisWeek, (k - 11) * 7)
    const weekEnd = shiftISO(weekStart, 6)
    const inWeek = (d: string | null) => !!d && d >= weekStart && d <= weekEnd && d <= today
    return {
      weekStart,
      label: format(parseISO(weekStart), 'MMM d'),
      opened: issues.filter((i) => inWeek(i.createdAt.slice(0, 10))).length,
      closed: issues.filter((i) => isClosed(i.status) && inWeek(i.closedDate)).length,
    }
  })

  const utilization = sprintUtilization(db, today, region)
  const current = utilization.find((u) => u.current)

  const shippingExceptions: ShippingExceptionCount[] = (Object.keys(EXCEPTION_LABEL) as Exclude<LateReason, null>[]).map((reason) => ({
    reason,
    label: EXCEPTION_LABEL[reason],
    count: exceptions.filter((e) => e.reason === reason).length,
  }))

  return {
    today,
    region,
    regions: [...new Set(db.projects.map((p) => p.region))].sort(),
    totals: {
      projects: rows.length,
      atRisk: rows.filter((r) => r.health === 'red').length,
      watch: rows.filter((r) => r.health === 'orange').length,
      openIssues: rows.reduce((n, r) => n + r.openIssues, 0),
      pastDue: rows.reduce((n, r) => n + r.pastDue, 0),
      lateShipments: exceptions.length,
      utilizationPct: current && current.availableDays ? current.pct : null,
    },
    projects: rows,
    issueAging,
    openedVsClosed,
    utilization,
    shippingExceptions,
    worstShipments: exceptions
      .sort((a, b) => b.daysLate - a.daysLate || a.poNumber.localeCompare(b.poNumber))
      .slice(0, 5)
      .map(({ reason: _reason, ...e }) => e),
  }
}

/**
 * Engineering load per sprint: three sprints back, the current one and two ahead.
 * Engineers are everyone with scheduled work, filtered by home region.
 */
export function sprintUtilization(db: DemoDatabase, today: string, region: Region | null = null): SprintUtilization[] {
  const sprints = [...db.sprints].sort((a, b) => a.start.localeCompare(b.start))
  const currentIdx = sprints.findLastIndex((s) => s.start <= today)
  if (currentIdx < 0) return []
  const window = sprints.slice(Math.max(0, currentIdx - 3), currentIdx + 3)
  const scheduled = new Set(db.assignments.map((a) => a.userId))
  const engineers = db.users.filter((u) => scheduled.has(u.id) && (!region || u.region === region))
  return window.map((s) => {
    let booked = 0
    let available = 0
    const weeks = [s.start, isoDate(addDays(parseISO(s.start), 7))]
    for (const u of engineers) {
      for (const w of weeks) {
        const load = computeWeekLoad(u, w, db.assignments, db.timeOff)
        booked += load.bookedDays
        available += load.availableDays
      }
    }
    return {
      sprintId: s.id,
      number: s.number,
      start: s.start,
      end: s.end,
      label: `Sprint ${s.number}`,
      pct: available ? Math.round((booked / available) * 100) : 0,
      bookedDays: Math.round(booked * 10) / 10,
      availableDays: available,
      current: s.id === sprints[currentIdx].id,
    }
  })
}

/** Everything the leadership dashboard shows. Directors and admins only. */
export async function getPortfolioStats(filter: PortfolioFilter = {}): Promise<PortfolioStats> {
  await latency()
  if (!canViewPortfolio()) throw new Error('Only directors and admins can see the portfolio')
  return buildPortfolioStats(read(), todayISO(), filter)
}
