import { addDays, differenceInCalendarDays, isWeekend, parseISO } from 'date-fns'
import { isoDate, shiftISO } from '@/lib/dates'
import type { Assignment, ISODate, Project, ProjectMember, ProjectRole, Sprint, TimeOff, User, WorkType } from '../types'

/**
 * Pure math for the team schedule: sprint cadence, working days,
 * utilization and conflicts. No store access, so the seed, the api and the
 * screens can all share it and the board can recalculate on every drag.
 */

/** Sprints run every two weeks, Monday to the second Friday, on this cadence. */
export const SPRINT_ANCHOR: ISODate = '2026-01-05'
export const SPRINT_DAYS = 14

/** Monday that starts the sprint holding this date. */
export function sprintStartFor(date: ISODate): ISODate {
  const diff = differenceInCalendarDays(parseISO(date), parseISO(SPRINT_ANCHOR))
  return shiftISO(SPRINT_ANCHOR, Math.floor(diff / SPRINT_DAYS) * SPRINT_DAYS)
}

/**
 * Sprint number within its year, the way the team counts them: the first
 * sprint that starts in a year is Sprint 1. 2026-12-07 is Sprint 25.
 */
export function sprintNumberFor(start: ISODate): number {
  const jan1 = `${start.slice(0, 4)}-01-01`
  let first = sprintStartFor(jan1)
  if (first < jan1) first = shiftISO(first, SPRINT_DAYS)
  return Math.floor(differenceInCalendarDays(parseISO(start), parseISO(first)) / SPRINT_DAYS) + 1
}

export function isWorkday(date: ISODate) {
  return !isWeekend(parseISO(date))
}

/** Weekdays from start to end, inclusive. */
export function workdaysBetween(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = []
  const n = differenceInCalendarDays(parseISO(end), parseISO(start))
  for (let i = 0; i <= n; i++) {
    const d = isoDate(addDays(parseISO(start), i))
    if (isWorkday(d)) out.push(d)
  }
  return out
}

/** Duration in working days, the "5d" column. */
export function durationDays(range: { start: ISODate; end: ISODate }): number {
  return workdaysBetween(range.start, range.end).length
}

/** The first weekday on or after a date. */
export function nextWorkday(date: ISODate): ISODate {
  let d = date
  while (!isWorkday(d)) d = shiftISO(d, 1)
  return d
}

/** End date for a task that starts on start and runs n working days. */
export function endAfterWorkdays(start: ISODate, days: number): ISODate {
  let d = nextWorkday(start)
  let left = Math.max(1, Math.round(days)) - 1
  while (left > 0) {
    d = shiftISO(d, 1)
    if (isWorkday(d)) left--
  }
  return d
}

const GENERIC = new Set(['Church', 'Center', 'Campus', 'Worship', 'Performing', 'Community', 'Convention', 'Music', 'Theater', 'University', 'Chapel', 'Broadcast', 'Hall', 'Expansion', 'Upgrade', 'Refresh'])

/** Short project name used in task titles, the way people say it: "Harbor Point", "Keystone", "Northgate Arena". */
export function projectShortName(p: Pick<Project, 'name'>): string {
  const words = p.name.split(' ')
  const cut = words.findIndex((w, i) => i > 0 && GENERIC.has(w))
  return words.slice(0, cut === -1 ? Math.min(2, words.length) : Math.min(cut, 3)).join(' ')
}

/** "Harbor Point - CD DI", the way the Smartsheet names a row. */
export function taskTitle(project: Pick<Project, 'name'> | null | undefined, workType: WorkType, detail?: string) {
  const base = project ? `${projectShortName(project)} - ${workType}` : workType
  return detail ? `${base} ${detail}` : base
}

// ---------- Utilization ----------

type Booking = Pick<Assignment, 'id' | 'userId' | 'start' | 'end' | 'allocation'> & NoTravelFields

type NoTravelFields = { workType?: WorkType }

/**
 * A "No travel" entry (work type No Travel): the person is around but can't
 * go on site, so they can still be booked for remote work. They draw like
 * time off and never count toward % booked or conflicts.
 */
export function isNoTravel(b: NoTravelFields): boolean {
  return b.workType === 'No Travel'
}

