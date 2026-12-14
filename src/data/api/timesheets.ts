import { now, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, ISODate, Project, TimeCategory, Timesheet, TimesheetRow, TimesheetStatus, User } from '../types'
import { notify } from './notify'
import { canApproveRequests } from './requests'
import { computeWeekLoad, timeOffFor, weekStartOf, weeksBetween, type DateRange } from './scheduling'
import { getCurrentUserId, requireCurrentUser } from './session'

/**
 * Weekly timesheets. One per person per week, rows of project plus category,
 * Monday to Sunday. A new week starts prefilled from the person's bookings, so
 * most people only adjust and submit. Directors and admins approve.
 * Actual hours feed project budgets and schedule utilization.
 */

export const HOURS_PER_DAY = 8
export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

/** Categories that can be logged without a project */
export const NON_PROJECT: TimeCategory[] = ['Internal', 'Training', 'Travel', 'Support', 'Sales Support']

/** Hours that count as actuals. Drafts are still being written. */
export const COUNTED_STATUSES: TimesheetStatus[] = ['Submitted', 'Approved']

export type TimesheetProjectRef = Pick<Project, 'id' | 'code' | 'name' | 'number' | 'color'>

export interface TimesheetView {
  /** null until the person saves or submits the week */
  id: Id | null
  userId: Id
  user: Pick<User, 'id' | 'name' | 'title' | 'avatarColor'>
  weekStart: ISODate
  status: TimesheetStatus
  rows: TimesheetRow[]
  /** True when the rows came from bookings and nothing is saved yet */
  prefilled: boolean
  submittedAt: string | null
  decidedAt: string | null
  decidedBy: string | null
  decisionNote: string
  /** Weekdays lost to holidays and PTO, by day index 0 to 6 */
  daysOff: { index: number; label: string }[]
  /** Projects this person can log time to: their team projects first */
  projects: TimesheetProjectRef[]
  editable: boolean
}

export interface TimesheetRowInput {
  id?: Id
  projectId: Id | null
  category: TimeCategory
  hours: number[]
  note?: string
  assignmentId?: Id | null
}

// ---------- Pure helpers (exported for tests) ----------

const round = (n: number, step = 0.25) => Math.round(n / step) * step

export function weekDays(weekStart: ISODate): ISODate[] {
  return Array.from({ length: 7 }, (_, i) => shiftISO(weekStart, i))
}

export function rowTotal(row: Pick<TimesheetRow, 'hours'>): number {
  return row.hours.reduce((s, h) => s + (h || 0), 0)
}

export function dayTotals(rows: Pick<TimesheetRow, 'hours'>[]): number[] {
  return Array.from({ length: 7 }, (_, i) => rows.reduce((s, r) => s + (r.hours[i] || 0), 0))
}

export function sheetTotal(rows: Pick<TimesheetRow, 'hours'>[]): number {
  return rows.reduce((s, r) => s + rowTotal(r), 0)
}

/** Hours on project work, the numerator of utilization. */
export function projectHours(rows: Pick<TimesheetRow, 'hours' | 'projectId'>[]): number {
  return rows.filter((r) => r.projectId).reduce((s, r) => s + rowTotal(r), 0)
}

/** Problems that block submit. Empty means the week can go. */
export function validateRows(rows: Pick<TimesheetRow, 'hours' | 'projectId' | 'category'>[]): string[] {
  const errors: string[] = []
  if (rows.some((r) => r.hours.length !== 7)) errors.push('Each row needs seven days.')
  if (rows.some((r) => r.hours.some((h) => h < 0 || h > 24 || Number.isNaN(h)))) errors.push('Hours must be between 0 and 24.')
  const days = dayTotals(rows)
  const heavy = days.findIndex((h) => h > 24)
  if (heavy >= 0) errors.push(`${DAY_LABELS[heavy]} adds up to more than 24 hours.`)
  if (rows.some((r) => !r.projectId && !NON_PROJECT.includes(r.category))) errors.push('Pick a project for every row except internal, training, support and travel time.')
  if (sheetTotal(rows) === 0) errors.push('Add some hours before you submit.')
  return errors
}

/**
 * A new week from what the person is booked on. Bookings give HOURS_PER_DAY
 * times allocation on each booked weekday they can work, scaled back to a
 * normal day where bookings overlap. People with no
 * bookings (PMs, install crews) get their active projects split evenly.
 */
