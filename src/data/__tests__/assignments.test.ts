import {
  checkOverbooking,
  createAssignment,
  defaultBookingRange,
  deleteAssignment,
  getAssignmentActivity,
  moveAssignment,
  overbookedWeeks,
  overbookingMessage,
  resizeAssignment,
  resizeRange,
  restoreAssignment,
  shiftRange,
  signInAs,
  updateAssignment,
} from '../api'
import { read, resetDemo } from '../store'
import type { TimeOff } from '../types'

const DANA = 'u-dana-whitfield'
const JORDAN = 'u-jordan-pike'
const PROJECT = 'p-p-1042'

// A clear stretch far from the seed so loads are predictable
const MON = '2028-03-06'
const FRI = '2028-03-10'

async function setup() {
  resetDemo()
  await signInAs(DANA)
}

const book = (over: Partial<Parameters<typeof createAssignment>[0]> = {}) =>
  createAssignment({ userId: JORDAN, projectId: PROJECT, workType: 'CD DI', start: MON, end: FRI, allocation: 100, onSite: false, ...over })

describe('range helpers', () => {
  it('shifts a whole booking by days', () => {
    expect(shiftRange({ start: MON, end: FRI }, 7)).toEqual({ start: '2028-03-13', end: '2028-03-17' })
    expect(shiftRange({ start: MON, end: FRI }, -2)).toEqual({ start: '2028-03-04', end: '2028-03-08' })
  })

  it('resizes one edge and never past the other', () => {
    expect(resizeRange({ start: MON, end: FRI }, 'end', 3)).toEqual({ start: MON, end: '2028-03-13' })
    expect(resizeRange({ start: MON, end: FRI }, 'start', -1)).toEqual({ start: '2028-03-05', end: FRI })
    expect(resizeRange({ start: MON, end: FRI }, 'end', -10)).toEqual({ start: MON, end: MON })
    expect(resizeRange({ start: MON, end: FRI }, 'start', 10)).toEqual({ start: FRI, end: FRI })
  })

  it('suggests the clicked day to Friday, skipping weekends', () => {
    expect(defaultBookingRange('2028-03-08')).toEqual({ start: '2028-03-08', end: FRI })
    expect(defaultBookingRange('2028-03-11')).toEqual({ start: '2028-03-13', end: '2028-03-17' })
    expect(defaultBookingRange(FRI)).toEqual({ start: FRI, end: FRI })
  })
})

describe('over booking check', () => {
  const user = { id: 'u1', holidaySet: 'US' as const }
  const existing = [{ id: 'a1', userId: 'u1', start: MON, end: FRI, allocation: 60 }]

  it('flags weeks that go past 100 percent', () => {
    const weeks = overbookedWeeks(user, { start: MON, end: FRI, allocation: 50 }, existing, [])
    expect(weeks).toHaveLength(1)
    expect(weeks[0]).toMatchObject({ weekStart: MON, loadPct: 110 })
    expect(overbookingMessage(weeks)).toBe('Over booked 110% the week of Mar 6')
  })

  it('passes a booking that fits', () => {
    expect(overbookedWeeks(user, { start: MON, end: FRI, allocation: 40 }, existing, [])).toEqual([])
    expect(overbookingMessage([])).toBeNull()
  })

  it('does not count the booking being edited twice', () => {
    expect(overbookedWeeks(user, { id: 'a1', start: MON, end: FRI, allocation: 100 }, existing, [])).toEqual([])
  })

  it('counts holidays against capacity', () => {
    const holiday: TimeOff = { id: 'h', userId: null, holidaySet: 'US', type: 'Holiday', label: 'Holiday', start: MON, end: MON }
    // 60% on the four working days plus 50% is over, and capacity is four days
    const weeks = overbookedWeeks(user, { start: MON, end: FRI, allocation: 50 }, existing, [holiday])
    expect(weeks[0]).toMatchObject({ availableDays: 4, loadPct: 110 })
  })

  it('summarizes several weeks', () => {
    const weeks = overbookedWeeks(user, { start: MON, end: '2028-03-17', allocation: 100 }, [{ ...existing[0], end: '2028-03-17' }], [])
    expect(overbookingMessage(weeks)).toBe('Over booked 2 weeks, up to 160%')
  })

  it('checks against the live store', async () => {
    await setup()
    await book({ allocation: 80 })
    expect(await checkOverbooking({ userId: JORDAN, start: MON, end: FRI, allocation: 50 })).toHaveLength(1)
    expect(await checkOverbooking({ userId: JORDAN, start: MON, end: FRI, allocation: 20 })).toHaveLength(0)
  })
})

