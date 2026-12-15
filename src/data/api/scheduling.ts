import { addDays, differenceInCalendarDays, isWeekend, parseISO, startOfWeek } from 'date-fns'
import { isoDate, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { Assignment, DemoDatabase, Id, ISODate, Project, ProjectMember, ProjectRole, Region, Sprint, Team, TimeOff, User, WorkType } from '../types'
import { loadBookings, memberSpan, ROLE_VIEW } from './scheduleMath'
import { personScheduleMode, projectTeamDepartments } from './departments'
import { getCurrentUserId } from './session'
import { INTERNAL_PROJECTS, internalFirst, internalProjectRecord, isInternalProject } from '../internalProjects'

/**
 * People scheduling. Replaces the FP Engineering Smartsheet: who is on what,
 * when, and who is free. Weeks start on Monday and capacity counts weekdays only.
 */

export interface DateRange {
  start: ISODate
  end: ISODate
}

export interface AssignmentFilters {
  userId?: Id
  projectId?: Id
  workType?: WorkType
  region?: Region
}

export type ProjectRef = Pick<Project, 'id' | 'code' | 'name' | 'number' | 'color' | 'pmId'> & {
  /** Known only from the directory: the person is not on this project and cannot open it */
  directoryOnly?: boolean
}

export interface ScheduledAssignment extends Assignment {
  /** null for internal work such as training or bid support */
  project: ProjectRef | null
}

export interface WeekLoad {
  userId: Id
  /** Monday of the week */
  weekStart: ISODate
  /** Weekdays the person can work after holidays and PTO */
  availableDays: number
  /** Weekdays lost to holidays and PTO */
  daysOff: number
  /** Allocation weighted days booked on available days */
  bookedDays: number
  /** bookedDays / availableDays as a percent. 0 when nobody can work that week. */
  loadPct: number
}

export interface ScheduleBoard {
  start: ISODate
  end: ISODate
  weeks: ISODate[]
  sprints: Sprint[]
  /** Engineering teams in schedule order */
  teams: Team[]
  /** Rows on the board */
  people: User[]
  /** Everyone a booking can go to: the rows plus departments shown only when booked */
  bookable: User[]
  /** Everyone, for project teams on a booking */
  everyone: User[]
  assignments: ScheduledAssignment[]
  /** PTO plus holidays expanded per person, so the board can draw them directly */
  timeOff: (TimeOff & { userId: Id })[]
  /** loads[userId][weekStart] */
  loads: Record<Id, Record<ISODate, WeekLoad>>
  projects: ProjectRef[]
  /** Who is on each project and in what role, for the booking sheet */
  projectTeams: Record<Id, { userId: Id; role: ProjectRole }[]>
}

// ---------- Pure helpers (exported for tests) ----------

export function weekStartOf(date: ISODate): ISODate {
  return isoDate(startOfWeek(parseISO(date), { weekStartsOn: 1 }))
}

function overlaps(a: DateRange, b: DateRange) {
  return a.start <= b.end && b.start <= a.end
}

/** Time off that applies to this person: their PTO plus their holiday set. */
export function timeOffFor(user: Pick<User, 'id' | 'holidaySet'>, timeOff: TimeOff[]): TimeOff[] {
  return timeOff.filter((t) => t.userId === user.id || (t.userId === null && t.holidaySet === user.holidaySet))
}

/**
 * Weekly load for one person. Holidays and PTO remove days from capacity,
 * and work booked on those days does not count.
 */
export function computeWeekLoad(
  user: Pick<User, 'id' | 'holidaySet'>,
  weekStart: ISODate,
  assignments: (Pick<Assignment, 'userId' | 'start' | 'end' | 'allocation'> & { workType?: WorkType })[],
  timeOff: TimeOff[],
): WeekLoad {
  const monday = weekStartOf(weekStart)
  const days = Array.from({ length: 5 }, (_, i) => isoDate(addDays(parseISO(monday), i)))
  const off = timeOffFor(user, timeOff)
  const isOff = (d: ISODate) => off.some((t) => t.start <= d && d <= t.end)
  const working = days.filter((d) => !isOff(d))
  const mine = loadBookings(assignments).filter((a) => a.userId === user.id)
  let booked = 0
  for (const d of working) {
    for (const a of mine) if (a.start <= d && d <= a.end) booked += a.allocation / 100
  }
  const availableDays = working.length
  return {
    userId: user.id,
    weekStart: monday,
    availableDays,
    daysOff: 5 - availableDays,
    bookedDays: Math.round(booked * 100) / 100,
    loadPct: availableDays ? Math.round((booked / availableDays) * 100) : 0,
  }
}

/** Mondays from the week holding start through the week holding end. */
export function weeksBetween(range: DateRange): ISODate[] {
  const out: ISODate[] = []
  let d = parseISO(weekStartOf(range.start))
  const end = parseISO(range.end)
  while (d <= end) {
    out.push(isoDate(d))
    d = addDays(d, 7)
  }
  return out
}

/** Count weekdays in a range, for "10 working days" style labels. */
export function workingDaysIn(range: DateRange): number {
  const n = differenceInCalendarDays(parseISO(range.end), parseISO(range.start)) + 1
  let count = 0
  for (let i = 0; i < n; i++) if (!isWeekend(addDays(parseISO(range.start), i))) count++
  return count
}

/**
 * Who the board offers and shows. bookable: everyone a booking can go to. shown: their rows.
 * Departments decide (Engineers always, Outside Support Engineering only with a booking in view,
 * PMs and PCs never). People with no department yet: on a team or has any booking.
 */
function schedulablePeople(db: DemoDatabase, span: DateRange): { bookable: User[]; shown: User[] } {
  const anyWork = new Set(db.assignments.map((a) => a.userId))
  const inView = new Set(db.assignments.filter((a) => overlaps(a, span)).map((a) => a.userId))
  const bookable: User[] = []
  const shown: User[] = []
  for (const u of db.users) {
    const mode = personScheduleMode(db, u)
    const show = mode === 'always' || (mode === 'booked' && inView.has(u.id)) || (mode === 'legacy' && (!!u.teamId || anyWork.has(u.id)))
    if (show) shown.push(u)
    if (show || mode === 'booked') bookable.push(u)
  }
  return { bookable, shown }
}

/** Projects not loaded in full (the person is not on them) show from the directory */
const DIRECTORY_COLOR = '#141A55'

type DirectoryDb = Pick<DemoDatabase, 'projects'> & Partial<Pick<DemoDatabase, 'projectDirectory'>>

export function projectRef(db: DirectoryDb, id: Id | null): ProjectRef | null {
  if (!id) return null
  const p = db.projects.find((x) => x.id === id) ?? internalProjectRecord(id, todayISO())
  if (p) return { id: p.id, code: p.code, name: p.name, number: p.number, color: p.color, pmId: p.pmId }
  const d = (db.projectDirectory ?? []).find((x) => x.id === id)
  return d ? { id: d.id, code: d.number, name: d.name, number: d.number, color: DIRECTORY_COLOR, pmId: '', directoryOnly: true } : null
}

/** Every project work can be booked on: the loaded ones, plus the directory on the beta. */
export function bookableProjects(db: DirectoryDb): ProjectRef[] {
  const ids = new Set(db.projects.map((p) => p.id))
  for (const d of db.projectDirectory ?? []) ids.add(d.id)
  for (const p of INTERNAL_PROJECTS) ids.add(p.id)
  return internalFirst([...ids].map((id) => projectRef(db, id)!).sort((a, b) => a.number.localeCompare(b.number)))
}

function applyFilters(db: DemoDatabase, list: Assignment[], range?: DateRange, filters: AssignmentFilters = {}) {
  const region = filters.region ? new Set(db.users.filter((u) => u.region === filters.region).map((u) => u.id)) : null
  return list.filter(
    (a) =>
      (!range || overlaps(a, range)) &&
      (!filters.userId || a.userId === filters.userId) &&
      (!filters.projectId || a.projectId === filters.projectId) &&
      (!filters.workType || a.workType === filters.workType) &&
      (!region || region.has(a.userId)),
  )
}

// ---------- Api ----------

export async function listSprints(): Promise<Sprint[]> {
  await latency()
  return [...read().sprints].sort((a, b) => a.start.localeCompare(b.start))
}

/** The sprint holding a date, or null between sprints. */
export async function getSprintFor(date: ISODate = todayISO()): Promise<Sprint | null> {
  await latency()
  return read().sprints.find((s) => s.start <= date && date <= s.end) ?? null
}

export async function listAssignments(range?: DateRange, filters: AssignmentFilters = {}): Promise<ScheduledAssignment[]> {
  await latency()
  const db = read()
  return applyFilters(db, db.assignments, range, filters)
    .map((a) => ({ ...a, project: projectRef(db, a.projectId) }))
    .sort((a, b) => a.start.localeCompare(b.start))
}

export async function getAssignment(id: Id): Promise<ScheduledAssignment | null> {
  await latency()
  const db = read()
  const a = db.assignments.find((x) => x.id === id)
  return a ? { ...a, project: projectRef(db, a.projectId) } : null
}

/** PTO and holidays. With userId, includes that person's holiday set. */
export async function listTimeOff(range?: DateRange, userId?: Id): Promise<TimeOff[]> {
  await latency()
  const db = read()
  let list = db.timeOff
  if (userId) {
    const user = db.users.find((u) => u.id === userId)
    list = user ? timeOffFor(user, list) : []
  }
  return list.filter((t) => !range || overlaps(t, range))
}

export async function getPersonLoad(userId: Id, week: ISODate): Promise<WeekLoad> {
  await latency()
  const db = read()
  const user = db.users.find((u) => u.id === userId)
  if (!user) throw new Error(`Unknown person ${userId}`)
  return computeWeekLoad(user, week, db.assignments, db.timeOff)
}

/**
 * Everything the team schedule needs in one call. Defaults to the full sprint
 * calendar so the board can scroll back and forward without refetching.
 */
export async function getScheduleBoard(range?: DateRange): Promise<ScheduleBoard> {
  await latency()
  const db = read()
  const sprints = [...db.sprints].sort((a, b) => a.start.localeCompare(b.start))
  const start = weekStartOf(range?.start ?? sprints[0]?.start ?? todayISO())
  const lastDay = range?.end ?? sprints.at(-1)?.end ?? todayISO()
  const weeks = weeksBetween({ start, end: lastDay })
  const end = isoDate(addDays(parseISO(weeks.at(-1)!), 6))
  const span = { start, end }

  const byName = (a: User, b: User) => a.name.localeCompare(b.name)
  const { bookable: bookableAll, shown } = schedulablePeople(db, span)
  const people = shown.sort(byName)
  const bookable = bookableAll.sort(byName)
  const assignments = applyFilters(db, db.assignments, span).map((a) => ({
    ...a,
    project: projectRef(db, a.projectId),
  }))
  const timeOff = bookable.flatMap((u) =>
    timeOffFor(u, db.timeOff)
      .filter((t) => overlaps(t, span))
      .map((t) => ({ ...t, id: `${t.id}:${u.id}`, userId: u.id })),
  )

  const loads: ScheduleBoard['loads'] = {}
  for (const u of bookable) {
    const mine = db.assignments.filter((a) => a.userId === u.id)
    const off = timeOffFor(u, db.timeOff)
    loads[u.id] = Object.fromEntries(weeks.map((w) => [w, computeWeekLoad(u, w, mine, off)]))
  }

  return {
    start,
    end,
    weeks,
    sprints: sprints.filter((s) => overlaps(s, span)),
    teams: [...(db.teams ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    people,
    bookable,
    everyone: db.users,
    assignments,
    timeOff,
    loads,
    projects: bookableProjects(db),
    projectTeams: Object.fromEntries(
      db.projects.map((p) => [p.id, db.projectMembers.filter((m) => m.projectId === p.id && m.role !== 'viewer').map((m) => ({ userId: m.userId, role: m.role }))]),
    ),
  }
}

// ---------- Teams by role ----------

/** D365 statuses that mean the project is done. Close-out still has work in it. */
const D365_DONE = new Set(['complete', 'completed', 'closed', 'cancelled', 'canceled'])

/** True when the D365 export says the project is finished. */
export function d365Finished(p: Pick<Project, 'd365'>): boolean {
  const d = p.d365
  if (!d) return false
  return D365_DONE.has((d.status ?? '').trim().toLowerCase()) || (d.stage ?? '').trim().toLowerCase() === 'cost complete'
}

/** First and last day each project is booked on the team schedule. */
export function bookedSpans(assignments: Pick<Assignment, 'projectId' | 'start' | 'end'>[]): Map<Id, DateRange> {
  const out = new Map<Id, DateRange>()
  for (const a of assignments) {
    if (!a.projectId || !a.start || !a.end) continue
    const s = out.get(a.projectId)
    if (!s) out.set(a.projectId, { start: a.start, end: a.end })
    else {
      if (a.start < s.start) s.start = a.start
      if (a.end > s.end) s.end = a.end
    }
  }
  return out
}

/** How long a stand in bar runs when a project has no dates yet */
export const UNDATED_DAYS = 56

/**
 * Where a person's bar on a project sits on the Project teams tab. In order: dates set by
 * hand on the member, the D365 actual start and end, the project's own dates (projects not
 * from D365), then the first to last day the project is booked on the team schedule. A D365
 * import has no real dates of its own (it stamps the import day), so those are never used.
 * A project still open in D365 stays on the board through today, and one with no dates at
 * all gets a stand in bar from today so it can be seen and given dates.
 */
export function projectTeamSpan(
  p: Pick<Project, 'startDate' | 'substantialCompletion' | 'd365'>,
  m: Pick<ProjectMember, 'start' | 'end'>,
  booked: DateRange | undefined,
  today: ISODate,
): Pick<RoleBooking, 'start' | 'end' | 'custom' | 'finished' | 'undated'> {
  const finished = d365Finished(p)
  const own = p.d365 ? { start: p.d365.actualStart, end: p.d365.actualEnd } : { start: p.startDate, end: p.substantialCompletion }
  let start = m.start ?? own.start ?? booked?.start ?? null
  let end = m.end ?? own.end ?? booked?.end ?? null
  if (!start && !end) {
    if (finished) return { start: today, end: today, custom: false, finished, undated: true }
    return { start: today, end: isoDate(addDays(parseISO(today), UNDATED_DAYS - 1)), custom: false, finished, undated: true }
  }
  start ??= end!
  end ??= finished ? start : start > today ? start : today
  if (end < start) end = start
  // Still open in D365: keep it on the board through today even if its dates ran out
  if (p.d365 && !finished && end < today) end = today
  return { start, end, custom: !!(m.start || m.end), finished }
}

export interface RoleBooking {
  id: string
  projectId: Id
  userId: Id
  role: ProjectRole
  /** The row group it belongs to: the role, or the person's department when departments decide */
  group: string
  start: ISODate
  end: ISODate
  /** True when the dates were set by hand rather than taken from the project dates */
  custom: boolean
  /** D365 says the project is complete. Only set where D365 data decides it. */
  finished?: boolean
  /** No dates anywhere yet: the bar is a stand in that runs from today */
  undated?: boolean
}

export interface RoleTimeline {
  /** Row groups: by role, or by department once an admin picks departments for this tab */
  roles: {
    key: string
    role?: ProjectRole
    label: string
    plural: string
    people: User[]
    /** The signed in person's own projects, when no picked department holds them (a DE). Shown with Just me only. */
    own?: boolean
  }[]
  bookings: RoleBooking[]
  projects: (ProjectRef &
    Pick<Project, 'stage' | 'startDate' | 'installDate' | 'substantialCompletion'> & {
      /** For the project card that opens from a bar */
      client: string | null
      d365Status: string | null
      d365Stage: string | null
      team: { userId: Id; user: Pick<User, 'name' | 'avatarColor' | 'photoPath'>; name: string; title: string | null; role: ProjectRole; eor: boolean }[]
    })[]
  timeOff: (TimeOff & { userId: Id })[]
}

/**
 * Who is on which project, by role, with expected start and end dates:
 * PMs, DEs, programmers, onsite leads and installers on one timeline.
 */
export async function getRoleTimeline(): Promise<RoleTimeline> {
  await latency()
  const db = read()
  const bookings: RoleBooking[] = []
  let roles: RoleTimeline['roles']
  const departments = projectTeamDepartments(db)
  if (departments.length) {
    // The beta: the tab is for PMs and PCs to see the projects they are on, start to finish.
    // Only people in the picked departments, grouped by department. Engineers stay on their
    // project teams for access but plan on the team schedule instead.
    const deptOf = new Map(db.users.filter((u) => !u.deactivated && u.departmentId).map((u) => [u.id, u.departmentId!]))
    const picked = new Set(departments.map((d) => d.id))
    const today = todayISO()
    const booked = bookedSpans(db.assignments)
    for (const m of db.projectMembers) {
      const p = db.projects.find((x) => x.id === m.projectId)
      const dept = deptOf.get(m.userId)
      // Viewers (placeholder access rows) and clients are not on the team, and the
      // Presales, Internal, Training and Other placeholders are not projects to run
      if (!p || !dept || !picked.has(dept) || m.role === 'client' || m.role === 'viewer' || isInternalProject(p.id)) continue
      const span = projectTeamSpan(p, m, booked.get(p.id), today)
      bookings.push({ id: `${m.projectId}:${m.userId}:${m.role}`, projectId: p.id, userId: m.userId, role: m.role, group: dept, ...span })
    }
    roles = departments
      .map((d) => {
        const ids = new Set(bookings.filter((b) => b.group === d.id).map((b) => b.userId))
        return { key: d.id, label: d.value, plural: d.value, people: db.users.filter((u) => ids.has(u.id)).sort((a, b) => a.name.localeCompare(b.name)) }
      })
      .filter((r) => r.people.length)
    // Someone outside the picked departments (a DE) still gets their own projects for Just me:
    // every project they are on the team of, and every project they are booked on, with the
    // first to last day of their own bookings there
    const meId = getCurrentUserId()
    const me = meId ? db.users.find((u) => u.id === meId && !u.deactivated) : undefined
    if (me && !bookings.some((b) => b.userId === me.id)) {
      const own = bookedSpans(db.assignments.filter((a) => a.userId === me.id))
      const roleOf = new Map<Id, ProjectRole>()
      for (const m of db.projectMembers)
        if (m.userId === me.id && m.role !== 'viewer' && m.role !== 'client' && !isInternalProject(m.projectId)) roleOf.set(m.projectId, m.role)
      for (const id of new Set([...roleOf.keys(), ...own.keys()])) {
        const p = db.projects.find((x) => x.id === id)
        if (!p || isInternalProject(p.id)) continue
        const role = roleOf.get(id) ?? 'de'
        const m = db.projectMembers.find((x) => x.projectId === id && x.userId === me.id && x.role === role) ?? ({} as Pick<ProjectMember, 'start' | 'end'>)
        // Their own bookings say more about their part than the project dates do
        const mineSpan = own.get(id)
        const span = mineSpan && !m.start && !m.end ? { ...mineSpan, custom: false, finished: d365Finished(p) } : projectTeamSpan(p, m, booked.get(id), today)
        bookings.push({ id: `${id}:${me.id}:${role}`, projectId: id, userId: me.id, role, group: 'me', ...span })
      }
      if (bookings.some((b) => b.group === 'me')) roles.push({ key: 'me', label: 'My projects', plural: 'My projects', people: [me], own: true })
    }
  } else {
    for (const m of db.projectMembers) {
      const p = db.projects.find((x) => x.id === m.projectId)
      if (!p || !ROLE_VIEW.some((r) => r.role === m.role)) continue
      const span = memberSpan(p, m)
      bookings.push({ id: `${m.projectId}:${m.userId}:${m.role}`, projectId: p.id, userId: m.userId, role: m.role, group: m.role, ...span, custom: !!(m.start || m.end) })
    }
    roles = ROLE_VIEW.map((r) => {
      const ids = new Set(bookings.filter((b) => b.role === r.role).map((b) => b.userId))
      return { key: r.role, ...r, people: db.users.filter((u) => ids.has(u.id)).sort((a, b) => a.name.localeCompare(b.name)) }
    }).filter((r) => r.people.length)
  }
  const everyone = new Set(bookings.map((b) => b.userId))
  const timeOff = db.users
    .filter((u) => everyone.has(u.id))
    .flatMap((u) => timeOffFor(u, db.timeOff).map((t) => ({ ...t, id: `${t.id}:${u.id}`, userId: u.id })))
  return {
    roles,
    bookings,
    projects: db.projects
      .filter((p) => !isInternalProject(p.id))
      .map((p) => ({
        ...projectRef(db, p.id)!,
        stage: p.stage,
        startDate: p.startDate,
        installDate: p.installDate,
        substantialCompletion: p.substantialCompletion,
        client: p.d365?.customerName ?? db.organizations.find((o) => o.id === p.clientOrgId)?.name ?? null,
        d365Status: p.d365?.status ?? null,
        d365Stage: p.d365?.stage ?? null,
        team: db.projectMembers
          .filter((m) => m.projectId === p.id && m.role !== 'viewer' && m.role !== 'client')
          .flatMap((m) => {
            const u = db.users.find((x) => x.id === m.userId && !x.deactivated)
            return u ? [{ userId: u.id, user: { name: u.name, avatarColor: u.avatarColor, photoPath: u.photoPath }, name: u.name, title: u.title ?? null, role: m.role, eor: !!m.eor }] : []
          }),
      })),
    timeOff,
  }
}