export function prefillRows(db: Pick<DemoDatabase, 'assignments' | 'timeOff' | 'projects' | 'projectMembers' | 'users'>, userId: Id, weekStart: ISODate): TimesheetRow[] {
  const user = db.users.find((u) => u.id === userId)
  if (!user) return []
  const days = weekDays(weekStartOf(weekStart))
  const off = timeOffFor(user, db.timeOff)
  const isWorkday = (i: number) => i < 5 && !off.some((t) => t.start <= days[i] && days[i] <= t.end)
  const rows: TimesheetRow[] = []
  const keyed = new Map<string, TimesheetRow>()

  const bookings = db.assignments
    .filter((a) => a.userId === userId && a.start <= days[6] && days[0] <= a.end && a.workType !== 'No Travel')
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
  for (const a of bookings) {
    const key = `${a.projectId}|${a.workType}`
    let row = keyed.get(key)
    if (!row) {
      row = { id: `row-${a.id}-${days[0]}`, projectId: a.projectId, category: a.workType as TimeCategory, hours: [0, 0, 0, 0, 0, 0, 0], note: '', assignmentId: a.id }
      keyed.set(key, row)
      rows.push(row)
    }
    days.forEach((d, i) => {
      if (isWorkday(i) && a.start <= d && d <= a.end) row!.hours[i] = round(row!.hours[i] + (HOURS_PER_DAY * a.allocation) / 100)
    })
  }
  if (rows.length) {
    // Double bookings show on the board as over 100%. A timesheet day still starts at a normal day.
    for (let i = 0; i < 7; i++) {
      const day = rows.reduce((s, r) => s + r.hours[i], 0)
      if (day > HOURS_PER_DAY) rows.forEach((r) => (r.hours[i] = round((r.hours[i] * HOURS_PER_DAY) / day)))
    }
    return rows.filter((r) => rowTotal(r) > 0)
  }

  // No bookings: the projects they run or crew
  const active = (p: Pick<Project, 'stage'>) => p.stage !== 'handoff' && p.stage !== 'closeout'
  const pmProjects = db.projects.filter((p) => p.pmId === userId && active(p)).map((p) => ({ id: p.id, category: 'Project management' as TimeCategory }))
  const crewProjects = db.projectMembers
    .filter((m) => m.userId === userId && (m.role === 'lead' || m.role === 'installer'))
    .map((m) => db.projects.find((p) => p.id === m.projectId)!)
    .filter((p) => p && (p.stage === 'install' || p.stage === 'commissioning'))
    .map((p) => ({ id: p.id, category: (p.stage === 'commissioning' ? 'Commissioning' : 'On Site') as TimeCategory }))
  const targets = pmProjects.length ? pmProjects : crewProjects
  if (!targets.length) return []
  const share = round(HOURS_PER_DAY / targets.length, 0.5)
  return targets.map((t) => ({
    id: `row-${t.id}-${userId}-${days[0]}`,
    projectId: t.id,
    category: t.category,
    hours: days.map((_, i) => (isWorkday(i) ? share : 0)),
    note: '',
    assignmentId: null,
  }))
}

/** Counted hours per person per week: actual[userId][weekStart] = { total, project } */
export function actualHoursByUserWeek(timesheets: Timesheet[], statuses: TimesheetStatus[] = COUNTED_STATUSES) {
  const out: Record<Id, Record<ISODate, { total: number; project: number; status: TimesheetStatus }>> = {}
  for (const t of timesheets) {
    if (!statuses.includes(t.status)) continue
    ;(out[t.userId] ??= {})[t.weekStart] = { total: sheetTotal(t.rows), project: projectHours(t.rows), status: t.status }
  }
  return out
}

/** Counted hours on one project, by category. */
export function projectActuals(timesheets: Timesheet[], projectId: Id, statuses: TimesheetStatus[] = COUNTED_STATUSES) {
  const byCategory: Partial<Record<TimeCategory, number>> = {}
  let approved = 0
  let pending = 0
  for (const t of timesheets) {
    if (!statuses.includes(t.status)) continue
    for (const r of t.rows) {
      if (r.projectId !== projectId) continue
      const h = rowTotal(r)
      byCategory[r.category] = (byCategory[r.category] ?? 0) + h
      if (t.status === 'Approved') approved += h
      else pending += h
    }
  }
  return { byCategory, approved, pending, total: approved + pending }
}

