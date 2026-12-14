import { shiftISO, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { ActivityEntry, DemoDatabase, Id, ISODate, Issue, ProjectRole, ProjectStage, Sprint, TimeOff, User, ViewRole } from '../types'
import { bookingRightsFor, canManageBookingsFor, isScheduleManager } from './bookingRights'
import { FIELD_LABELS } from './issueDetail'
import { issueNumber, isClosed } from './issues'
import { pastDueDays } from './issueList'
import { PROJECT_ROLES } from './people'
import { canApproveRequests } from './requests'
import { projectRef, timeOffFor, type ProjectRef } from './scheduling'
import { getCurrentUser } from './session'
import { viewRoleOf } from './viewScope'

/**
 * The signed in person's home page: their open issues, projects, bookings, time off and what
 * changed lately. Built only from what is already loaded, which on the beta is exactly what row
 * level security lets this person read, so it can never show more than they could find elsewhere.
 */

/** Why an issue is on my list. One issue can have several. */
export type MyIssueReason = 'assigned' | 'owner' | 'created' | 'mentioned' | 'watching'

export interface MyIssue {
  id: Id
  projectId: Id
  projectCode: string
  projectName: string
  ref: string
  title: string
  status: Issue['status']
  priority: Issue['priority']
  dueDate: ISODate | null
  /** Positive when past due, null with no due date */
  pastDueDays: number | null
  reasons: MyIssueReason[]
}

export interface MyProject {
  id: Id
  code: string
  name: string
  stage: ProjectStage
  role: ProjectRole
  roleLabel: string
  openIssues: number
  pastDueIssues: number
  /** Open issues on this project assigned to me */
  mine: number
}

export interface MyBooking {
  id: Id
  title: string
  project: ProjectRef | null
  start: ISODate
  end: ISODate
  allocation: number
  onSite: boolean
  status: string
  percentComplete: number
}

export interface MyTimeOff {
  id: Id
  label: string
  type: TimeOff['type']
  start: ISODate
  end: ISODate
  /** A company holiday rather than the person's own time off */
  holiday: boolean
}

export interface MyActivity {
  id: Id
  at: string
  actorName: string
  summary: string
  issueId: Id
  projectId: Id
  issueRef: string
  issueTitle: string
  /** True when it touches an issue on my list, not just one of my projects */
  aboutMine: boolean
}

export interface MyWork {
  user: User
  viewRole: ViewRole
  issues: MyIssue[]
  counts: Record<MyIssueReason, number> & { open: number; pastDue: number; dueSoon: number }
  projects: MyProject[]
  sprint: Sprint | null
  /** My bookings that overlap the current sprint (or the next two weeks between sprints) */
  sprintBookings: MyBooking[]
  /** Sum of allocation on working bookings this sprint, as a percent of one person */
  sprintLoad: number
  /** Bookings that start after this sprint, in the next 6 weeks */
  nextBookings: MyBooking[]
  /** True when this person ever shows on the schedule: on a team, or booked */
  onSchedule: boolean
  /** My own time off and holidays in the next 60 days */
  timeOff: MyTimeOff[]
  /** Schedule decisions waiting on me. Null when I decide nothing. */
  waiting: { bookingRequests: number; moveRequests: number } | null
  activity: MyActivity[]
}

const DUE_SOON_DAYS = 7
const ACTIVITY_DAYS = 14
const ACTIVITY_LIMIT = 10
const TIME_OFF_DAYS = 60
const NEXT_BOOKING_DAYS = 42

const PRIORITY_ORDER: Record<Issue['priority'], number> = { Critical: 0, High: 1, Medium: 2, Low: 3 }

/** Past due first (most late on top), then by due date, then priority. */
export function compareMyIssues(a: MyIssue, b: MyIssue): number {
  const late = (i: MyIssue) => Math.max(0, i.pastDueDays ?? 0)
  if (late(a) !== late(b)) return late(b) - late(a)
  if (a.dueDate !== b.dueDate) return a.dueDate === null ? 1 : b.dueDate === null ? -1 : a.dueDate.localeCompare(b.dueDate)
  return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
}

const overlaps = (x: { start: ISODate; end: ISODate }, start: ISODate, end: ISODate) => x.start <= end && x.end >= start

function describe(a: ActivityEntry, ref: string): string {
  if (a.action === 'created') return `logged ${ref}`
  if (a.field === 'status') {
    if (a.newValue === 'Complete') return `closed ${ref}`
    if (a.newValue === 'Cancelled') return `cancelled ${ref}`
    return `moved ${ref} to ${a.newValue}`
  }
  if (a.field === 'assigneeId') return `reassigned ${ref}`
  if (a.field === 'dueDate') return `changed the due date on ${ref}`
  if (a.field) return `changed ${(FIELD_LABELS[a.field] ?? a.field).toLowerCase()} on ${ref}`
  return `updated ${ref}`
}

export function buildMyWork(db: DemoDatabase, me: User, today: ISODate = todayISO()): MyWork {
  const userName = new Map(db.users.map((u) => [u.id, u.name]))
  const projects = new Map(db.projects.map((p) => [p.id, p]))

  // ---- Issues
  const reasons = new Map<Id, Set<MyIssueReason>>()
  const add = (issueId: Id, r: MyIssueReason) => {
    const set = reasons.get(issueId) ?? new Set<MyIssueReason>()
    set.add(r)
    reasons.set(issueId, set)
  }
  const openIssues = db.issues.filter((i) => !isClosed(i.status))
  const openIds = new Set(openIssues.map((i) => i.id))
  for (const i of openIssues) {
    if (i.assigneeId === me.id) add(i.id, 'assigned')
    if (i.ownerPmId === me.id) add(i.id, 'owner')
    if (i.createdById === me.id) add(i.id, 'created')
  }
  for (const p of db.issuePeople) {
    if (p.personKind !== 'user' || p.personId !== me.id || !openIds.has(p.issueId)) continue
    if (p.role === 'responsible') add(p.issueId, 'assigned')
    else if (p.role === 'watcher') add(p.issueId, 'watching')
  }
  for (const c of db.comments) if (c.authorId !== me.id && c.mentionIds?.includes(me.id) && openIds.has(c.issueId)) add(c.issueId, 'mentioned')

  const order: MyIssueReason[] = ['assigned', 'owner', 'created', 'mentioned', 'watching']
  const issues: MyIssue[] = openIssues
    .filter((i) => reasons.has(i.id))
    .map((i) => {
      const p = projects.get(i.projectId)
      const set = reasons.get(i.id)!
      return {
        id: i.id,
        projectId: i.projectId,
        projectCode: p?.code ?? '',
        projectName: p?.name ?? '',
        ref: issueNumber(i.seq),
        title: i.title,
        status: i.status,
        priority: i.priority,
        dueDate: i.dueDate,
        pastDueDays: pastDueDays(i, today),
        reasons: order.filter((r) => set.has(r)),
      }
    })
    .sort(compareMyIssues)

  const soon = shiftISO(today, DUE_SOON_DAYS)
  const count = (r: MyIssueReason) => issues.filter((i) => i.reasons.includes(r)).length
  const counts = {
    assigned: count('assigned'),
    owner: count('owner'),
    created: count('created'),
    mentioned: count('mentioned'),
    watching: count('watching'),
    open: issues.length,
    pastDue: issues.filter((i) => (i.pastDueDays ?? 0) > 0).length,
    dueSoon: issues.filter((i) => i.dueDate && i.dueDate >= today && i.dueDate <= soon).length,
  }

  // ---- Projects I am on
  const roleLabel = new Map(PROJECT_ROLES.map((r) => [r.role, r.label]))
  const myProjects: MyProject[] = db.projectMembers
    .filter((m) => m.userId === me.id && projects.has(m.projectId))
    .map((m) => {
      const p = projects.get(m.projectId)!
      const open = openIssues.filter((i) => i.projectId === p.id)
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        stage: p.stage,
        role: m.role,
        roleLabel: roleLabel.get(m.role) ?? m.role,
        openIssues: open.length,
        pastDueIssues: open.filter((i) => (pastDueDays(i, today) ?? 0) > 0).length,
        mine: open.filter((i) => i.assigneeId === me.id).length,
      }
    })
    .sort((a, b) => b.pastDueIssues - a.pastDueIssues || b.mine - a.mine || a.name.localeCompare(b.name))

  // ---- Schedule
  const sprint = db.sprints.find((s) => s.start <= today && today <= s.end) ?? null
  const windowStart = sprint?.start ?? today
  const windowEnd = sprint?.end ?? shiftISO(today, 13)
  const mineBooked = db.assignments.filter((a) => a.userId === me.id)
  const toBooking = (a: (typeof mineBooked)[number]): MyBooking => ({
    id: a.id,
    title: a.title,
    project: projectRef(db, a.projectId),
    start: a.start,
    end: a.end,
    allocation: a.allocation,
    onSite: a.onSite,
    status: a.status,
    percentComplete: a.percentComplete,
  })
  const sprintBookings = mineBooked
    .filter((a) => overlaps(a, windowStart, windowEnd) && a.end >= today)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map(toBooking)
  const sprintLoad = Math.min(
    999,
    sprintBookings.filter((b) => b.status !== 'Complete').reduce((sum, b) => sum + b.allocation, 0),
  )
  const horizon = shiftISO(today, NEXT_BOOKING_DAYS)
  const nextBookings = mineBooked
    .filter((a) => a.start > windowEnd && a.start <= horizon)
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 4)
    .map(toBooking)

  const offEnd = shiftISO(today, TIME_OFF_DAYS)
  const timeOff: MyTimeOff[] = timeOffFor(me, db.timeOff)
    .filter((t) => overlaps(t, today, offEnd))
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((t) => ({ id: t.id, label: t.label, type: t.type, start: t.start, end: t.end, holiday: t.userId === null }))

  const rights = bookingRightsFor(db, me)
  const decidesRequests = canApproveRequests(me)
  const managesMoves = isScheduleManager(rights)
  const waiting =
    decidesRequests || managesMoves
      ? {
          bookingRequests: decidesRequests ? db.assignmentRequests.filter((r) => r.status === 'Pending').length : 0,
          moveRequests: db.moveRequests.filter((r) => r.status === 'Pending' && r.requestedById !== me.id && canManageBookingsFor(rights, r.userId)).length,
        }
      : null

  // ---- Recent activity by other people, on my issues and my projects
  const since = shiftISO(today, -ACTIVITY_DAYS)
  const myProjectIds = new Set(myProjects.map((p) => p.id))
  const issueById = new Map(db.issues.map((i) => [i.id, i]))
  const relevant = (issue: Issue | undefined): issue is Issue => !!issue && (reasons.has(issue.id) || myProjectIds.has(issue.projectId))
  const activity: MyActivity[] = []
  for (const a of db.activity) {
    if (a.entity !== 'issue' || a.actorId === me.id || a.at.slice(0, 10) < since) continue
    const issue = issueById.get(a.entityId)
    if (!relevant(issue)) continue
    const ref = issueNumber(issue.seq)
    activity.push({
      id: a.id,
      at: a.at,
      actorName: userName.get(a.actorId) ?? 'Someone',
      summary: a.field === 'assigneeId' && a.newValue === me.id ? `assigned ${ref} to you` : describe(a, ref),
      issueId: issue.id,
      projectId: issue.projectId,
      issueRef: ref,
      issueTitle: issue.title,
      aboutMine: reasons.has(issue.id),
    })
  }
  for (const c of db.comments) {
    if (c.authorId === me.id || c.createdAt.slice(0, 10) < since) continue
    const issue = issueById.get(c.issueId)
    if (!relevant(issue)) continue
    const ref = issueNumber(issue.seq)
    activity.push({
      id: c.id,
      at: c.createdAt,
      actorName: userName.get(c.authorId) ?? 'Someone',
      summary: c.mentionIds?.includes(me.id) ? `mentioned you on ${ref}` : `commented on ${ref}`,
      issueId: issue.id,
      projectId: issue.projectId,
      issueRef: ref,
      issueTitle: issue.title,
      aboutMine: reasons.has(issue.id),
    })
  }
  activity.sort((a, b) => b.at.localeCompare(a.at))

  return {
    user: me,
    viewRole: viewRoleOf(me, db),
    issues,
    counts,
    projects: myProjects,
    sprint,
    sprintBookings,
    sprintLoad,
    nextBookings,
    onSchedule: !!me.teamId || mineBooked.length > 0,
    timeOff,
    waiting,
    activity: activity.slice(0, ACTIVITY_LIMIT),
  }
}

/** My work for the signed in person. */
export async function getMyWork(): Promise<MyWork | null> {
  await latency()
  const me = getCurrentUser()
  return me ? buildMyWork(read(), me) : null
}
