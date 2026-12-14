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
import { sprintStartFor } from './scheduleMath'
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
  /** The D365 Project ID people see, e.g. HOWATLAN-0021142 */
  code: string
  name: string
  client: string | null
  /** Null when I am only booked on it and the project is not loaded for me */
  stage: ProjectStage | null
  /** My role on the project team. Null when I am only booked on it on the schedule. */
  role: ProjectRole | null
  roleLabel: string
  /** My booking on it that is on now, or the next one coming up */
  booking: { start: ISODate; end: ISODate; title: string } | null
  /** I can open the project page. False for a project I am booked on but not on the team of. */
  canOpen: boolean
  openIssues: number
  pastDueIssues: number
  /** Open issues on this project assigned to me */
  mine: number
}

export type MyCalendarKind = 'booking' | 'timeOff' | 'holiday'

export interface MyCalendarItem {
  id: Id
  kind: MyCalendarKind
  /** Project name for a booking, the label for time off */
  label: string
  /** Booking title or the time off type */
  detail: string
  start: ISODate
  end: ISODate
  allocation: number | null
  onSite: boolean
}

export interface MyCalendarDay {
  date: ISODate
  /** Start of the sprint the day is in, for a link to the schedule */
  sprintStart: ISODate
  /** Ids of the items on this day, time off first */
  itemIds: Id[]
}

export interface MyCalendar {
  /** Monday of this week */
  start: ISODate
  /** Sunday, three weeks on */
  end: ISODate
  /** Every day, Monday to Sunday, in order */
  days: MyCalendarDay[]
  /** Everything that touches the window, from today on, by start date */
  items: MyCalendarItem[]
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
  /** This week and the next two: my bookings, time off and holidays */
  calendar: MyCalendar
  /** Schedule decisions waiting on me. Null when I decide nothing. */
  waiting: { bookingRequests: number; moveRequests: number } | null
  activity: MyActivity[]
}

const DUE_SOON_DAYS = 7
const ACTIVITY_DAYS = 14
const ACTIVITY_LIMIT = 10
const TIME_OFF_DAYS = 60
const NEXT_BOOKING_DAYS = 42
/** A booking puts me on a project when it ran in the last week or starts in the next six */
const PROJECT_BOOKING_BACK = 7
const PROJECT_BOOKING_AHEAD = 42
const CALENDAR_WEEKS = 3

/** One item drawn as a bar across the days it covers inside one week row */
export interface CalendarBar {
  item: MyCalendarItem
  /** 0 = Monday */
  col: number
  span: number
  lane: number
  /** False when the item began in an earlier week (the bar runs on from the left edge) */
  startsHere: boolean
  /** False when the item runs on into the next week */
  endsHere: boolean
}

export interface CalendarWeek {
  days: MyCalendarDay[]
  /** Bars that fit in the lanes shown */
  bars: CalendarBar[]
  /** Per day, how many items did not fit */
  more: number[]
}

/**
 * Lays the calendar out like a month view: one row per week, each item a bar across its days.
 * Longer items take the top lanes so multi day bars stay straight; anything past maxLanes is
 * counted in that day's "+N more".
 */
export function calendarWeeks(cal: MyCalendar, maxLanes = 3): CalendarWeek[] {
  const weeks: CalendarWeek[] = []
  for (let w = 0; w * 7 < cal.days.length; w++) {
    const days = cal.days.slice(w * 7, w * 7 + 7)
    const first = days[0].date
    const last = days[days.length - 1].date
    const segments = cal.items
      .filter((i) => i.start <= last && i.end >= first)
      .map((item) => {
        const from = item.start < first ? first : item.start
        const to = item.end > last ? last : item.end
        const col = days.findIndex((d) => d.date === from)
        return { item, col, span: days.findIndex((d) => d.date === to) - col + 1, startsHere: item.start >= first, endsHere: item.end <= last }
      })
      .sort((a, b) => a.col - b.col || b.span - a.span || (a.item.kind === 'booking' ? 1 : 0) - (b.item.kind === 'booking' ? 1 : 0))
    const lanes: boolean[][] = []
    const bars: CalendarBar[] = []
    const more = days.map(() => 0)
    for (const s of segments) {
      let lane = lanes.findIndex((used) => !used.slice(s.col, s.col + s.span).some(Boolean))
      if (lane < 0) {
        lane = lanes.length
        lanes.push(days.map(() => false))
      }
      for (let c = s.col; c < s.col + s.span; c++) lanes[lane][c] = true
      if (lane < maxLanes) bars.push({ ...s, lane })
      else for (let c = s.col; c < s.col + s.span; c++) more[c]++
    }
    weeks.push({ days, bars, more })
  }
  return weeks
}

