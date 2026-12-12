import { formatDate } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { Assignment, DemoDatabase, Id, ISODate, MoveRequest, User } from '../types'
import { bookingRightsFor, canManageBookingsFor, managersOf } from './bookingRights'
import { notify } from './notify'
import { getCurrentUser, requireCurrentUser } from './session'

/**
 * Asking to move a booking. Only managers move work on the team schedule, so
 * the person on a booking (or the project's PM) proposes new dates, and a
 * manager of that person approves as asked, approves with other dates, or
 * declines with a reason.
 */

export const MOVES_LINK = '/schedule/requests?tab=moves'

export interface MoveRequestView extends MoveRequest {
  title: string
  person: Pick<User, 'id' | 'name' | 'avatarColor'>
  requestedBy: Pick<User, 'id' | 'name'>
  decidedBy: Pick<User, 'id' | 'name'> | null
  /** The current user can approve or decline it */
  canDecide: boolean
}

export interface MoveRequestInput {
  start: ISODate
  end: ISODate
  note: string
}

const span = (start: ISODate, end: ISODate) => `${formatDate(start, 'MMM d')} to ${formatDate(end, 'MMM d')}`

export function validateMove(a: Pick<Assignment, 'start' | 'end'>, input: Pick<MoveRequestInput, 'start' | 'end'>): string | null {
  if (!input.start || !input.end) return 'Pick both dates'
  if (input.end < input.start) return 'End date is before the start date'
  if (input.start === a.start && input.end === a.end) return 'These are the dates it already has'
  return null
}

/** The person on the booking and the project's PM can ask to move it */
export function canRequestMove(db: Pick<DemoDatabase, 'projects'>, user: User | null, a: Pick<Assignment, 'userId' | 'projectId'>): boolean {
  if (!user) return false
  return a.userId === user.id || (!!a.projectId && db.projects.some((p) => p.id === a.projectId && p.pmId === user.id))
}

function view(db: DemoDatabase, r: MoveRequest, me: User | null): MoveRequestView {
  const a = db.assignments.find((x) => x.id === r.assignmentId)
  const person = db.users.find((u) => u.id === r.userId)
  const by = db.users.find((u) => u.id === r.requestedById)
  const decided = r.decidedById ? db.users.find((u) => u.id === r.decidedById) : undefined
  return {
    ...r,
    title: a?.title ?? 'Removed booking',
    person: { id: r.userId, name: person?.name ?? 'Unknown', avatarColor: person?.avatarColor ?? '#001E62' },
    requestedBy: { id: r.requestedById, name: by?.name ?? 'Unknown' },
    decidedBy: decided ? { id: decided.id, name: decided.name } : null,
    canDecide: r.status === 'Pending' && !!a && canManageBookingsFor(bookingRightsFor(db, me), r.userId),
  }
}

export async function requestBookingMove(assignmentId: Id, input: MoveRequestInput): Promise<MoveRequestView> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const a = db.assignments.find((x) => x.id === assignmentId)
    if (!a) throw new Error('Assignment not found')
    if (!canRequestMove(db, me, a)) throw new Error('Only the person on this booking or the project PM can ask to move it')
    const error = validateMove(a, input)
    if (error) throw new Error(error)
    if (db.moveRequests.some((r) => r.assignmentId === a.id && r.status === 'Pending'))
      throw new Error('A move for this booking is already waiting on a manager')
    const r: MoveRequest = {
      id: newId('mr'),
      assignmentId: a.id,
      userId: a.userId,
      requestedById: me.id,
      fromStart: a.start,
      fromEnd: a.end,
      start: input.start,
      end: input.end,
      note: input.note.trim(),
      status: 'Pending',
      createdAt: new Date().toISOString(),
    }
    db.moveRequests.push(r)
    notify(db, {
      event: 'request.created',
      recipientIds: managersOf(db, a.userId),
      actorId: me.id,
      title: `${me.name} asked to move ${a.title}`,
      body: `${span(a.start, a.end)} to ${span(r.start, r.end)}.${r.note ? ` ${r.note}` : ''}`,
      link: MOVES_LINK,
      projectId: a.projectId,
    })
    return view(db, r, me)
  })
}

