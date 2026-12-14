import { addDays, parseISO } from 'date-fns'
import { formatDate, isoDate, shiftISO, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { Assignment, AssignmentRequest, AssignmentRequestStatus, DemoDatabase, Id, ISODate, Project, User, WorkType } from '../types'
import { WORK_TYPES } from '../types'
import { rankFreePeople, type FreePerson } from './capacity'
import { notify } from './notify'
import { endAfterWorkdays, isWorkday, nextWorkday, taskTitle } from './scheduleMath'
import { projectRef, workingDaysIn } from './scheduling'
import { getCurrentUser, requireCurrentUser } from './session'

/**
 * Booking requests. A PM asks for engineering time (project, work type, how many
 * working days, when it is due, allocation). A director approves by picking a
 * person and the dates, which books the assignment, or declines with a reason.
 */

export const REQUESTS_LINK = '/schedule/requests'

export interface RequestView extends AssignmentRequest {
  /** Filled for every request, worked out from the old dates on older ones */
  dueBy: ISODate | null
  daysNeeded: number | null
  project: Pick<Project, 'id' | 'code' | 'name' | 'number' | 'color'>
  requestedBy: Pick<User, 'id' | 'name' | 'avatarColor'>
  decidedBy: Pick<User, 'id' | 'name'> | null
  assignedUser: Pick<User, 'id' | 'name' | 'title' | 'avatarColor'> | null
}

export interface NewRequestInput {
  projectId: Id
  workType: WorkType
  /** When the work must be finished. Optional. */
  dueBy: ISODate | null
  /** Expected working days */
  daysNeeded: number
  allocation: number
  notes: string
}

/** What an approver can change before approving */
export type RequestChanges = Partial<Pick<AssignmentRequest, 'projectId' | 'workType' | 'start' | 'end' | 'allocation' | 'notes'>>

/** Directors of engineering and admins approve requests. */
export function canApproveRequests(user: Pick<User, 'title' | 'appRole'> | null): boolean {
  return !!user && (user.appRole === 'admin' || /director/i.test(user.title))
}

/** Who hears about a new request: directors. Admins can approve but are not paged. */
function approvers(db: DemoDatabase) {
  return db.users.filter((u) => /director/i.test(u.title)).map((u) => u.id)
}

function view(db: DemoDatabase, r: AssignmentRequest): RequestView {
  const p = projectRef(db, r.projectId) ?? { id: r.projectId, code: 'Project', name: 'Project', number: '', color: '#141A55' }
  const by = db.users.find((u) => u.id === r.requestedById)
  const decided = r.decidedById ? db.users.find((u) => u.id === r.decidedById) : undefined
  const booked = r.assignedUserId ? db.users.find((u) => u.id === r.assignedUserId) : undefined
  return {
    ...r,
    ...requestAsk(r),
    project: { id: p.id, code: p.code, name: p.name, number: p.number, color: p.color },
    requestedBy: { id: r.requestedById, name: by?.name ?? 'Unknown', avatarColor: by?.avatarColor ?? '#001E62' },
    decidedBy: decided ? { id: decided.id, name: decided.name } : null,
    assignedUser: booked ? { id: booked.id, name: booked.name, title: booked.title, avatarColor: booked.avatarColor } : null,
  }
}

/** Pending first, oldest first, so the longest wait is on top. Then decided, newest first. */
export async function listAssignmentRequests(filter: { status?: AssignmentRequestStatus; mine?: boolean } = {}): Promise<RequestView[]> {
  await latency()
  const db = read()
  const me = getCurrentUser()
  return db.assignmentRequests
    .filter((r) => (!filter.status || r.status === filter.status) && (!filter.mine || r.requestedById === me?.id))
    .sort((a, b) =>
      a.status === 'Pending' && b.status === 'Pending'
        ? a.createdAt.localeCompare(b.createdAt)
        : a.status === 'Pending'
          ? -1
          : b.status === 'Pending'
            ? 1
            : (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt),
    )
    .map((r) => view(db, r))
}

export async function countPendingRequests(): Promise<number> {
  await latency()
  return read().assignmentRequests.filter((r) => r.status === 'Pending').length
}

export const MAX_DAYS_NEEDED = 120

export function validateRequest(input: NewRequestInput, today = todayISO()): string | null {
  if (!input.projectId) return 'Pick a project'
  if (!WORK_TYPES.includes(input.workType)) return 'Pick a work type'
  if (!Number.isInteger(input.daysNeeded) || input.daysNeeded < 1 || input.daysNeeded > MAX_DAYS_NEEDED)
    return `Days needed must be a whole number from 1 to ${MAX_DAYS_NEEDED}`
  if (input.dueBy && input.dueBy < today) return 'The due date is in the past'
  return validAllocation(input.allocation)
}

function validAllocation(allocation: number) {
  return allocation > 0 && allocation <= 100 ? null : 'Allocation must be between 1 and 100 percent'
}

/**
 * What the PM asked for: due date and working days. Older requests carried a start
 * and end instead, so read those as due on the end date, for the days between.
 */
export function requestAsk(r: Pick<AssignmentRequest, 'start' | 'end' | 'dueBy' | 'daysNeeded'>): { dueBy: ISODate | null; daysNeeded: number | null } {
  const old = r.dueBy === undefined && r.daysNeeded === undefined && r.start && r.end
  return {
    dueBy: r.dueBy ?? (old ? r.end : null),
    daysNeeded: r.daysNeeded ?? (old ? workingDaysIn({ start: r.start!, end: r.end! }) : null),
  }
}

/** "5 days, due Dec 18", "5 days, no due date" */
export function requestAskText(r: Pick<AssignmentRequest, 'start' | 'end' | 'dueBy' | 'daysNeeded'>) {
  const { dueBy, daysNeeded } = requestAsk(r)
  const days = daysNeeded ? `${daysNeeded} ${daysNeeded === 1 ? 'day' : 'days'}` : 'Days not set'
  return `${days}, ${dueBy ? `due ${formatDate(dueBy, 'MMM d')}` : 'no due date'}`
}

/** "Dec 14 to Dec 18", or "No dates yet" before it is booked */
export function requestSpan(r: { start: ISODate | null; end: ISODate | null }) {
  return r.start && r.end ? `${formatDate(r.start, 'MMM d')} to ${formatDate(r.end, 'MMM d')}` : 'No dates yet'
}
const span = (start: ISODate | null, end: ISODate | null) => requestSpan({ start, end })

function lastWorkdayOnOrBefore(day: ISODate) {
  let d = day
  while (!isWorkday(d)) d = shiftISO(d, -1)
  return d
}
function workdaysBefore(end: ISODate, days: number) {
  let d = end
  let left = Math.max(1, Math.round(days)) - 1
  while (left > 0) {
    d = shiftISO(d, -1)
    if (isWorkday(d)) left--
  }
  return d
}

/**
 * Dates the approver starts from. Dates already on the request win. Otherwise the
 * work ends on the due date (last weekday on or before it) and starts far enough
 * back to fit the days needed. When that start is already past, it starts on the next
 * working day and runs late (late: true). No due date: starts next Monday.
 */
export function suggestRequestDates(
  r: Pick<AssignmentRequest, 'start' | 'end' | 'dueBy' | 'daysNeeded'>,
  today = todayISO(),
): { start: ISODate; end: ISODate; late: boolean } {
  const { dueBy, daysNeeded } = requestAsk(r)
  if (r.start && r.end) return { start: r.start, end: r.end, late: !!dueBy && r.end > dueBy }
  const days = daysNeeded ?? 5
  if (dueBy) {
    const end = lastWorkdayOnOrBefore(dueBy)
    const start = workdaysBefore(end, days)
    const first = nextWorkday(shiftISO(today, 1))
    if (start >= first) return { start, end, late: false }
    const lateEnd = endAfterWorkdays(first, days)
    return { start: first, end: lateEnd, late: lateEnd > dueBy }
  }
  const start = nextMonday(today)
  return { start, end: endAfterWorkdays(start, days), late: false }
}

export async function createAssignmentRequest(input: NewRequestInput): Promise<RequestView> {
  await latency()
  const me = requireCurrentUser()
  const error = validateRequest(input)
  if (error) throw new Error(error)
  return write((db) => {
    const project = projectRef(db, input.projectId)
    if (!project) throw new Error('Project not found')
    const request: AssignmentRequest = {
      id: newId('ar'),
      projectId: project.id,
      requestedById: me.id,
      workType: input.workType,
      start: null,
      end: null,
      dueBy: input.dueBy || null,
      daysNeeded: input.daysNeeded,
      allocation: input.allocation,
      notes: input.notes.trim(),
      status: 'Pending',
      createdAt: new Date().toISOString(),
    }
    db.assignmentRequests.push(request)
    notify(db, {
      event: 'request.created',
      recipientIds: approvers(db),
      actorId: me.id,
      title: `${me.name} requested ${input.workType} for ${project.code}`,
      body: `${requestAskText(request)}, at ${input.allocation}%. You pick the dates.${request.notes ? ` ${request.notes}` : ''}`,
      link: REQUESTS_LINK,
      projectId: project.id,
    })
    return view(db, request)
  })
}

function pendingRequest(db: DemoDatabase, id: Id) {
  const r = db.assignmentRequests.find((x) => x.id === id)
  if (!r) throw new Error('Request not found')
  if (r.status !== 'Pending') throw new Error(`This request was already ${r.status.toLowerCase()}`)
  return r
}

function requireApprover() {
  const me = requireCurrentUser()
  if (!canApproveRequests(me)) throw new Error('Only a director can approve or decline requests')
  return me
}

function nextMonday(day: ISODate) {
  const d = parseISO(day)
  return isoDate(addDays(d, ((8 - d.getDay()) % 7) || 7))
}

/**
 * People who could take a request, ranked by room over its dates. Pass the
 * approver's edits to rank over the dates, work type and allocation they are
 * about to approve.
 */
export async function getRequestCandidates(id: Id, edits: RequestChanges = {}): Promise<FreePerson[]> {
  await latency()
  const db = read()
  const base = db.assignmentRequests.find((x) => x.id === id)
  if (!base) return []
  const r = { ...base, ...edits }
  const ids = new Set(db.assignments.map((a) => a.userId))
  const people = db.users.filter((u) => ids.has(u.id) || u.skills.includes(r.workType)).sort((a, b) => a.name.localeCompare(b.name))
  const { start, end } = suggestRequestDates(r)
  return rankFreePeople(db, { start, end, workType: r.workType, allocation: r.allocation }, people)
}

/** Plain words for what changed, for the PM and the audit log */
export function describeRequestChanges(db: Pick<DemoDatabase, 'projects'>, before: AssignmentRequest, after: AssignmentRequest): string[] {
  const out: string[] = []
  const code = (id: Id) => projectRef(db, id)?.code ?? id
  if (before.projectId !== after.projectId) out.push(`Project ${code(before.projectId)} to ${code(after.projectId)}`)
  if (before.workType !== after.workType) out.push(`Work type ${before.workType} to ${after.workType}`)
  if (before.start !== after.start || before.end !== after.end) {
    const due = requestAsk(before).dueBy
    const late = due && after.end && after.end > due ? `, after the ${formatDate(due, 'MMM d')} due date` : ''
    out.push((before.start ? `Dates ${requestSpan(before)} moved to ${requestSpan(after)}` : `Dates set to ${requestSpan(after)}`) + late)
  }
  if (before.allocation !== after.allocation) out.push(`Allocation ${before.allocation}% to ${after.allocation}%`)
  if (before.notes.trim() !== after.notes.trim()) out.push('Notes updated')
  return out
}

/** Approve by booking a person. Creates the assignment and tells the engineer and the PM. */
export async function approveAssignmentRequest(
  id: Id,
  userId: Id,
  note = '',
  edits: RequestChanges = {},
): Promise<{ request: RequestView; assignment: Assignment }> {
  await latency()
  const me = requireApprover()
  return write((db) => {
    const r = pendingRequest(db, id)
    const person = db.users.find((u) => u.id === userId)
    if (!person) throw new Error('Pick a person to book')
    // The approver can change any detail first. With no dates given, it books the suggested ones.
    const before = { ...r }
    const suggested = suggestRequestDates(r)
    const next: AssignmentRequest = {
      ...r,
      ...edits,
      start: (edits.start !== undefined ? edits.start : r.start) || suggested.start,
      end: (edits.end !== undefined ? edits.end : r.end) || suggested.end,
    }
    if (!next.projectId) throw new Error('Pick a project')
    if (!WORK_TYPES.includes(next.workType)) throw new Error('Pick a work type')
    if (next.end! < next.start!) throw new Error('End date is before the start date')
    const error = validAllocation(next.allocation)
    if (error) throw new Error(error)
    if (!projectRef(db, next.projectId)) throw new Error('Project not found')
    const changes = describeRequestChanges(db, before, next)
    Object.assign(r, { projectId: next.projectId, workType: next.workType, start: next.start, end: next.end, allocation: next.allocation, notes: next.notes.trim() })
    r.changes = changes
    const start = next.start!
    const end = next.end!
    const project = projectRef(db, r.projectId)!
    const today = todayISO()
    const at = new Date().toISOString()
    const assignment: Assignment = {
      id: newId('as'),
      userId: person.id,
      projectId: project.id,
      title: taskTitle(project, r.workType),
      workType: r.workType,
      start,
      end,
      allocation: r.allocation,
      onSite: ['On Site', 'Site Visit', 'Commissioning', 'Punch List'].includes(r.workType),
      status: start <= today ? 'In Progress' : 'Planned',
      percentComplete: 0,
      notes: r.notes,
      requestedById: r.requestedById,
      approvedById: me.id,
    }
    db.assignments.push(assignment)
    r.status = 'Approved'
    r.decidedById = me.id
    r.decidedAt = at
    r.assignedUserId = person.id
    r.assignmentId = assignment.id
    r.decisionNote = note.trim()
    db.activity.push(
      { id: newId('act'), entity: 'assignment', entityId: assignment.id, projectId: project.id, actorId: me.id, action: 'created', at },
      {
        id: newId('act'),
        entity: 'assignment',
        entityId: assignment.id,
        projectId: project.id,
        actorId: me.id,
        action: 'updated',
        field: 'request',
        oldValue: 'Pending',
        newValue: `Approved ${r.id}`,
        at,
      },
      ...changes.map((c) => ({
        id: newId('act'),
        entity: 'assignment' as const,
        entityId: assignment.id,
        projectId: project.id,
        actorId: me.id,
        action: 'updated',
        field: 'request change',
        oldValue: null,
        newValue: c,
        at,
      })),
    )
    const when = `${r.allocation}% from ${span(start, end)}${assignment.onSite ? ', on site' : ''}.`
    notify(db, {
      event: 'assignment.booked',
      recipientIds: [person.id],
      actorId: me.id,
      title: `You are booked on ${assignment.title}`,
      body: `${when}${note.trim() ? ` ${note.trim()}` : ''}`,
      link: '/schedule',
      projectId: project.id,
    })
    notify(db, {
      event: 'request.approved',
      recipientIds: [r.requestedById],
      actorId: me.id,
      title: `${person.name} booked for ${project.code} ${r.workType}${changes.length ? ', with changes' : ''}`,
      body: `${me.name} approved your request${changes.length ? ` with changes: ${changes.join('. ')}` : ''}. ${when}`,
      link: REQUESTS_LINK,
      projectId: project.id,
    })
    return { request: view(db, r), assignment }
  })
}

export async function declineAssignmentRequest(id: Id, reason: string): Promise<RequestView> {
  await latency()
  const me = requireApprover()
  if (!reason.trim()) throw new Error('Add a reason so the PM knows what to do next')
  return write((db) => {
    const r = pendingRequest(db, id)
    const project = projectRef(db, r.projectId) ?? { id: r.projectId, code: 'the project' }
    r.status = 'Declined'
    r.decidedById = me.id
    r.decidedAt = new Date().toISOString()
    r.decisionNote = reason.trim()
    notify(db, {
      event: 'request.declined',
      recipientIds: [r.requestedById],
      actorId: me.id,
      title: `${me.name} declined ${r.workType} for ${project.code}`,
      body: reason.trim(),
      link: REQUESTS_LINK,
      projectId: project.id,
    })
    return view(db, r)
  })
}
