import { addDays, parseISO } from 'date-fns'
import { formatDate, isoDate, todayISO } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { Assignment, DemoDatabase, Id, ISODate, Region, Sprint, TimeOff, User, WorkType } from '../types'
import { computeWeekLoad, projectRef, timeOffFor, weekStartOf, weeksBetween, type DateRange } from './scheduling'
import { requireCurrentUser } from './session'
import { loadBookings } from './scheduleMath'
import { projectRefOf } from '@/lib/projectRef'

/**
 * Capacity: the heat map (person by sprint), find who is free, and the Monday
 * "your sprint" summary. Capacity counts weekdays only. Holidays and PTO take
 * days out of capacity, and work booked on those days does not count.
 */

export interface RangeLoad {
  /** Weekdays in the range */
  workdays: number
  /** Weekdays the person can work after holidays and PTO */
  availableDays: number
  /** Weekdays lost to holidays and PTO */
  daysOff: number
  /** Allocation weighted days booked on available days */
  bookedDays: number
  /** bookedDays / availableDays as a percent. 0 when nobody can work. */
  loadPct: number
}

export type LoadTone = 'out' | 'free' | 'light' | 'busy' | 'over'

type Booking = Pick<Assignment, 'userId' | 'start' | 'end' | 'allocation'> & { workType?: WorkType }

function weekdaysIn(range: DateRange): ISODate[] {
  const out: ISODate[] = []
  for (let d = parseISO(range.start); isoDate(d) <= range.end; d = addDays(d, 1)) {
    const day = d.getDay()
    if (day !== 0 && day !== 6) out.push(isoDate(d))
  }
  return out
}

/**
 * Load over any date range: a sprint, a partial week, a request's dates.
 * Overlapping assignments add up, so two 100% bookings on the same day read 200%.
 */
export function computeRangeLoad(user: Pick<User, 'id' | 'holidaySet'>, range: DateRange, assignments: Booking[], timeOff: TimeOff[]): RangeLoad {
  const days = weekdaysIn(range)
  const off = timeOffFor(user, timeOff)
  const working = days.filter((d) => !off.some((t) => t.start <= d && d <= t.end))
  const mine = loadBookings(assignments).filter((a) => a.userId === user.id && a.start <= range.end && range.start <= a.end)
  let booked = 0
  for (const d of working) for (const a of mine) if (a.start <= d && d <= a.end) booked += a.allocation / 100
  const availableDays = working.length
  return {
    workdays: days.length,
    availableDays,
    daysOff: days.length - availableDays,
    bookedDays: Math.round(booked * 100) / 100,
    loadPct: availableDays ? Math.round((booked / availableDays) * 100) : 0,
  }
}

/** Heat map color band. Orange over 80, red over 100, grey when out the whole time. */
export function loadTone(load: Pick<RangeLoad, 'availableDays' | 'loadPct'>): LoadTone {
  if (load.availableDays === 0) return 'out'
  if (load.loadPct > 100) return 'over'
  if (load.loadPct > 80) return 'busy'
  if (load.loadPct === 0) return 'free'
  return 'light'
}

export interface HeatCell extends RangeLoad {
  /** The busier of the sprint's two weeks, so a short spike is not averaged away */
  peakWeekPct: number
}

/** One thing in a person's sprint, for the heat map hover */
export interface HeatCellItem {
  id: Id
  kind: 'work' | 'off'
  title: string
  projectCode: string | null
  workType: WorkType | null
  start: ISODate
  end: ISODate
  /** 0 to 100 for work, null for time off */
  allocation: number | null
}

export interface CapacityHeatMap {
  sprints: Sprint[]
  currentSprintId: Id | null
  people: User[]
  /** cells[userId][sprintId] */
  cells: Record<Id, Record<Id, HeatCell>>
  /** items[userId][sprintId]: the work and time off in that sprint, by start date */
  items: Record<Id, Record<Id, HeatCellItem[]>>
}

