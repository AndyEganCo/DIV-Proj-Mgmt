import { addDays, isWeekend, parseISO } from 'date-fns'
import { formatDate, isoDate } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { ActivityEntry, Assignment, DemoDatabase, Id, ISODate, TimeOff, User, WorkType } from '../types'
import { notify } from './notify'
import { computeWeekLoad, weeksBetween, type DateRange, type WeekLoad } from './scheduling'
import { requireCurrentUser } from './session'

/**
 * Editing the people board: book, move, resize and remove assignments.
 * Every change is audited and the booked person hears about it.
 */

export interface AssignmentInput {
  userId: Id
  projectId: Id
  workType: WorkType
  start: ISODate
  end: ISODate
  /** 5 to 100 */
  allocation: number
  onSite: boolean
  title?: string
  notes?: string
}

export type AssignmentPatch = Partial<Pick<Assignment, 'userId' | 'projectId' | 'workType' | 'start' | 'end' | 'allocation' | 'onSite' | 'title' | 'notes' | 'status' | 'percentComplete'>>

const TRACKED = ['userId', 'projectId', 'workType', 'title', 'start', 'end', 'allocation', 'onSite', 'status', 'percentComplete', 'notes'] as const

// ---------- Pure helpers (exported for tests and the board) ----------

/** Move a whole range by a number of calendar days. */
export function shiftRange(range: DateRange, days: number): DateRange {
  const shift = (d: ISODate) => isoDate(addDays(parseISO(d), days))
  return { start: shift(range.start), end: shift(range.end) }
}

/**
 * Drag one edge of a range by a number of days. The range never gets shorter
 * than one day, so a resize past the other edge stops there.
 */
export function resizeRange(range: DateRange, edge: 'start' | 'end', days: number): DateRange {
  const moved = isoDate(addDays(parseISO(range[edge]), days))
  if (edge === 'start') return { start: moved > range.end ? range.end : moved, end: range.end }
  return { start: range.start, end: moved < range.start ? range.start : moved }
}

/** A sensible first booking for a clicked day: that day (or the next weekday) to the Friday of its week. */
export function defaultBookingRange(day: ISODate): DateRange {
  let d = parseISO(day)
  while (isWeekend(d)) d = addDays(d, 1)
  const friday = addDays(d, 5 - (d.getDay() || 7))
  return { start: isoDate(d), end: isoDate(friday) }
}

/**
 * Weeks this booking would push the person over 100 percent, counting their
 * other work, holidays and PTO. Pass excludeId when checking an edit so the
 * booking is not counted twice.
 */
export function overbookedWeeks(
  user: Pick<User, 'id' | 'holidaySet'>,
  candidate: Pick<Assignment, 'start' | 'end' | 'allocation'> & { id?: Id },
  assignments: Pick<Assignment, 'id' | 'userId' | 'start' | 'end' | 'allocation'>[],
  timeOff: TimeOff[],
): WeekLoad[] {
  const others = assignments.filter((a) => a.userId === user.id && a.id !== candidate.id)
  const all = [...others, { ...candidate, userId: user.id }]
  return weeksBetween(candidate)
    .map((w) => computeWeekLoad(user, w, all, timeOff))
    .filter((l) => l.loadPct > 100)
}

/** One line for a warning: "Over booked 150% the week of Dec 14". */
export function overbookingMessage(weeks: WeekLoad[]): string | null {
  if (!weeks.length) return null
  const worst = weeks.reduce((a, b) => (b.loadPct > a.loadPct ? b : a))
  if (weeks.length === 1) return `Over booked ${worst.loadPct}% the week of ${formatDate(worst.weekStart, 'MMM d')}`
  return `Over booked ${weeks.length} weeks, up to ${worst.loadPct}%`
}

export function validateAssignment(a: Pick<Assignment, 'start' | 'end' | 'allocation'>) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.start) || !/^\d{4}-\d{2}-\d{2}$/.test(a.end)) throw new Error('Pick a start and end date')
  if (a.end < a.start) throw new Error('End date is before the start date')
  if (!Number.isFinite(a.allocation) || a.allocation < 5 || a.allocation > 100) throw new Error('Allocation must be between 5 and 100 percent')
}

