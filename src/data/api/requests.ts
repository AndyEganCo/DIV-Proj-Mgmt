import { addDays, parseISO } from 'date-fns'
import { formatDate, isoDate, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { Assignment, AssignmentRequest, AssignmentRequestStatus, DemoDatabase, Id, ISODate, Project, User, WorkType } from '../types'
import { WORK_TYPES } from '../types'
import { rankFreePeople, type FreePerson } from './capacity'
import { notify } from './notify'
import { taskTitle } from './scheduleMath'
import { projectRef } from './scheduling'
import { getCurrentUser, requireCurrentUser } from './session'

/**
 * Booking requests. A PM asks for engineering time (project, work type, dates,
 * allocation). A director approves by picking a person, which books the
 * assignment, or declines with a reason.
 */

export const REQUESTS_LINK = '/schedule/requests'

export interface RequestView extends AssignmentRequest {
  project: Pick<Project, 'id' | 'code' | 'name' | 'number' | 'color'>
  requestedBy: Pick<User, 'id' | 'name' | 'avatarColor'>
  decidedBy: Pick<User, 'id' | 'name'> | null
  assignedUser: Pick<User, 'id' | 'name' | 'title' | 'avatarColor'> | null
}

export interface NewRequestInput {
  projectId: Id
  workType: WorkType
  /** Leave both empty to send an unscheduled request */
  start: ISODate | null
  end: ISODate | null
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

export function validateRequest(input: NewRequestInput, today = todayISO()): string | null {
  if (!input.projectId) return 'Pick a project'
  if (!WORK_TYPES.includes(input.workType)) return 'Pick a work type'
  if (!input.start !== !input.end) return 'Pick both dates, or leave both empty to send it unscheduled'
  if (!input.start || !input.end) return validAllocation(input.allocation)
  if (input.end < input.start) return 'End date is before the start date'
  if (input.end < today) return 'These dates are in the past'
  return validAllocation(input.allocation)
}

function validAllocation(allocation: number) {
  return allocation > 0 && allocation <= 100 ? null : 'Allocation must be between 1 and 100 percent'
}

/** "Dec 14 to Dec 18", or "No dates yet" for an unscheduled request */
export function requestSpan(r: { start: ISODate | null; end: ISODate | null }) {
  return r.start && r.end ? `${formatDate(r.start, 'MMM d')} to ${formatDate(r.end, 'MMM d')}` : 'No dates yet'
}
const span = (start: ISODate | null, end: ISODate | null) => requestSpan({ start, end })

export async function createAssignmentRequest(input: NewRequestInput): Promise<RequestView> {
  await latency()
  const me = requireCurrentUser()
  const error = validateRequest(input)
  if (error) throw new Error(error)
  return write((db) => {
    const project = db.projects.find((p) => p.id === input.projectId)
    if (!project) throw new Error('Project not found')
    const request: AssignmentRequest = {
      id: newId('ar'),
      projectId: project.id,
      requestedById: me.id,
      workType: input.workType,
      start: input.start || null,
      end: input.end || null,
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
      body: `${input.allocation}%, ${request.start ? `from ${span(request.start, request.end)}` : 'no dates yet, you pick them'}.${request.notes ? ` ${request.notes}` : ''}`,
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

/** The dates to rank people over: the request's own, or the next two working weeks while it has none */
function rankRange(start: ISODate | null, end: ISODate | null): { start: ISODate; end: ISODate } {
  if (start && end) return { start, end }
  const from = nextMonday(todayISO())
  return { start: from, end: isoDate(addDays(parseISO(from), 11)) }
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
  return rankFreePeople(db, { ...rankRange(r.start, r.end), workType: r.workType, allocation: r.allocation }, people)
}

/** Plain words for what changed, for the PM and the audit log */
export function describeRequestChanges(db: Pick<DemoDatabase, 'projects'>, before: AssignmentRequest, after: AssignmentRequest): string[] {
  const out: string[] = []
  const code = (id: Id) => projectRef(db, id)?.code ?? id
  if (before.projectId !== after.projectId) out.push(`Project ${code(before.projectId)} to ${code(after.projectId)}`)
  if (before.workType !== after.workType) out.push(`Work type ${before.workType} to ${after.workType}`)
  if (before.start !== after.start || before.end !== after.end)
    out.push(before.start ? `Dates ${requestSpan(before)} moved to ${requestSpan(after)}` : `Dates set to ${requestSpan(after)}`)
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
    // The approver can change any detail first. Dates are required to book.
    const before = { ...r }
    const next: AssignmentRequest = { ...r, ...edits, start: edits.start !== undefined ? edits.start || null : r.start, end: edits.end !== undefined ? edits.end || null : r.end }
    if (!next.start || !next.end) throw new Error('Put dates on the request to book it')
    const error = validateRequest({ ...next, notes: next.notes }, '0000-01-01')
    if (error) throw new Error(error)
    if (!projectRef(db, next.projectId)) throw new Error('Project not found')
    const changes = describeRequestChanges(db, before, next)
    Object.assign(r, { projectId: next.projectId, workType: next.workType, start: next.start, end: next.end, allocation: next.allocation, notes: next.notes.trim() })
    r.changes = changes
    const start = next.start
    const end = next.end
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
