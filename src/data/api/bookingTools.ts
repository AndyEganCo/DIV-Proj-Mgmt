import { addBusinessDays, addDays, differenceInCalendarDays, parseISO, subBusinessDays } from 'date-fns'
import { isoDate } from '@/lib/dates'
import { latency, newId, write } from '../store'
import type { Assignment, Id, ISODate } from '../types'
import { assignmentInternals, validateAssignment, type AssignmentInput } from './assignments'
import { requireBookingRights } from './bookingRights'
import { nextWorkday, taskTitle } from './scheduleMath'
import { notify } from './notify'
import { workingDaysIn, type DateRange, type WeekLoad } from './scheduling'
import { requireCurrentUser } from './session'

/**
 * Board tools on top of plain booking edits: split a task at a day, insert a
 * task and push later work out, and the ranges paste and duplicate use.
 * Same rights as any booking change: only someone who manages the person.
 */

const { audit, warningFor, findUser, findProject, range, linkTo } = assignmentInternals

// ---------- Pure helpers (exported for tests and the board) ----------

/**
 * Where a split at this day cuts a booking. The second piece starts on the
 * day (or the Monday after a weekend); the first ends the working day
 * before. Null when the day is not inside the booking after its first day.
 */
export function splitRanges(a: DateRange, day: ISODate): { first: DateRange; second: DateRange } | null {
  const at = nextWorkday(day)
  if (at <= a.start || at > a.end) return null
  const prev = isoDate(subBusinessDays(parseISO(at), 1))
  const firstEnd = prev >= a.start ? prev : isoDate(addDays(parseISO(at), -1))
  return { first: { start: a.start, end: firstEnd }, second: { start: at, end: a.end } }
}

/** The same length of work as src, in working days, starting on this day (or the Monday after) */
export function placeLike(src: DateRange, start: ISODate): DateRange {
  const workdays = workingDaysIn(src)
  if (!workdays) {
    // A weekend only booking keeps its calendar length
    const span = differenceInCalendarDays(parseISO(src.end), parseISO(src.start))
    return { start, end: isoDate(addDays(parseISO(start), span)) }
  }
  const s = nextWorkday(start)
  return { start: s, end: isoDate(addBusinessDays(parseISO(s), workdays - 1)) }
}

/** A copy that runs right after the original: next working day, same length */
export function duplicateRange(src: DateRange): DateRange {
  return placeLike(src, isoDate(addBusinessDays(parseISO(src.end), 1)))
}

/** Push a booking later by whole working days, keeping its length in working days */
export function pushRange(r: DateRange, workdays: number): DateRange {
  if (!workdays) return { ...r }
  return { start: isoDate(addBusinessDays(parseISO(r.start), workdays)), end: isoDate(addBusinessDays(parseISO(r.end), workdays)) }
}

/** How an inserted task makes room: push the rest of the split task, push all later work, or move nothing */
export type InsertPush = 'rest' | 'later' | 'none'

export interface InsertPlan {
  /** The booking the task goes into. It is split at the new task's start. */
  splitId?: Id | null
  push: InsertPush
}

type Dated = Pick<Assignment, 'id' | 'userId' | 'start' | 'end'>

/**
 * Which bookings an insert moves, before anything is saved. Used by the
 * sheet to say "Moves 3 bookings by 5 working days" and by insertAssignment.
 */
export function insertEffect(
  assignments: Dated[],
  userId: Id,
  at: ISODate,
  plan: InsertPlan,
): { split: Dated | null; pushed: Dated[] } {
  const target = plan.splitId ? assignments.find((a) => a.id === plan.splitId && a.userId === userId) : undefined
  const split = plan.push !== 'none' && target && splitRanges(target, at) ? target : null
  if (plan.push !== 'later') return { split, pushed: [] }
  const start = nextWorkday(at)
  const pushed = assignments.filter((a) => a.userId === userId && a.id !== split?.id && a.start >= start)
  return { split, pushed }
}

/**
 * The person's bookings as they will be after an insert (split piece cut,
 * later work pushed), so the form's over booking check does not count work
 * that moves out of the way.
 */