// ---------- Internals ----------

const range = (a: Pick<Assignment, 'start' | 'end'>) => `${formatDate(a.start, 'MMM d')} to ${formatDate(a.end, 'MMM d')}`

const summary = (a: Assignment) => `${a.allocation}% from ${range(a)}${a.onSite ? ', on site' : ''}.`

const linkTo = (a: Pick<Assignment, 'id'>) => `/schedule?assignment=${a.id}`

function findUser(db: DemoDatabase, id: Id) {
  const u = db.users.find((x) => x.id === id)
  if (!u) throw new Error('Unknown person')
  return u
}

function findProject(db: DemoDatabase, id: Id) {
  const p = db.projects.find((x) => x.id === id)
  if (!p) throw new Error('Unknown project')
  return p
}

function audit(db: DemoDatabase, a: Assignment, actorId: Id, action: string, extra: Partial<ActivityEntry> = {}, at = new Date().toISOString()) {
  db.activity.push({ id: newId('a'), entity: 'assignment', entityId: a.id, projectId: a.projectId, actorId, action, at, ...extra })
}

const auditValue = (v: unknown) => (v == null ? null : String(v))

function warningFor(db: DemoDatabase, a: Assignment) {
  const user = findUser(db, a.userId)
  return overbookedWeeks(user, a, db.assignments, db.timeOff)
}

export interface AssignmentResult {
  assignment: Assignment
  /** Weeks the person is now over 100 percent. Empty when the booking fits. */
  overbooked: WeekLoad[]
}

// ---------- Api ----------

/** Check a booking before saving it, for the inline warning on the board and form. */
export async function checkOverbooking(candidate: Pick<Assignment, 'userId' | 'start' | 'end' | 'allocation'> & { id?: Id }): Promise<WeekLoad[]> {
  await latency()
  const db = read()
  const user = findUser(db, candidate.userId)
  return overbookedWeeks(user, candidate, db.assignments, db.timeOff)
}

export async function createAssignment(input: AssignmentInput): Promise<AssignmentResult> {
  await latency()
  const me = requireCurrentUser()
  validateAssignment(input)
  return write((db) => {
    findUser(db, input.userId)
    const project = findProject(db, input.projectId)
    const a: Assignment = {
      id: newId('as'),
      userId: input.userId,
      projectId: input.projectId,
      title: input.title?.trim() || `${project.code} ${input.workType}`,
      workType: input.workType,
      start: input.start,
      end: input.end,
      allocation: Math.round(input.allocation),
      onSite: input.onSite,
      status: 'Planned',
      percentComplete: 0,
      notes: input.notes?.trim() ?? '',
      requestedById: me.id,
      approvedById: me.id,
    }
    db.assignments.push(a)
    audit(db, a, me.id, 'created', { newValue: `${a.title}, ${range(a)}` })
    notify(db, {
      event: 'assignment.booked',
      recipientIds: [a.userId],
      actorId: me.id,
      title: `You are booked on ${a.title}`,
      body: `${me.name} booked you ${summary(a)}`,
      link: linkTo(a),
      projectId: a.projectId,
    })
    return { assignment: { ...a }, overbooked: warningFor(db, a) }
  })
}