export function canApproveTimesheets(user: Pick<User, 'title' | 'appRole'> | null): boolean {
  return canApproveRequests(user)
}

function approverIds(db: DemoDatabase) {
  return db.users.filter((u) => /director/i.test(u.title)).map((u) => u.id)
}

function projectRef(p: Project): TimesheetProjectRef {
  return { id: p.id, code: p.code, name: p.name, number: p.number, color: p.color }
}

function projectsFor(db: DemoDatabase, userId: Id): TimesheetProjectRef[] {
  const mine = new Set([
    ...db.projectMembers.filter((m) => m.userId === userId && m.role !== 'viewer').map((m) => m.projectId),
    ...db.assignments.filter((a) => a.userId === userId).map((a) => a.projectId),
    ...db.projects.filter((p) => p.pmId === userId).map((p) => p.id),
  ])
  return [...db.projects].sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)) || a.code.localeCompare(b.code)).map(projectRef)
}

function toView(db: DemoDatabase, userId: Id, weekStart: ISODate, viewerId: Id | null): TimesheetView {
  const user = db.users.find((u) => u.id === userId)
  if (!user) throw new Error(`Unknown person ${userId}`)
  const monday = weekStartOf(weekStart)
  const sheet = db.timesheets.find((t) => t.userId === userId && t.weekStart === monday)
  const days = weekDays(monday)
  const off = timeOffFor(user, db.timeOff)
  const daysOff = days
    .map((d, index) => ({ index, t: off.find((t) => t.start <= d && d <= t.end) }))
    .filter((x) => x.index < 5 && x.t)
    .map((x) => ({ index: x.index, label: x.t!.label }))
  const status = sheet?.status ?? 'Draft'
  return {
    id: sheet?.id ?? null,
    userId,
    user: { id: user.id, name: user.name, title: user.title, avatarColor: user.avatarColor },
    weekStart: monday,
    status,
    rows: sheet ? sheet.rows.map((r) => ({ ...r, hours: [...r.hours] })) : prefillRows(db, userId, monday),
    prefilled: !sheet,
    submittedAt: sheet?.submittedAt ?? null,
    decidedAt: sheet?.decidedAt ?? null,
    decidedBy: sheet?.decidedById ? (db.users.find((u) => u.id === sheet.decidedById)?.name ?? null) : null,
    decisionNote: sheet?.decisionNote ?? '',
    daysOff,
    projects: projectsFor(db, userId),
    editable: viewerId === userId && (status === 'Draft' || status === 'Returned'),
  }
}

function cleanRows(rows: TimesheetRowInput[]): TimesheetRow[] {
  return rows
    .map((r) => ({
      id: r.id ?? newId('row'),
      projectId: r.projectId,
      category: r.category,
      hours: Array.from({ length: 7 }, (_, i) => round(Math.max(0, Math.min(24, Number(r.hours[i]) || 0)))),
      note: (r.note ?? '').trim(),
      assignmentId: r.assignmentId ?? null,
    }))
    .filter((r) => rowTotal(r) > 0 || r.note)
}

function weekLabel(weekStart: ISODate) {
  return `week of ${weekStart}`
}

// ---------- Api ----------

/** One person's week. Without userId, the signed in person. */
export async function getTimesheet(weekStart: ISODate = todayISO(), userId?: Id): Promise<TimesheetView> {
  await latency()
  const viewer = getCurrentUserId()
  return toView(read(), userId ?? requireCurrentUser().id, weekStart, viewer)
}

/** The signed in person's recent weeks, newest first, for the week picker. */
export async function listMyTimesheetWeeks(count = 8): Promise<{ weekStart: ISODate; status: TimesheetStatus | 'Not started'; total: number }[]> {
  await latency()
  const db = read()
  const me = requireCurrentUser().id
  const thisWeek = weekStartOf(todayISO())
  return Array.from({ length: count }, (_, i) => shiftISO(thisWeek, -7 * i)).map((w) => {
    const t = db.timesheets.find((x) => x.userId === me && x.weekStart === w)
    return { weekStart: w, status: t?.status ?? 'Not started', total: t ? sheetTotal(t.rows) : 0 }
  })
}

