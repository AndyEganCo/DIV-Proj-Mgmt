import { addDays, isWeekend, parseISO } from 'date-fns'
import { formatDate, isoDate } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { ActivityEntry, Assignment, DemoDatabase, Id, ISODate, ProjectRole, TimeOff, User, WorkType } from '../types'
import { MANAGERS_ONLY, bookingRightsFor, canManageBookingsFor, requireBookingRights } from './bookingRights'
import { notify } from './notify'
import { memberSpan, saysNoTravel, SPRINT_DAYS, taskTitle } from './scheduleMath'
import { computeWeekLoad, projectRef, weeksBetween, type DateRange, type WeekLoad } from './scheduling'
import { requireCurrentUser } from './session'

/**
 * Editing the team schedule: book, move, resize and remove assignments.
 * Every change is audited and the booked person hears about it.
 */

export interface AssignmentInput {
  userId: Id
  /** null for internal work: training, bid support */
  projectId: Id | null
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

/** What the person on a booking may change without a manager: their own progress */
const SELF_FIELDS = new Set<string>(['percentComplete', 'status'])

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

function findProject(db: DemoDatabase, id: Id | null) {
  if (id === null) return null
  const p = projectRef(db, id)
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

/** Shared with bookingTools.ts (split, insert, paste), so every booking change audits and notifies the same way */
export const assignmentInternals = { audit, warningFor, findUser, findProject, range, summary, linkTo }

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
    requireBookingRights(db, me, [input.userId])
    const project = findProject(db, input.projectId)
    // Typing "No Travel" in the name makes it a No travel entry
    const noTravel = input.workType === 'No Travel' || saysNoTravel(input.title)
    const a: Assignment = {
      id: newId('as'),
      userId: input.userId,
      projectId: input.projectId,
      title: input.title?.trim() || taskTitle(project, input.workType),
      workType: noTravel ? 'No Travel' : input.workType,
      start: input.start,
      end: input.end,
      allocation: Math.round(input.allocation),
      onSite: noTravel ? false : input.onSite,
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
    const rights = bookingRightsFor(db, me)
    const ownProgress = a.userId === me.id && Object.keys(patch).every((k) => SELF_FIELDS.has(k))
    if (!ownProgress && !(canManageBookingsFor(rights, a.userId) && (!patch.userId || canManageBookingsFor(rights, patch.userId)))) throw new Error(MANAGERS_ONLY)
    const before = { ...a }
    const next = { ...a, ...patch }
    if (patch.title !== undefined) next.title = patch.title.trim() || before.title
    if (patch.title !== undefined && patch.workType === undefined && saysNoTravel(next.title)) next.workType = 'No Travel'
    if (next.workType === 'No Travel') next.onSite = false
    if (patch.allocation !== undefined) next.allocation = Math.round(patch.allocation)
    validateAssignment(next)
    if (patch.userId) findUser(db, patch.userId)
    if (patch.projectId !== undefined) findProject(db, patch.projectId)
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
    requireBookingRights(db, me, [db.assignments[idx].userId])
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
    requireBookingRights(db, me, [a.userId])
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

/** "(2 of 3)" becomes "(3 of 3)"; a finished epic or plain title stays as it is. */
export function nextEpicTitle(title: string): string {
  const m = title.match(/\((\d+) of (\d+)\)/)
  if (!m) return title
  const n = Number(m[1])
  const total = Number(m[2])
  if (n >= total) return title
  const next = `(${n + 1} of ${total})${n + 1 === total && !/deliverable/i.test(title) ? ' deliverable' : ''}`
  return title.replace(m[0], next)
}

/**
 * Copy work into the next sprint: standing support, epics that run another
 * two weeks, recurring training. Copies start as Planned at 0 percent, keep
 * the person, project and allocation, and count epics up: "(2 of 3)" to "(3 of 3)".
 */
export async function copyAssignmentsForward(ids: Id[], days = SPRINT_DAYS): Promise<AssignmentResult[]> {
  await latency()
  const me = requireCurrentUser()
  if (!ids.length) throw new Error('Pick at least one booking to copy')
  return write((db) => {
    const made: Assignment[] = []
    for (const id of ids) {
      const src = db.assignments.find((x) => x.id === id)
      if (!src) throw new Error('Assignment not found')
      requireBookingRights(db, me, [src.userId])
      const a: Assignment = {
        ...src,
        id: newId('as'),
        ...shiftRange(src, days),
        title: nextEpicTitle(src.title),
        status: 'Planned',
        percentComplete: 0,
        requestedById: me.id,
        approvedById: me.id,
      }
      db.assignments.push(a)
      audit(db, a, me.id, 'created', { newValue: `${a.title}, ${range(a)}, copied forward` })
      made.push(a)
    }
    const byPerson = new Map<Id, Assignment[]>()
    for (const a of made) byPerson.set(a.userId, [...(byPerson.get(a.userId) ?? []), a])
    for (const [userId, list] of byPerson) {
      notify(db, {
        event: 'assignment.booked',
        recipientIds: [userId],
        actorId: me.id,
        title: list.length === 1 ? `You are booked on ${list[0].title}` : `${list.length} bookings copied into your next sprint`,
        body: `${me.name} carried your work forward: ${list.map((a) => `${a.title} (${range(a)})`).join('; ')}.`,
        link: linkTo(list[0]),
        projectId: list[0].projectId,
      })
    }
    return made.map((a) => ({ assignment: { ...a }, overbooked: warningFor(db, a) }))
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

/**
 * Change when someone is expected on a project in a role (the Teams view):
 * a PM's handoff to closeout, an onsite lead's arrival, an installer's last day.
 */
export async function updateMemberDates(projectId: Id, userId: Id, role: ProjectRole, dates: { start: ISODate; end: ISODate }) {
  await latency()
  const me = requireCurrentUser()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dates.start) || !/^\d{4}-\d{2}-\d{2}$/.test(dates.end)) throw new Error('Pick a start and end date')
  if (dates.end < dates.start) throw new Error('End date is before the start date')
  return write((db) => {
    const m = db.projectMembers.find((x) => x.projectId === projectId && x.userId === userId && x.role === role)
    const project = db.projects.find((p) => p.id === projectId)
    if (!m || !project) throw new Error('That person is not on this project')
    const before = memberSpan(project, m)
    m.start = dates.start
    m.end = dates.end
    const at = new Date().toISOString()
    for (const field of ['start', 'end'] as const) {
      if (before[field] === dates[field]) continue
      db.activity.push({ id: newId('a'), entity: 'assignment', entityId: `${projectId}:${userId}:${role}`, projectId, actorId: me.id, action: 'updated', field, oldValue: before[field], newValue: dates[field], at })
    }
    notify(db, {
      event: 'assignment.changed',
      recipientIds: [userId],
      actorId: me.id,
      title: `${project.code} dates changed`,
      body: `${me.name} now expects you on ${project.name} from ${formatDate(dates.start, 'MMM d')} to ${formatDate(dates.end, 'MMM d')}.`,
      link: `/schedule/teams`,
      projectId,
    })
    return { ...m }
  })
}
