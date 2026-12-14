import { formatDate } from '@/lib/dates'
import { latency, newId, read, write } from '../store'
import type { DemoDatabase, Id, ISODate, TimeOff, TimeOffType, User } from '../types'
import { notify } from './notify'
import { requireCurrentUser, getCurrentUser } from './session'
import { viewRoleOf } from './viewScope'

/**
 * Who can change the team schedule. Managers book and move work: leaders
 * (admins, directors) for everyone, team leads for the people on their teams.
 * Everyone else adds their own time off, updates progress on their own tasks
 * and asks a manager to move their bookings.
 */

type RightsDb = Pick<DemoDatabase, 'teams' | 'projects' | 'users'>

export interface BookingRights {
  /** Can change anyone's bookings */
  all: boolean
  /** People whose bookings this person can change. Empty when all is true. */
  people: Set<Id>
}

export function bookingRightsFor(db: RightsDb, user: User | null): BookingRights {
  if (!user) return { all: false, people: new Set() }
  if (viewRoleOf(user, db) === 'leader') return { all: true, people: new Set() }
  const led = new Set(db.teams.filter((t) => t.leadId === user.id).map((t) => t.id))
  if (!led.size) return { all: false, people: new Set() }
  const people = new Set(db.users.filter((u) => u.teamId && led.has(u.teamId)).map((u) => u.id))
  people.add(user.id)
  return { all: false, people }
}

export function canManageBookingsFor(rights: BookingRights, userId: Id): boolean {
  return rights.all || rights.people.has(userId)
}

/** True when this person manages anyone's bookings at all */
export function isScheduleManager(rights: BookingRights): boolean {
  return rights.all || rights.people.size > 0
}

export const MANAGERS_ONLY = 'Only a manager can change this booking. Ask to move it instead.'

/** Throws unless the user can change bookings for every person listed */
export function requireBookingRights(db: RightsDb, user: User, userIds: Id[]) {
  const rights = bookingRightsFor(db, user)
  if (!userIds.every((id) => canManageBookingsFor(rights, id))) throw new Error(MANAGERS_ONLY)
}

/** The managers who hear about someone's time off and move requests: their team lead, else the directors */
export function managersOf(db: RightsDb, userId: Id): Id[] {
  const person = db.users.find((u) => u.id === userId)
  const lead = person?.teamId ? db.teams.find((t) => t.id === person.teamId)?.leadId : undefined
  if (lead && lead !== userId) return [lead]
  return db.users.filter((u) => /director/i.test(u.title)).map((u) => u.id)
}

export interface MyBookingRights {
  all: boolean
  people: Id[]
  manager: boolean
}

export async function getMyBookingRights(): Promise<MyBookingRights> {
  await latency()
  const rights = bookingRightsFor(read(), getCurrentUser())
  return { all: rights.all, people: [...rights.people], manager: isScheduleManager(rights) }
}

// ---------- Time off ----------

export const SELF_TIME_OFF_TYPES: TimeOffType[] = ['PTO', 'Comp']

export interface TimeOffInput {
  userId: Id
  type: TimeOffType
  label?: string
  start: ISODate
  end: ISODate
}

export function validateTimeOff(input: Pick<TimeOffInput, 'type' | 'start' | 'end'>): string | null {
  if (!SELF_TIME_OFF_TYPES.includes(input.type)) return 'Pick PTO or comp time'
  if (!input.start || !input.end) return 'Pick both dates'
  if (input.end < input.start) return 'End date is before the start date'
  return null
}

const spanText = (t: Pick<TimeOff, 'start' | 'end'>) =>
  t.start === t.end ? formatDate(t.start, 'MMM d') : `${formatDate(t.start, 'MMM d')} to ${formatDate(t.end, 'MMM d')}`

/** Anyone can add their own PTO or comp time. Managers can add it for their people. */
export async function addTimeOff(input: TimeOffInput): Promise<TimeOff> {
  await latency()
  const me = requireCurrentUser()
  const error = validateTimeOff(input)
  if (error) throw new Error(error)
  return write((db) => {
    const person = db.users.find((u) => u.id === input.userId)
    if (!person) throw new Error('Unknown person')
    if (person.id !== me.id) requireBookingRights(db, me, [person.id])
    const t: TimeOff = {
      id: newId('to'),
      userId: person.id,
      holidaySet: null,
      type: input.type,
      label: input.label?.trim() || input.type,
      start: input.start,
      end: input.end,
    }
    db.timeOff.push(t)
    db.activity.push({
      id: newId('act'),
      entity: 'timeOff',
      entityId: t.id,
      projectId: null,
      actorId: me.id,
      action: 'created',
      newValue: `${person.name}, ${t.label}, ${spanText(t)}`,
      at: new Date().toISOString(),
    })
    const hit = db.assignments.filter((a) => a.userId === person.id && a.start <= t.end && t.start <= a.end)
    notify(db, {
      event: 'timeOff.added',
      recipientIds: [...new Set([...managersOf(db, person.id), person.id])],
      actorId: me.id,
      title: `${person.name} is out ${spanText(t)}`,
      body: `${t.label}${hit.length ? `. Overlaps ${hit.length === 1 ? hit[0].title : `${hit.length} bookings`}.` : '.'}`,
      link: `/schedule?person=${person.id}&sprint=${t.start}`,
      projectId: null,
    })
    return { ...t }
  })
}