export function heatCellItems(sprint: Pick<Sprint, 'start' | 'end'>, assignments: Assignment[], off: TimeOff[], projectCode: (id: Id | null) => string | null): HeatCellItem[] {
  const inSprint = (r: { start: ISODate; end: ISODate }) => r.start <= sprint.end && sprint.start <= r.end
  const work: HeatCellItem[] = assignments.filter(inSprint).map((a) => ({
    id: a.id,
    kind: 'work',
    title: a.title,
    projectCode: projectCode(a.projectId),
    workType: a.workType,
    start: a.start,
    end: a.end,
    allocation: a.allocation,
  }))
  const away: HeatCellItem[] = off
    .filter(inSprint)
    .map((t) => ({ id: t.id, kind: 'off', title: t.label || t.type, projectCode: null, workType: null, start: t.start, end: t.end, allocation: null }))
  return [...work, ...away].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title))
}

/** People on the schedule: anyone with booked work. */
function scheduledPeople(db: DemoDatabase): User[] {
  const ids = new Set(db.assignments.map((a) => a.userId))
  return db.users.filter((u) => ids.has(u.id)).sort((a, b) => a.name.localeCompare(b.name))
}

export function heatCell(user: User, sprint: Sprint, assignments: Booking[], timeOff: TimeOff[]): HeatCell {
  const load = computeRangeLoad(user, sprint, assignments, timeOff)
  const weeks = weeksBetween(sprint).map((w) => computeWeekLoad(user, w, assignments, timeOff))
  return { ...load, peakWeekPct: Math.max(0, ...weeks.map((w) => w.loadPct)) }
}

/**
 * Person by sprint. Defaults to the sprint before this one plus the next
 * `count - 1`, which is the window directors plan in.
 */
export async function getCapacityHeatMap(opts: { count?: number; region?: Region; workType?: WorkType } = {}): Promise<CapacityHeatMap> {
  await latency()
  const db = read()
  const today = todayISO()
  const all = [...db.sprints].sort((a, b) => a.start.localeCompare(b.start))
  let at = all.findIndex((s) => s.end >= today)
  if (at === -1) at = all.length - 1
  const from = Math.max(0, at - 1)
  const sprints = all.slice(from, from + (opts.count ?? 8))
  const current = all.find((s) => s.start <= today && today <= s.end) ?? null
  const people = scheduledPeople(db).filter(
    (u) => (!opts.region || u.region === opts.region) && (!opts.workType || u.skills.includes(opts.workType)),
  )
  const cells: CapacityHeatMap['cells'] = {}
  const items: CapacityHeatMap['items'] = {}
  const code = (id: Id | null) => projectRef(db, id)?.code ?? null
  for (const u of people) {
    const mine = db.assignments.filter((a) => a.userId === u.id)
    const off = timeOffFor(u, db.timeOff)
    cells[u.id] = Object.fromEntries(sprints.map((s) => [s.id, heatCell(u, s, mine, off)]))
    items[u.id] = Object.fromEntries(sprints.map((s) => [s.id, heatCellItems(s, mine, off, code)]))
  }
  return { sprints, currentSprintId: current?.id ?? null, people, cells, items }
}

// ---------- Find who is free ----------

export interface FreeQuery {
  start: ISODate
  end: ISODate
  workType?: WorkType
  /** The allocation wanted, 0 to 100. Used to project the load after booking. */
  allocation?: number
  region?: Region
}

export interface FreePerson {
  user: User
  load: RangeLoad
  /** Load if this work were booked on top */
  projectedPct: number
  /** Percent of the range still open, never below 0 */
  roomPct: number
  skillMatch: boolean
  /** Has a working day and stays at or under 100% after booking */
  fits: boolean
}