function upsert(db: DemoDatabase, userId: Id, weekStart: ISODate, rows: TimesheetRow[]): Timesheet {
  const monday = weekStartOf(weekStart)
  let sheet = db.timesheets.find((t) => t.userId === userId && t.weekStart === monday)
  if (sheet && (sheet.status === 'Submitted' || sheet.status === 'Approved')) throw new Error(`This week is ${sheet.status.toLowerCase()} and can't be changed.`)
  const at = now().toISOString()
  if (!sheet) {
    sheet = { id: newId('ts'), userId, weekStart: monday, status: 'Draft', rows, updatedAt: at, submittedAt: null, decidedById: null, decidedAt: null, decisionNote: '' }
    db.timesheets.push(sheet)
  } else {
    sheet.rows = rows
    sheet.updatedAt = at
  }
  return sheet
}

export async function saveTimesheet(weekStart: ISODate, rows: TimesheetRowInput[]): Promise<TimesheetView> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    upsert(db, me.id, weekStart, cleanRows(rows))
  })
  return toView(read(), me.id, weekStart, me.id)
}

export async function submitTimesheet(weekStart: ISODate, rows: TimesheetRowInput[]): Promise<TimesheetView> {
  await latency()
  const me = requireCurrentUser()
  const clean = cleanRows(rows)
  const errors = validateRows(clean)
  if (errors.length) throw new Error(errors[0])
  write((db) => {
    const sheet = upsert(db, me.id, weekStart, clean)
    const at = now().toISOString()
    const was = sheet.status
    sheet.status = 'Submitted'
    sheet.submittedAt = at
    sheet.decidedAt = null
    sheet.decidedById = null
    db.activity.push({ id: newId('a'), entity: 'timesheet', entityId: sheet.id, projectId: null, actorId: me.id, action: 'updated', field: 'status', oldValue: was, newValue: 'Submitted', at })
    notify(db, {
      event: 'timesheet.submitted',
      recipientIds: approverIds(db),
      actorId: me.id,
      title: `${me.name} submitted ${sheetTotal(clean)} hours`,
      body: `Timesheet for the ${weekLabel(sheet.weekStart)} is ready for approval.`,
      link: `/timesheets/approvals?person=${me.id}&week=${sheet.weekStart}`,
      projectId: null,
      at,
    })
  })
  return toView(read(), me.id, weekStart, me.id)
}

/** Pull a submitted week back to fix it before anyone approves it. */
export async function recallTimesheet(weekStart: ISODate): Promise<TimesheetView> {
  await latency()
  const me = requireCurrentUser()
  write((db) => {
    const sheet = db.timesheets.find((t) => t.userId === me.id && t.weekStart === weekStartOf(weekStart))
    if (!sheet || sheet.status !== 'Submitted') throw new Error('Only a submitted week can be recalled.')
    sheet.status = 'Draft'
    sheet.submittedAt = null
    sheet.updatedAt = now().toISOString()
  })
  return toView(read(), me.id, weekStart, me.id)
}

export interface ApprovalRow {
  id: Id
  user: Pick<User, 'id' | 'name' | 'title' | 'avatarColor' | 'region'>
  weekStart: ISODate
  status: TimesheetStatus
  submittedAt: string | null
  total: number
  projectHours: number
  /** Booked hours from the people board for the same week */
  bookedHours: number
  byProject: { project: TimesheetProjectRef | null; category: TimeCategory; hours: number }[]
  overtime: boolean
}

export interface ApprovalQueue {
  pending: ApprovalRow[]
  recent: ApprovalRow[]
  /** People with bookings last week and nothing submitted */
  missing: { user: Pick<User, 'id' | 'name' | 'title' | 'avatarColor'>; weekStart: ISODate; status: TimesheetStatus | 'Not started' }[]
}

