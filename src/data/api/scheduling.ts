import { addDays, differenceInCalendarDays, isWeekend, parseISO, startOfWeek } from 'date-fns'
import { isoDate, todayISO } from '@/lib/dates'
import { latency, read } from '../store'
import type { Assignment, DemoDatabase, Id, ISODate, Project, Region, Sprint, TimeOff, User, WorkType } from '../types'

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

export interface ScheduledAssignment extends Assignment {
  project: Pick<Project, 'id' | 'code' | 'name' | 'number' | 'color'>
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
  people: User[]
  assignments: ScheduledAssignment[]
  /** PTO plus holidays expanded per person, so the board can draw them directly */
  timeOff: (TimeOff & { userId: Id })[]
  /** loads[userId][weekStart] */
  loads: Record<Id, Record<ISODate, WeekLoad>>
  projects: Pick<Project, 'id' | 'code' | 'name' | 'number' | 'color'>[]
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
  assignments: Pick<Assignment, 'userId' | 'start' | 'end' | 'allocation'>[],
  timeOff: TimeOff[],
): WeekLoad {
  const monday = weekStartOf(weekStart)
  const days = Array.from({ length: 5 }, (_, i) => isoDate(addDays(parseISO(monday), i)))
  const off = timeOffFor(user, timeOff)
  const isOff = (d: ISODate) => off.some((t) => t.start <= d && d <= t.end)
  const working = days.filter((d) => !isOff(d))
  const mine = assignments.filter((a) => a.userId === user.id)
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

/** People who show on the board: anyone with scheduled work. */
function schedulablePeople(db: DemoDatabase): User[] {
  const ids = new Set(db.assignments.map((a) => a.userId))
  return db.users.filter((u) => ids.has(u.id))
}

function projectRef(db: DemoDatabase, id: Id) {
  const p = db.projects.find((x) => x.id === id)!
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    number: p.number,
    color: p.color,
  }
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
 * Everything the people board needs in one call. Defaults to the full sprint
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

  const people = schedulablePeople(db).sort((a, b) => a.name.localeCompare(b.name))
  const assignments = applyFilters(db, db.assignments, span).map((a) => ({
    ...a,
    project: projectRef(db, a.projectId),
  }))
  const timeOff = people.flatMap((u) =>
    timeOffFor(u, db.timeOff)
      .filter((t) => overlaps(t, span))
      .map((t) => ({ ...t, id: `${t.id}:${u.id}`, userId: u.id })),
  )

  const loads: ScheduleBoard['loads'] = {}
  for (const u of people) {
    const mine = db.assignments.filter((a) => a.userId === u.id)
    const off = timeOffFor(u, db.timeOff)
    loads[u.id] = Object.fromEntries(weeks.map((w) => [w, computeWeekLoad(u, w, mine, off)]))
  }

  return {
    start,
    end,
    weeks,
    sprints: sprints.filter((s) => overlaps(s, span)),
    people,
    assignments,
    timeOff,
    loads,
    projects: db.projects.map((p) => projectRef(db, p.id)),
  }
}