export async function updateAssignment(id: Id, patch: AssignmentPatch): Promise<AssignmentResult> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const a = db.assignments.find((x) => x.id === id)
    if (!a) throw new Error('Assignment not found')
    const before = { ...a }
    const next = { ...a, ...patch }
    if (patch.title !== undefined) next.title = patch.title.trim() || before.title
    if (patch.allocation !== undefined) next.allocation = Math.round(patch.allocation)
    validateAssignment(next)
    if (patch.userId) findUser(db, patch.userId)
    if (patch.projectId) findProject(db, patch.projectId)
    Object.assign(a, next)

    const changed = TRACKED.filter((k) => before[k] !== a[k])
    if (!changed.length) return { assignment: { ...a }, overbooked: warningFor(db, a) }
    const at = new Date().toISOString()
    const datesOnly = changed.every((k) => k === 'start' || k === 'end')
    const moved = datesOnly && changed.length === 2 && workingSpan(before) === workingSpan(a)
    for (const field of changed) {
      audit(db, a, me.id, datesOnly ? (moved ? 'moved' : 'resized') : 'updated', { field, oldValue: auditValue(before[field]), newValue: auditValue(a[field]) }, at)
    }

    if (changed.includes('userId')) {
      notify(db, {
        event: 'assignment.removed',
        recipientIds: [before.userId],
        actorId: me.id,
        title: `You are off ${before.title}`,
        body: `${me.name} moved this booking (${range(before)}) to ${findUser(db, a.userId).name}.`,
        link: '/schedule',
        projectId: before.projectId,
      })
      notify(db, {
        event: 'assignment.booked',
        recipientIds: [a.userId],
        actorId: me.id,
        title: `You are booked on ${a.title}`,
        body: `${me.name} booked you ${summary(a)}`,
        link: linkTo(a),
        projectId: a.projectId,
      })
    } else {
      const what = datesOnly ? `now ${range(a)}, was ${range(before)}.` : summary(a)
      notify(db, {
        event: 'assignment.changed',
        recipientIds: [a.userId],
        actorId: me.id,
        title: `${a.title} ${datesOnly ? (moved ? 'moved' : 'dates changed') : 'updated'}`,
        body: `${me.name} changed your booking: ${what}`,
        link: linkTo(a),
        projectId: a.projectId,
      })
    }
    return { assignment: { ...a }, overbooked: warningFor(db, a) }
  })
}

/** Drag a bar: shift the whole booking by whole days. */
export async function moveAssignment(id: Id, days: number): Promise<AssignmentResult> {
  const a = read().assignments.find((x) => x.id === id)
  if (!a) throw new Error('Assignment not found')
  return updateAssignment(id, shiftRange(a, days))
}

/** Drag an edge: change the start or end by whole days. */
export async function resizeAssignment(id: Id, edge: 'start' | 'end', days: number): Promise<AssignmentResult> {
  const a = read().assignments.find((x) => x.id === id)
  if (!a) throw new Error('Assignment not found')
  return updateAssignment(id, resizeRange(a, edge, days))
}

/** Remove a booking. Returns the removed row so the board can offer undo. */
export async function deleteAssignment(id: Id): Promise<Assignment> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const idx = db.assignments.findIndex((x) => x.id === id)
    if (idx === -1) throw new Error('Assignment not found')
    const [a] = db.assignments.splice(idx, 1)
    audit(db, a, me.id, 'deleted', { oldValue: `${a.title}, ${range(a)}` })
    notify(db, {
      event: 'assignment.removed',
      recipientIds: [a.userId],
      actorId: me.id,
      title: `Booking removed: ${a.title}`,
      body: `${me.name} removed your booking for ${range(a)}.`,
      link: '/schedule',
      projectId: a.projectId,
    })
    return a
  })
}

/** Undo a delete: put the same booking back with its id and history. */
export async function restoreAssignment(a: Assignment): Promise<Assignment> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    if (db.assignments.some((x) => x.id === a.id)) return a
    db.assignments.push({ ...a })
    audit(db, a, me.id, 'restored', { newValue: `${a.title}, ${range(a)}` })
    notify(db, {
      event: 'assignment.booked',
      recipientIds: [a.userId],
      actorId: me.id,
      title: `You are booked on ${a.title}`,
      body: `${me.name} put your booking back: ${summary(a)}`,
      link: linkTo(a),
      projectId: a.projectId,
    })
    return { ...a }
  })
}

export interface AssignmentActivity extends ActivityEntry {
  actorName: string
}

/** Audit trail for one booking, newest first. */
export async function getAssignmentActivity(id: Id): Promise<AssignmentActivity[]> {
  await latency()
  const db = read()
  return db.activity
    .filter((e) => e.entity === 'assignment' && e.entityId === id)
    .map((e) => ({ ...e, actorName: db.users.find((u) => u.id === e.actorId)?.name ?? 'Someone' }))
    .reverse()
    .sort((a, b) => b.at.localeCompare(a.at))
}

function workingSpan(a: Pick<Assignment, 'start' | 'end'>) {
  return Math.round((parseISO(a.end).getTime() - parseISO(a.start).getTime()) / 86_400_000)
}