function approvalRow(db: DemoDatabase, t: Timesheet): ApprovalRow {
  const user = db.users.find((u) => u.id === t.userId)!
  const load = computeWeekLoad(user, t.weekStart, db.assignments, db.timeOff)
  const total = sheetTotal(t.rows)
  return {
    id: t.id,
    user: { id: user.id, name: user.name, title: user.title, avatarColor: user.avatarColor, region: user.region },
    weekStart: t.weekStart,
    status: t.status,
    submittedAt: t.submittedAt,
    total,
    projectHours: projectHours(t.rows),
    bookedHours: load.bookedDays * HOURS_PER_DAY,
    byProject: t.rows.map((r) => {
      const p = r.projectId ? db.projects.find((x) => x.id === r.projectId) : null
      return { project: p ? projectRef(p) : null, category: r.category, hours: rowTotal(r) }
    }),
    overtime: total > 40,
  }
}

export async function getApprovalQueue(): Promise<ApprovalQueue> {
  await latency()
  const db = read()
  const lastWeek = shiftISO(weekStartOf(todayISO()), -7)
  const pending = db.timesheets
    .filter((t) => t.status === 'Submitted')
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart) || (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''))
    .map((t) => approvalRow(db, t))
  const recent = db.timesheets
    .filter((t) => (t.status === 'Approved' || t.status === 'Returned') && t.decidedAt)
    .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
    .slice(0, 12)
    .map((t) => approvalRow(db, t))
  const booked = new Set(db.assignments.filter((a) => a.start <= shiftISO(lastWeek, 4) && lastWeek <= a.end).map((a) => a.userId))
  const missing = db.users
    .filter((u) => booked.has(u.id))
    .map((u) => ({ u, t: db.timesheets.find((t) => t.userId === u.id && t.weekStart === lastWeek) }))
    .filter(({ t }) => !t || t.status === 'Draft' || t.status === 'Returned')
    .map(({ u, t }) => ({ user: { id: u.id, name: u.name, title: u.title, avatarColor: u.avatarColor }, weekStart: lastWeek, status: t?.status ?? ('Not started' as const) }))
    .sort((a, b) => a.user.name.localeCompare(b.user.name))
  return { pending, recent, missing }
}

export async function countPendingTimesheets(): Promise<number> {
  await latency()
  return read().timesheets.filter((t) => t.status === 'Submitted').length
}

function decide(id: Id, status: 'Approved' | 'Returned', note: string) {
  const me = requireCurrentUser()
  if (!canApproveTimesheets(me)) throw new Error('Only directors and admins approve timesheets.')
  if (status === 'Returned' && !note.trim()) throw new Error('Say what needs fixing.')
  write((db) => {
    const sheet = db.timesheets.find((t) => t.id === id)
    if (!sheet || sheet.status !== 'Submitted') throw new Error('This timesheet is not waiting for approval.')
    const at = now().toISOString()
    db.activity.push({ id: newId('a'), entity: 'timesheet', entityId: id, projectId: null, actorId: me.id, action: 'updated', field: 'status', oldValue: sheet.status, newValue: status, at })
    sheet.status = status
    sheet.decidedById = me.id
    sheet.decidedAt = at
    sheet.decisionNote = note.trim()
    const total = sheetTotal(sheet.rows)
    notify(db, {
      event: status === 'Approved' ? 'timesheet.approved' : 'timesheet.returned',
      recipientIds: [sheet.userId],
      actorId: me.id,
      title: status === 'Approved' ? `Timesheet approved, ${total} hours` : 'Timesheet returned',
      body: status === 'Approved' ? `${me.name} approved your ${weekLabel(sheet.weekStart)}.` : `${me.name}: ${note.trim()}`,
      link: `/timesheets?week=${sheet.weekStart}`,
      projectId: null,
      at,
    })
  })
}

export async function approveTimesheet(id: Id, note = ''): Promise<void> {
  await latency()
  decide(id, 'Approved', note)
}

export async function returnTimesheet(id: Id, note: string): Promise<void> {
  await latency()
  decide(id, 'Returned', note)
}

export async function approveTimesheets(ids: Id[]): Promise<number> {
  await latency()
  ids.forEach((id) => decide(id, 'Approved', ''))
  return ids.length
}

/** Nudge people who have not submitted last week. Goes out as Teams and email per their settings. */
export async function remindMissingTimesheets(userIds: Id[]): Promise<number> {
  await latency()
  const me = requireCurrentUser()
  const lastWeek = shiftISO(weekStartOf(todayISO()), -7)
  write((db) =>
    notify(db, {
      event: 'timesheet.reminder',
      recipientIds: userIds,
      actorId: me.id,
      title: 'Timesheet due',
      body: `Please submit your timesheet for the ${weekLabel(lastWeek)}. It is prefilled from your bookings.`,
      link: `/timesheets?week=${lastWeek}`,
      projectId: null,
    }),
  )
  return userIds.filter((id) => id !== me.id).length
}