/** A name that says the person can't travel: "No Travel", "Andy - No Travel", "Can't travel". */
export function saysNoTravel(title: string | null | undefined): boolean {
  return /\b(no|can['\u2019]?t|cannot|can not|unable to)\s+travel/i.test(title ?? '')
}

/** Bookings that use up someone's time: everything except No travel entries. */
export function loadBookings<T extends NoTravelFields>(bookings: T[]): T[] {
  return bookings.filter((b) => !isNoTravel(b))
}
type Person = Pick<User, 'id' | 'holidaySet'>

/** Time off that applies to one person: their own PTO plus their holiday set. */
export function offFor(user: Person, timeOff: TimeOff[]): TimeOff[] {
  return timeOff.filter((t) => t.userId === user.id || (t.userId === null && t.holidaySet === user.holidaySet))
}

export interface Utilization {
  /** Working days the person can work in the range */
  availableDays: number
  /** Working days lost to PTO and holidays */
  daysOff: number
  /** Allocation weighted days booked on available days */
  bookedDays: number
  /** Available days with nothing booked */
  openDays: number
  /** bookedDays / availableDays, as a percent */
  pct: number
  /** Days where the person is booked past 100 percent */
  overDays: ISODate[]
}

/**
 * Utilization for one person over a range: what the sprint rollups, the
 * row badges and the team headers show. Recomputed from the live list of
 * bookings, so it changes the moment a bar moves.
 */
export function utilizationFor(user: Person, range: { start: ISODate; end: ISODate }, bookings: Booking[], timeOff: TimeOff[]): Utilization {
  const off = offFor(user, timeOff)
  const mine = loadBookings(bookings).filter((b) => b.userId === user.id && b.start <= range.end && range.start <= b.end)
  let available = 0
  let booked = 0
  let open = 0
  const overDays: ISODate[] = []
  const days = workdaysBetween(range.start, range.end)
  for (const d of days) {
    if (off.some((t) => t.start <= d && d <= t.end)) continue
    available++
    let load = 0
    for (const b of mine) if (b.start <= d && d <= b.end) load += b.allocation / 100
    booked += load
    if (load === 0) open++
    if (load > 1.001) overDays.push(d)
  }
  return {
    availableDays: available,
    daysOff: days.length - available,
    bookedDays: Math.round(booked * 100) / 100,
    openDays: open,
    pct: available ? Math.round((booked / available) * 100) : 0,
    overDays,
  }
}

/** Sum of several people's utilization, for team and sprint rollups. */
export function rollup(list: Utilization[]): Utilization {
  const availableDays = list.reduce((s, u) => s + u.availableDays, 0)
  const bookedDays = Math.round(list.reduce((s, u) => s + u.bookedDays, 0) * 100) / 100
  return {
    availableDays,
    daysOff: list.reduce((s, u) => s + u.daysOff, 0),
    bookedDays,
    openDays: list.reduce((s, u) => s + u.openDays, 0),
    pct: availableDays ? Math.round((bookedDays / availableDays) * 100) : 0,
    overDays: list.flatMap((u) => u.overDays),
  }
}

// ---------- Conflicts ----------

export type ConflictKind = 'overbooked' | 'timeOff'

export interface Conflict {
  kind: ConflictKind
  userId: string
  /** Bookings involved */
  assignmentIds: string[]
  start: ISODate
  end: ISODate
  /** "Booked 150% on Dec 14 to Dec 15" */
  message: string
}

const shortDate = (d: ISODate) => {
  const [, m, day] = d.split('-').map(Number)
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${day}`
}
const spanText = (a: ISODate, b: ISODate) => (a === b ? shortDate(a) : `${shortDate(a)} to ${shortDate(b)}`)

/** Group consecutive working days into ranges. */
function runs(days: ISODate[]): [ISODate, ISODate][] {
  const out: [ISODate, ISODate][] = []
  for (const d of [...days].sort()) {
    const last = out.at(-1)
    if (last && workdaysBetween(last[1], d).length === 2) last[1] = d
    else out.push([d, d])
  }
  return out
}

/**
 * Everything wrong with a person's plan in a range: days booked past 100
 * percent, and work booked on PTO. Holidays are not flagged: everyone
 * expects the office to be closed and the work to slide.
 */
export function findConflicts(
  people: Person[],
  range: { start: ISODate; end: ISODate },
  bookings: Booking[],
  timeOff: TimeOff[],
): Conflict[] {
  const out: Conflict[] = []
  for (const user of people) {
    const mine = loadBookings(bookings).filter((b) => b.userId === user.id && b.start <= range.end && range.start <= b.end)
    if (!mine.length) continue
    const pto = timeOff.filter((t) => t.userId === user.id && t.type !== 'Holiday')
    const holidays = offFor(user, timeOff).filter((t) => t.type === 'Holiday')
    const days = workdaysBetween(range.start, range.end).filter((d) => !holidays.some((h) => h.start <= d && d <= h.end))

    const over: ISODate[] = []
    const onPto = new Map<string, ISODate[]>()
    for (const d of days) {
      const here = mine.filter((b) => b.start <= d && d <= b.end)
      const isPto = pto.some((t) => t.start <= d && d <= t.end)
      if (isPto) {
        for (const b of here) onPto.set(b.id, [...(onPto.get(b.id) ?? []), d])
        continue
      }
      if (here.reduce((s, b) => s + b.allocation, 0) > 100) over.push(d)
    }
    for (const [s, e] of runs(over)) {
      const ids = mine.filter((b) => b.start <= e && s <= b.end).map((b) => b.id)
      const peak = Math.max(
        ...workdaysBetween(s, e).map((d) => mine.filter((b) => b.start <= d && d <= b.end).reduce((t, b) => t + b.allocation, 0)),
      )
      out.push({ kind: 'overbooked', userId: user.id, assignmentIds: ids, start: s, end: e, message: `Booked ${peak}% on ${spanText(s, e)}` })
    }
    for (const [id, d] of onPto) {
      for (const [s, e] of runs(d))
        out.push({ kind: 'timeOff', userId: user.id, assignmentIds: [id], start: s, end: e, message: `Booked during PTO on ${spanText(s, e)}` })
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start))
}

// ---------- Project roles over time ----------

/** The roles the Teams view shows, in order. */
export const ROLE_VIEW: { role: ProjectRole; label: string; plural: string }[] = [
  { role: 'pm', label: 'Project manager', plural: 'Project managers' },
  { role: 'de', label: 'Design engineer', plural: 'Design engineers' },
  { role: 'programmer', label: 'Programmer', plural: 'Programmers' },
  { role: 'lead', label: 'Onsite lead', plural: 'Onsite leads' },
  { role: 'installer', label: 'Installer', plural: 'Installers' },
]

/**
 * When someone is expected on a project, by role, from the project dates.
 * PMs run start to closeout, DEs carry design into the first week of install,
 * leads arrive a week before install, installers run install to punch.
 */
export function defaultRoleSpan(
  project: Pick<Project, 'startDate' | 'installDate' | 'substantialCompletion'>,
  role: ProjectRole,
): { start: ISODate; end: ISODate } {
  const { startDate: s, installDate: i, substantialCompletion: c } = project
  switch (role) {
    case 'pm':
      return { start: s, end: shiftISO(c, 21) }
    case 'de':
      return { start: s, end: shiftISO(i, 7) }
    case 'programmer':
      return { start: shiftISO(i, -21), end: c }
    case 'lead':
      return { start: shiftISO(i, -7), end: c }
    case 'installer':
      return { start: i, end: shiftISO(c, -7) }
    default:
      return { start: s, end: c }
  }
}

export function memberSpan(project: Pick<Project, 'startDate' | 'installDate' | 'substantialCompletion'>, m: Pick<ProjectMember, 'role' | 'start' | 'end'>) {
  const d = defaultRoleSpan(project, m.role)
  return { start: m.start ?? d.start, end: m.end ?? d.end }
}

/**
 * The sprint calendar around a date: half a year back and a year ahead. The beta builds it
 * from the cadence instead of storing it, so it never runs out.
 */
export function sprintsAround(today: ISODate, back = 13, ahead = 26): Sprint[] {
  const current = sprintStartFor(today)
  const out: Sprint[] = []
  for (let i = -back; i <= ahead; i++) {
    const start = shiftISO(current, i * SPRINT_DAYS)
    out.push({ id: `s-${start}`, number: sprintNumberFor(start), start, end: shiftISO(start, 11) })
  }
  return out
}