export function previewInsert<T extends Dated>(assignments: T[], input: Pick<AssignmentInput, 'userId' | 'start' | 'end'>, plan: InsertPlan): T[] {
  const { split, pushed } = insertEffect(assignments, input.userId, input.start, plan)
  const shift = Math.max(1, workingDaysIn(input))
  const moved = new Set(pushed.map((a) => a.id))
  return assignments.flatMap((a) => {
    if (moved.has(a.id)) return [{ ...a, ...pushRange(a, shift) }]
    if (a.id !== split?.id) return [a]
    const cut = splitRanges(a, input.start)!
    return [{ ...a, ...cut.first }, { ...a, id: `${a.id}:rest`, ...pushRange(cut.second, shift) }]
  })
}

// ---------- Api ----------

export interface BookingChange {
  /** New bookings this change made */
  created: Assignment[]
  /** Bookings it changed, as they are now */
  updated: Assignment[]
  /** The same bookings as they were, for undo */
  before: Assignment[]
  /** Weeks the main booking now over books the person */
  overbooked: WeekLoad[]
}

const pieceOf = (src: Assignment, r: DateRange, actorId: Id): Assignment => ({
  ...src,
  id: newId('as'),
  ...r,
  status: src.status === 'Complete' ? 'Complete' : 'Planned',
  percentComplete: src.status === 'Complete' ? 100 : 0,
  requestedById: actorId,
  approvedById: actorId,
})

/**
 * Cut a booking in two at a day: the first piece keeps its id, progress and
 * history, the second is a new booking from that day to the old end.
 */
export async function splitAssignment(id: Id, day: ISODate): Promise<BookingChange> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const a = db.assignments.find((x) => x.id === id)
    if (!a) throw new Error('Assignment not found')
    requireBookingRights(db, me, [a.userId])
    const cut = splitRanges(a, day)
    if (!cut) throw new Error('Pick a day after the first day of the booking')
    const before = { ...a }
    const at = new Date().toISOString()
    a.end = cut.first.end
    const second = pieceOf(before, cut.second, me.id)
    db.assignments.push(second)
    audit(db, a, me.id, 'resized', { field: 'end', oldValue: before.end, newValue: a.end }, at)
    audit(db, second, me.id, 'created', { newValue: `${second.title}, ${range(second)}, split from ${range(before)}` }, at)
    notify(db, {
      event: 'assignment.changed',
      recipientIds: [a.userId],
      actorId: me.id,
      title: `${a.title} split in two`,
      body: `${me.name} split your booking: ${range(a)} and ${range(second)}.`,
      link: linkTo(a),
      projectId: a.projectId,
    })
    return { created: [{ ...second }], updated: [{ ...a }], before: [before], overbooked: [] }
  })
}

/**
 * Book a task in the middle of someone's work. With a booking to split, the
 * task goes in at its start day and the rest of that booking moves after it.
 * push 'later' also moves every booking of theirs that starts on or after
 * that day, by the new task's length in working days.
 */