export function rankFreePeople(db: Pick<DemoDatabase, 'users' | 'assignments' | 'timeOff'>, q: FreeQuery, people: User[]): FreePerson[] {
  const range = { start: q.start, end: q.end }
  const allocation = q.allocation ?? 0
  return people
    .filter((u) => !q.region || u.region === q.region)
    .map((user) => {
      const load = computeRangeLoad(user, range, db.assignments, db.timeOff)
      const projected = allocation
        ? computeRangeLoad(user, range, [...db.assignments, { userId: user.id, start: q.start, end: q.end, allocation }], db.timeOff).loadPct
        : load.loadPct
      return {
        user,
        load,
        projectedPct: projected,
        roomPct: load.availableDays ? Math.max(0, 100 - load.loadPct) : 0,
        skillMatch: !q.workType || user.skills.includes(q.workType),
        fits: load.availableDays > 0 && projected <= 100,
      }
    })
    .sort(
      (a, b) =>
        Number(b.skillMatch) - Number(a.skillMatch) ||
        Number(b.fits) - Number(a.fits) ||
        a.projectedPct - b.projectedPct ||
        b.load.availableDays - a.load.availableDays ||
        a.user.name.localeCompare(b.user.name),
    )
}

/**
 * Everyone on the schedule ranked for a date range: skill matches first,
 * then whoever has the most room. The UI decides whether to hide people
 * without room or without the skill.
 */
export async function findFreePeople(q: FreeQuery): Promise<FreePerson[]> {
  await latency()
  if (!q.start || !q.end || q.end < q.start) return []
  const db = read()
  return rankFreePeople(db, q, scheduledPeople(db))
}

// ---------- Monday "your sprint" summary ----------

function sprintFor(db: DemoDatabase, date: ISODate) {
  return db.sprints.find((s) => s.start <= date && date <= s.end) ?? null
}

/**
 * Builds the Monday email each scheduled person gets: what they are booked on
 * this week, their load, and any days off. Pushes to the outbox directly since
 * it is a scheduled send, not a reaction to someone's change.
 */
export function buildSprintSummaries(db: DemoDatabase, monday: ISODate, at = `${monday}T12:00:00.000Z`): number {
  const weekStart = weekStartOf(monday)
  const week = { start: weekStart, end: isoDate(addDays(parseISO(weekStart), 4)) }
  const sprint = sprintFor(db, weekStart)
  let sent = 0
  for (const user of scheduledPeople(db)) {
    const mine = db.assignments.filter((a) => a.userId === user.id && a.start <= week.end && week.start <= a.end)
    if (!mine.length) continue
    const load = computeRangeLoad(user, week, db.assignments, db.timeOff)
    const off = timeOffFor(user, db.timeOff).filter((t) => t.start <= week.end && week.start <= t.end)
    const project = (id: Id | null) => projectRef(db, id)
    const lines = mine.map((a) => {
      const p = project(a.projectId)
      return `${p?.code ?? 'Internal'} ${a.workType}, ${a.allocation}%${a.onSite ? ', on site' : ''}, through ${formatDate(a.end, 'MMM d')}`
    })
    const offLine = off.length ? ` Out: ${off.map((t) => `${t.label} ${formatDate(t.start, 'MMM d')}`).join(', ')}.` : ''
    db.outbox.unshift({
      id: newId('ob'),
      channel: 'email',
      to: [user.email],
      subject: `Your sprint: ${sprint ? `Sprint ${sprint.number}, ` : ''}week of ${formatDate(weekStart, 'MMM d')}`,
      body: `Good morning ${user.name.split(' ')[0]}. You are at ${load.loadPct}% this week across ${mine.length} ${mine.length === 1 ? 'booking' : 'bookings'}.${offLine}\n\n${lines.join('\n')}`,
      link: '/schedule',
      event: 'schedule.summary',
      createdAt: at,
      digestItems: mine.map((a) => ({ title: a.title, link: a.projectId ? `/projects/${projectRefOf(a.projectId)}` : `/schedule?assignment=${a.id}` })),
    })
    sent += 1
  }
  return sent
}

/** Queues this week's Monday summaries now, so the demo can show what goes out. */
export async function queueSprintSummaries(): Promise<number> {
  await latency()
  requireCurrentUser()
  return write((db) => buildSprintSummaries(db, weekStartOf(todayISO()), new Date().toISOString()))
}