/** Requests the current user sent or can decide. Pending first, oldest first. */
export async function listMoveRequests(): Promise<MoveRequestView[]> {
  await latency()
  const db = read()
  const me = getCurrentUser()
  const rights = bookingRightsFor(db, me)
  return db.moveRequests
    .filter((r) => r.requestedById === me?.id || r.userId === me?.id || canManageBookingsFor(rights, r.userId))
    .sort((a, b) =>
      a.status === 'Pending' && b.status === 'Pending'
        ? a.createdAt.localeCompare(b.createdAt)
        : a.status === 'Pending'
          ? -1
          : b.status === 'Pending'
            ? 1
            : (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt),
    )
    .map((r) => view(db, r, me))
}

function decidable(db: DemoDatabase, id: Id, me: User) {
  const r = db.moveRequests.find((x) => x.id === id)
  if (!r) throw new Error('Request not found')
  if (r.status !== 'Pending') throw new Error(`This request was already ${r.status.toLowerCase()}`)
  if (!canManageBookingsFor(bookingRightsFor(db, me), r.userId)) throw new Error('Only a manager of this person can decide this')
  const a = db.assignments.find((x) => x.id === r.assignmentId)
  if (!a) throw new Error('The booking was removed')
  return { r, a }
}

/** Approve and move the booking. The manager can pick other dates than the ones asked for. */
export async function approveMoveRequest(id: Id, opts: { start?: ISODate; end?: ISODate; note?: string } = {}): Promise<MoveRequestView> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const { r, a } = decidable(db, id, me)
    const start = opts.start || r.start
    const end = opts.end || r.end
    if (end < start) throw new Error('End date is before the start date')
    const changed = start !== r.start || end !== r.end
    const before = { start: a.start, end: a.end }
    a.start = start
    a.end = end
    const at = new Date().toISOString()
    for (const field of ['start', 'end'] as const) {
      if (before[field] !== a[field])
        db.activity.push({
          id: newId('a'),
          entity: 'assignment',
          entityId: a.id,
          projectId: a.projectId,
          actorId: me.id,
          action: 'moved',
          field,
          oldValue: before[field],
          newValue: a[field],
          at,
        })
    }
    r.status = 'Approved'
    r.decidedById = me.id
    r.decidedAt = at
    r.decisionNote = (opts.note ?? '').trim()
    if (changed) r.decisionNote = [`Moved to ${span(start, end)} instead`, r.decisionNote].filter(Boolean).join('. ')
    notify(db, {
      event: 'request.approved',
      recipientIds: [...new Set([r.requestedById, a.userId])],
      actorId: me.id,
      title: `${a.title} moved${changed ? ', with other dates' : ''}`,
      body: `${me.name} moved it to ${span(start, end)}, was ${span(before.start, before.end)}.${opts.note?.trim() ? ` ${opts.note.trim()}` : ''}`,
      link: `/schedule?assignment=${a.id}`,
      projectId: a.projectId,
    })
    return view(db, r, me)
  })
}

export async function declineMoveRequest(id: Id, reason: string): Promise<MoveRequestView> {
  await latency()
  const me = requireCurrentUser()
  if (!reason.trim()) throw new Error('Add a reason so they know what to do next')
  return write((db) => {
    const { r, a } = decidable(db, id, me)
    r.status = 'Declined'
    r.decidedById = me.id
    r.decidedAt = new Date().toISOString()
    r.decisionNote = reason.trim()
    notify(db, {
      event: 'request.declined',
      recipientIds: [r.requestedById],
      actorId: me.id,
      title: `${me.name} kept ${a.title} where it is`,
      body: reason.trim(),
      link: MOVES_LINK,
      projectId: a.projectId,
    })
    return view(db, r, me)
  })
}