export async function insertAssignment(input: AssignmentInput, plan: InsertPlan): Promise<BookingChange> {
  await latency()
  const me = requireCurrentUser()
  validateAssignment(input)
  return write((db) => {
    findUser(db, input.userId)
    requireBookingRights(db, me, [input.userId])
    const project = findProject(db, input.projectId)
    const at = new Date().toISOString()
    const shift = Math.max(1, workingDaysIn(input))
    const { split, pushed } = insertEffect(db.assignments, input.userId, input.start, plan)
    const before: Assignment[] = []
    const updated: Assignment[] = []
    const created: Assignment[] = []

    // Every booking that moves is the booked person's, so the rights check above covers them
    for (const p of pushed) {
      const a = db.assignments.find((x) => x.id === p.id)!
      before.push({ ...a })
      const next = pushRange(a, shift)
      for (const field of ['start', 'end'] as const) audit(db, a, me.id, 'moved', { field, oldValue: a[field], newValue: next[field] }, at)
      Object.assign(a, next)
      updated.push(a)
    }
    if (split) {
      const a = db.assignments.find((x) => x.id === split.id)!
      const cut = splitRanges(a, input.start)!
      before.push({ ...a })
      const rest = pieceOf(a, pushRange(cut.second, shift), me.id)
      audit(db, a, me.id, 'resized', { field: 'end', oldValue: a.end, newValue: cut.first.end }, at)
      a.end = cut.first.end
      updated.push(a)
      db.assignments.push(rest)
      audit(db, rest, me.id, 'created', { newValue: `${rest.title}, ${range(rest)}, rest of the split booking` }, at)
      created.push(rest)
    }

    const task: Assignment = {
      id: newId('as'),
      userId: input.userId,
      projectId: input.projectId,
      title: input.title?.trim() || taskTitle(project, input.workType),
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
    db.assignments.push(task)
    audit(db, task, me.id, 'created', { newValue: `${task.title}, ${range(task)}, inserted` }, at)
    created.unshift(task)

    const days = `${shift} working ${shift === 1 ? 'day' : 'days'}`
    const later = pushed.length ? `${pushed.length} later ${pushed.length === 1 ? 'booking' : 'bookings'}` : ''
    const tail = split
      ? ` The rest of the split booking${later ? ` and ${later}` : ''} moved ${days} later.`
      : later
        ? ` ${later.charAt(0).toUpperCase()}${later.slice(1)} moved ${days} later.`
        : ''
    notify(db, {
      event: 'assignment.booked',
      recipientIds: [task.userId],
      actorId: me.id,
      title: `You are booked on ${task.title}`,
      body: `${me.name} put this in your schedule for ${range(task)}.${tail}`,
      link: linkTo(task),
      projectId: task.projectId,
    })
    return {
      created: created.map((a) => ({ ...a })),
      updated: updated.map((a) => ({ ...a })),
      before,
      overbooked: warningFor(db, task),
    }
  })
}

/** Put a split or insert back: remove what it made, return the rest to how it was */
export async function undoBookingChange(change: Pick<BookingChange, 'created' | 'before'>): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    requireBookingRights(db, me, [...new Set([...change.created, ...change.before].map((a) => a.userId))])
    const at = new Date().toISOString()
    const made = new Set(change.created.map((a) => a.id))
    for (const a of db.assignments.filter((x) => made.has(x.id))) audit(db, a, me.id, 'deleted', { oldValue: `${a.title}, ${range(a)}, undone` }, at)
    db.assignments = db.assignments.filter((x) => !made.has(x.id))
    for (const b of change.before) {
      const a = db.assignments.find((x) => x.id === b.id)
      if (!a) continue
      for (const field of ['start', 'end'] as const) {
        if (a[field] !== b[field]) audit(db, a, me.id, 'updated', { field, oldValue: a[field], newValue: b[field] }, at)
      }
      Object.assign(a, { start: b.start, end: b.end })
    }
  })
}

/**
 * Redo a split or insert after an undo: the bookings it made come back with the
 * same ids, and the ones it changed get its dates again.
 */
export async function redoBookingChange(change: Pick<BookingChange, 'created' | 'updated'>): Promise<void> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    requireBookingRights(db, me, [...new Set([...change.created, ...change.updated].map((a) => a.userId))])
    const at = new Date().toISOString()
    for (const u of change.updated) {
      const a = db.assignments.find((x) => x.id === u.id)
      if (!a) throw new Error(`${u.title} is no longer on the schedule`)
      for (const field of ['start', 'end'] as const) {
        if (a[field] !== u[field]) audit(db, a, me.id, 'updated', { field, oldValue: a[field], newValue: u[field] }, at)
      }
      Object.assign(a, { start: u.start, end: u.end })
    }
    for (const c of change.created) {
      if (db.assignments.some((x) => x.id === c.id)) continue
      db.assignments.push({ ...c })
      audit(db, c, me.id, 'restored', { newValue: `${c.title}, ${range(c)}` }, at)
    }
  })
}