/** Monday of the week the date falls in */
export function mondayOf(date: ISODate): ISODate {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
  return shiftISO(date, dow === 0 ? -6 : 1 - dow)
}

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
  if (a.action === 'restored') return `restored ${ref}`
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

  // ---- Projects I am on: my project teams, plus projects my bookings point at.
  // A booked project I am not on the team of comes from the schedule's read only directory, so it
  // shows its number, name and client but cannot be opened: the schedule never widens access.
  const roleLabel = new Map(PROJECT_ROLES.map((r) => [r.role, r.label]))
  const orgName = new Map(db.organizations.map((o) => [o.id, o.name]))
  const directory = new Map((db.projectDirectory ?? []).map((d) => [d.id, d]))
  const clientOf = (p: (typeof db.projects)[number]) => p.d365?.customerName || orgName.get(p.clientOrgId) || null
  const bookingFrom = shiftISO(today, -PROJECT_BOOKING_BACK)
  const bookingTo = shiftISO(today, PROJECT_BOOKING_AHEAD)
  const bookedOn = new Map<Id, { start: ISODate; end: ISODate; title: string }>()
  for (const a of db.assignments
    .filter((a) => a.userId === me.id && a.projectId && a.end >= bookingFrom && a.start <= bookingTo)
    .sort((a, b) => Number(b.end >= today) - Number(a.end >= today) || a.start.localeCompare(b.start))) {
    if (!bookedOn.has(a.projectId!)) bookedOn.set(a.projectId!, { start: a.start, end: a.end, title: a.title })
  }
  const issueCounts = (projectId: Id) => {
    const open = openIssues.filter((i) => i.projectId === projectId)
    return {
      openIssues: open.length,
      pastDueIssues: open.filter((i) => (pastDueDays(i, today) ?? 0) > 0).length,
      mine: open.filter((i) => i.assigneeId === me.id).length,
    }
  }
  const myProjects: MyProject[] = []
  const seen = new Set<Id>()
  for (const m of db.projectMembers) {
    const p = projects.get(m.projectId)
    if (m.userId !== me.id || !p || seen.has(p.id)) continue
    seen.add(p.id)
    myProjects.push({
      id: p.id,
      code: p.code,
      name: p.name,
      client: clientOf(p),
      stage: p.stage,
      role: m.role,
      roleLabel: roleLabel.get(m.role) ?? m.role,
      booking: bookedOn.get(p.id) ?? null,
      canOpen: true,
      ...issueCounts(p.id),
    })
  }
  for (const [projectId, booking] of bookedOn) {
    if (seen.has(projectId)) continue
    const p = projects.get(projectId)
    const d = directory.get(projectId)
    if (!p && !d) continue
    seen.add(projectId)
    myProjects.push({
      id: projectId,
      code: p ? p.code : d!.number,
      name: p ? p.name : d!.name,
      client: p ? clientOf(p) : d!.clientName,
      stage: p?.stage ?? null,
      role: null,
      roleLabel: 'Booked',
      booking,
      canOpen: !!p,
      ...(p ? issueCounts(p.id) : { openIssues: 0, pastDueIssues: 0, mine: 0 }),
    })
  }
  const bookedNow = (p: MyProject) => (p.booking && p.booking.start <= today && p.booking.end >= today ? 1 : 0)
  myProjects.sort(
    (a, b) =>
      b.pastDueIssues - a.pastDueIssues ||
      b.mine - a.mine ||
      bookedNow(b) - bookedNow(a) ||
      (a.booking?.start ?? '9999').localeCompare(b.booking?.start ?? '9999') ||
      a.name.localeCompare(b.name),
  )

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

  // ---- Calendar: this week and the next two, Monday to Sunday
  const calStart = mondayOf(today)
  const calEnd = shiftISO(calStart, CALENDAR_WEEKS * 7 - 1)
  const calendarItems: MyCalendarItem[] = [
    ...timeOffFor(me, db.timeOff)
      .filter((t) => overlaps(t, today, calEnd))
      .map((t) => ({
        id: t.id,
        kind: (t.userId === null ? 'holiday' : 'timeOff') as MyCalendarKind,
        label: t.label || t.type,
        detail: t.userId === null || !t.label || t.label === t.type ? '' : t.type,
        start: t.start,
        end: t.end,
        allocation: null,
        onSite: false,
      })),
    ...mineBooked
      .filter((a) => overlaps(a, today, calEnd))
      .map((a) => {
        const p = projectRef(db, a.projectId)
        return {
          id: a.id,
          kind: 'booking' as const,
          label: p ? p.name : a.title,
          detail: p && a.title !== p.name ? a.title : (p?.code ?? ''),
          start: a.start,
          end: a.end,
          allocation: a.allocation,
          onSite: a.onSite,
        }
      }),
  ].sort((a, b) => a.start.localeCompare(b.start) || (a.kind === 'booking' ? 1 : 0) - (b.kind === 'booking' ? 1 : 0) || a.label.localeCompare(b.label))
  const calendarDays: MyCalendarDay[] = []
  for (let i = 0; i < CALENDAR_WEEKS * 7; i++) {
    const date = shiftISO(calStart, i)
    const on = calendarItems.filter((x) => x.start <= date && date <= x.end)
    const sprintStart = db.sprints.find((sp) => sp.start <= date && date <= sp.end)?.start ?? sprintStartFor(date)
    calendarDays.push({ date, sprintStart, itemIds: [...on.filter((x) => x.kind !== 'booking'), ...on.filter((x) => x.kind === 'booking')].map((x) => x.id) })
  }
  const calendar: MyCalendar = { start: calStart, end: calEnd, days: calendarDays, items: calendarItems }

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
  const myProjectIds = new Set(myProjects.filter((p) => p.role).map((p) => p.id))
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
    calendar,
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