/** Remove PTO or comp time. Holidays belong to the company calendar and stay. */
export async function removeTimeOff(id: Id): Promise<TimeOff> {
  await latency()
  const me = requireCurrentUser()
  return write((db) => {
    const idx = db.timeOff.findIndex((t) => t.id === id)
    if (idx === -1) throw new Error('Time off not found')
    const t = db.timeOff[idx]
    if (!t.userId || t.type === 'Holiday') throw new Error('Holidays come from the company calendar')
    if (t.userId !== me.id) requireBookingRights(db, me, [t.userId])
    db.timeOff.splice(idx, 1)
    const person = db.users.find((u) => u.id === t.userId)
    db.activity.push({
      id: newId('act'),
      entity: 'timeOff',
      entityId: t.id,
      projectId: null,
      actorId: me.id,
      action: 'deleted',
      oldValue: `${person?.name ?? ''}, ${t.label}, ${spanText(t)}`,
      at: new Date().toISOString(),
    })
    return { ...t }
  })
}

/** Change the dates, type or label of PTO or comp time. Same rights as adding it. */
export async function updateTimeOff(id: Id, input: Omit<TimeOffInput, 'userId'>): Promise<TimeOff> {
  await latency()
  const me = requireCurrentUser()
  const error = validateTimeOff(input)
  if (error) throw new Error(error)
  return write((db) => {
    const t = db.timeOff.find((x) => x.id === id)
    if (!t) throw new Error('Time off not found')
    if (!t.userId || t.type === 'Holiday') throw new Error('Holidays come from the company calendar')
    if (t.userId !== me.id) requireBookingRights(db, me, [t.userId])
    const person = db.users.find((u) => u.id === t.userId)
    const before = `${person?.name ?? ''}, ${t.label}, ${spanText(t)}`
    t.type = input.type
    t.label = input.label?.trim() || input.type
    t.start = input.start
    t.end = input.end
    db.activity.push({
      id: newId('act'),
      entity: 'timeOff',
      entityId: t.id,
      projectId: null,
      actorId: me.id,
      action: 'updated',
      oldValue: before,
      newValue: `${person?.name ?? ''}, ${t.label}, ${spanText(t)}`,
      at: new Date().toISOString(),
    })
    return { ...t }
  })
}

/** One person's PTO or comp time, as saved now. Undo reads it before a change. */
export async function getTimeOff(id: Id): Promise<TimeOff | null> {
  await latency()
  const t = read().timeOff.find((x) => x.id === id)
  return t ? { ...t } : null
}

/** Undo a removal: put the same PTO or comp time back with its id. Same rights as adding it. */
export async function restoreTimeOff(t: TimeOff): Promise<TimeOff> {
  await latency()
  const me = requireCurrentUser()
  const error = validateTimeOff(t)
  if (error) throw new Error(error)
  return write((db) => {
    if (db.timeOff.some((x) => x.id === t.id)) return { ...t }
    const person = db.users.find((u) => u.id === t.userId)
    if (!t.userId || !person) throw new Error('Unknown person')
    if (person.id !== me.id) requireBookingRights(db, me, [person.id])
    db.timeOff.push({ ...t, holidaySet: null })
    db.activity.push({
      id: newId('act'),
      entity: 'timeOff',
      entityId: t.id,
      projectId: null,
      actorId: me.id,
      action: 'restored',
      newValue: `${person.name}, ${t.label}, ${spanText(t)}`,
      at: new Date().toISOString(),
    })
    return { ...t }
  })
}

/** Upcoming PTO and comp time for one person, soonest first */
export async function listMyTimeOff(userId?: Id): Promise<TimeOff[]> {
  await latency()
  const db = read()
  const id = userId ?? getCurrentUser()?.id
  return db.timeOff.filter((t) => t.userId === id && t.type !== 'Holiday').sort((a, b) => a.start.localeCompare(b.start))
}