// ---------- Utilization ----------

export interface UtilizationCell {
  weekStart: ISODate
  capacityHours: number
  bookedHours: number
  /** null when nothing is submitted for the week yet */
  actualHours: number | null
  actualProjectHours: number | null
  /** Project hours over capacity hours. Falls back to booked when there are no actuals. */
  utilizationPct: number | null
  status: TimesheetStatus | 'Not started'
}

export interface UtilizationRow {
  user: Pick<User, 'id' | 'name' | 'title' | 'avatarColor' | 'region'>
  cells: UtilizationCell[]
  /** Totals over weeks that have actuals */
  bookedHours: number
  actualProjectHours: number
  capacityHours: number
  utilizationPct: number | null
}

export interface UtilizationReport {
  weeks: ISODate[]
  rows: UtilizationRow[]
  /** Team totals per week */
  totals: { weekStart: ISODate; bookedHours: number; actualProjectHours: number; capacityHours: number; utilizationPct: number | null }[]
  targetPct: number
}

export const UTILIZATION_TARGET = 80

export function buildUtilization(db: DemoDatabase, range: DateRange): UtilizationReport {
  const weeks = weeksBetween(range)
  const people = [...new Set(db.assignments.map((a) => a.userId))]
    .map((id) => db.users.find((u) => u.id === id)!)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
  const actual = actualHoursByUserWeek(db.timesheets)
  const rows: UtilizationRow[] = people.map((u) => {
    const mine = db.assignments.filter((a) => a.userId === u.id)
    const cells = weeks.map((w): UtilizationCell => {
      const load = computeWeekLoad(u, w, mine, db.timeOff)
      const capacityHours = load.availableDays * HOURS_PER_DAY
      const bookedHours = load.bookedDays * HOURS_PER_DAY
      const a = actual[u.id]?.[w]
      const sheet = db.timesheets.find((t) => t.userId === u.id && t.weekStart === w)
      return {
        weekStart: w,
        capacityHours,
        bookedHours,
        actualHours: a ? a.total : null,
        actualProjectHours: a ? a.project : null,
        utilizationPct: a && capacityHours ? Math.round((a.project / capacityHours) * 100) : null,
        status: sheet?.status ?? 'Not started',
      }
    })
    const counted = cells.filter((c) => c.actualProjectHours !== null)
    const capacityHours = counted.reduce((s, c) => s + c.capacityHours, 0)
    const actualProjectHours = counted.reduce((s, c) => s + (c.actualProjectHours ?? 0), 0)
    return {
      user: { id: u.id, name: u.name, title: u.title, avatarColor: u.avatarColor, region: u.region },
      cells,
      bookedHours: counted.reduce((s, c) => s + c.bookedHours, 0),
      actualProjectHours,
      capacityHours,
      utilizationPct: capacityHours ? Math.round((actualProjectHours / capacityHours) * 100) : null,
    }
  })
  const totals = weeks.map((w, i) => {
    const counted = rows.map((r) => r.cells[i]).filter((c) => c.actualProjectHours !== null)
    const capacityHours = counted.reduce((s, c) => s + c.capacityHours, 0)
    const actualProjectHours = counted.reduce((s, c) => s + (c.actualProjectHours ?? 0), 0)
    return {
      weekStart: w,
      bookedHours: rows.reduce((s, r) => s + r.cells[i].bookedHours, 0),
      actualProjectHours,
      capacityHours,
      utilizationPct: capacityHours ? Math.round((actualProjectHours / capacityHours) * 100) : null,
    }
  })
  return { weeks, rows, totals, targetPct: UTILIZATION_TARGET }
}

/** Booked vs actual hours per person per week. Defaults to the last six weeks plus this one. */
export async function getUtilization(weeksBack = 6): Promise<UtilizationReport> {
  await latency()
  const thisWeek = weekStartOf(todayISO())
  return buildUtilization(read(), { start: shiftISO(thisWeek, -7 * weeksBack), end: shiftISO(thisWeek, 4) })
}