describe('createAssignment', () => {
  beforeEach(setup)

  it('saves the booking, audits it and tells the person', async () => {
    const { assignment, overbooked } = await book({ onSite: true })
    expect(overbooked).toEqual([])
    const db = read()
    expect(db.assignments.find((a) => a.id === assignment.id)).toMatchObject({ title: 'Grace Fellowship - CD DI', status: 'Planned', requestedById: DANA })
    expect(db.activity.find((e) => e.entityId === assignment.id)).toMatchObject({ entity: 'assignment', action: 'created', actorId: DANA })
    const n = db.notifications.find((x) => x.userId === JORDAN && x.event === 'assignment.booked' && x.link.includes(assignment.id))
    expect(n?.title).toBe('You are booked on Grace Fellowship - CD DI')
    expect(n?.body).toContain('on site')
    expect(db.outbox.some((m) => m.event === 'assignment.booked' && m.link.includes(assignment.id))).toBe(true)
  })

  it('never notifies the person booking themselves', async () => {
    const before = read().notifications.length
    await book({ userId: DANA })
    expect(read().notifications.length).toBe(before)
  })

  it('returns the weeks it over books', async () => {
    await book({ allocation: 70 })
    const { overbooked } = await book({ allocation: 50, workType: 'CD IFC' })
    expect(overbooked.map((w) => w.loadPct)).toEqual([120])
  })

  it('rejects bad dates and allocation', async () => {
    await expect(book({ end: '2028-03-01' })).rejects.toThrow('End date is before the start date')
    await expect(book({ allocation: 0 })).rejects.toThrow('Allocation must be between 5 and 100 percent')
    await expect(book({ projectId: 'nope' })).rejects.toThrow('Unknown project')
  })
})

describe('changing a booking', () => {
  beforeEach(setup)

  it('moves a bar, keeps its length, and audits old and new dates', async () => {
    const { assignment } = await book()
    const { assignment: moved } = await moveAssignment(assignment.id, 7)
    expect(moved).toMatchObject({ start: '2028-03-13', end: '2028-03-17' })
    const log = await getAssignmentActivity(assignment.id)
    const start = log.find((e) => e.action === 'moved' && e.field === 'start')
    expect(start).toMatchObject({ oldValue: MON, newValue: '2028-03-13', actorName: 'Dana Whitfield' })
    const n = read().notifications.find((x) => x.userId === JORDAN && x.event === 'assignment.changed')
    expect(n?.title).toBe('Grace Fellowship - CD DI moved')
    expect(n?.body).toContain('now Mar 13 to Mar 17, was Mar 6 to Mar 10')
  })

  it('resizes an edge and logs it as a date change', async () => {
    const { assignment } = await book()
    const { assignment: longer } = await resizeAssignment(assignment.id, 'end', 3)
    expect(longer.end).toBe('2028-03-13')
    const log = await getAssignmentActivity(assignment.id)
    expect(log.filter((e) => e.action === 'resized')).toHaveLength(1)
    expect(read().notifications.find((x) => x.event === 'assignment.changed' && x.userId === JORDAN)?.title).toBe('Grace Fellowship - CD DI dates changed')
  })

  it('hands a booking to someone else and tells both people', async () => {
    const { assignment } = await book()
    await updateAssignment(assignment.id, { userId: 'u-wes-harlan' })
    const db = read()
    expect(db.notifications.find((x) => x.userId === JORDAN && x.event === 'assignment.removed')?.body).toContain('to Wes Harlan')
    expect(db.notifications.find((x) => x.userId === 'u-wes-harlan' && x.event === 'assignment.booked')).toBeTruthy()
  })

  it('does nothing when nothing changed', async () => {
    const { assignment } = await book()
    const count = read().activity.length
    await updateAssignment(assignment.id, { start: MON, end: FRI })
    expect(read().activity.length).toBe(count)
  })

  it('removes a booking and can put it back', async () => {
    const { assignment } = await book()
    const removed = await deleteAssignment(assignment.id)
    expect(read().assignments.some((a) => a.id === assignment.id)).toBe(false)
    expect(read().notifications.find((x) => x.userId === JORDAN && x.event === 'assignment.removed')?.title).toBe('Booking removed: Grace Fellowship - CD DI')
    await restoreAssignment(removed)
    expect(read().assignments.find((a) => a.id === assignment.id)).toMatchObject({ start: MON, end: FRI })
    const actions = (await getAssignmentActivity(assignment.id)).map((e) => e.action)
    expect(actions).toEqual(expect.arrayContaining(['created', 'deleted', 'restored']))
  })
})
