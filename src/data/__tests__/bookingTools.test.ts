import {
  createAssignment,
  duplicateRange,
  getAssignmentActivity,
  insertAssignment,
  insertEffect,
  placeLike,
  pushRange,
  signInAs,
  splitAssignment,
  splitRanges,
  undoBookingChange,
  redoBookingChange,
} from '../api'
import { read, resetDemo } from '../store'

const DANA = 'u-dana-whitfield'
const JORDAN = 'u-jordan-pike'
const MARCUS = 'u-marcus-bell'
const PROJECT = 'p-p-1042'

// A clear stretch far from the seed: Mar 6 2028 is a Monday
const MON = '2028-03-06'
const FRI = '2028-03-10'
const NEXT_FRI = '2028-03-17'

async function setup() {
  resetDemo()
  await signInAs(DANA)
}

const book = (over: Partial<Parameters<typeof createAssignment>[0]> = {}) =>
  createAssignment({ userId: JORDAN, projectId: PROJECT, workType: 'CD DI', start: MON, end: NEXT_FRI, allocation: 100, onSite: false, ...over })

describe('split and paste ranges', () => {
  it('splits on the day, ending the first piece the working day before', () => {
    expect(splitRanges({ start: MON, end: NEXT_FRI }, '2028-03-08')).toEqual({
      first: { start: MON, end: '2028-03-07' },
      second: { start: '2028-03-08', end: NEXT_FRI },
    })
    // Monday: the first piece ends the Friday before, not on Sunday
    expect(splitRanges({ start: MON, end: NEXT_FRI }, '2028-03-13')?.first.end).toBe(FRI)
    // A weekend day moves to the Monday after
    expect(splitRanges({ start: MON, end: NEXT_FRI }, '2028-03-11')?.second.start).toBe('2028-03-13')
  })

  it('will not split on the first day or outside the booking', () => {
    expect(splitRanges({ start: MON, end: FRI }, MON)).toBeNull()
    expect(splitRanges({ start: MON, end: FRI }, '2028-03-13')).toBeNull()
    expect(splitRanges({ start: MON, end: FRI }, '2028-03-01')).toBeNull()
  })

  it('pastes the same working length and skips weekends', () => {
    expect(placeLike({ start: MON, end: FRI }, '2028-03-08')).toEqual({ start: '2028-03-08', end: '2028-03-14' })
    expect(placeLike({ start: MON, end: FRI }, '2028-03-11')).toEqual({ start: '2028-03-13', end: NEXT_FRI })
  })

  it('duplicates right after the original', () => {
    expect(duplicateRange({ start: MON, end: FRI })).toEqual({ start: '2028-03-13', end: NEXT_FRI })
    expect(duplicateRange({ start: '2028-03-08', end: '2028-03-09' })).toEqual({ start: FRI, end: '2028-03-13' })
  })

  it('pushes by working days', () => {
    expect(pushRange({ start: MON, end: FRI }, 5)).toEqual({ start: '2028-03-13', end: NEXT_FRI })
    expect(pushRange({ start: '2028-03-09', end: FRI }, 2)).toEqual({ start: '2028-03-13', end: '2028-03-14' })
  })
})

describe('splitAssignment', () => {
  beforeEach(setup)

  it('cuts a booking in two and keeps the history on the first piece', async () => {
    const { assignment } = await book()
    const change = await splitAssignment(assignment.id, '2028-03-13')
    const db = read()
    expect(db.assignments.find((a) => a.id === assignment.id)).toMatchObject({ start: MON, end: FRI })
    const second = db.assignments.find((a) => a.id === change.created[0].id)
    expect(second).toMatchObject({ start: '2028-03-13', end: NEXT_FRI, title: assignment.title, userId: JORDAN, status: 'Planned', percentComplete: 0 })
    const history = await getAssignmentActivity(assignment.id)
    expect(history[0]).toMatchObject({ action: 'resized', field: 'end', oldValue: NEXT_FRI, newValue: FRI })
    expect(db.notifications.some((n) => n.userId === JORDAN && /split in two/.test(n.title))).toBe(true)
  })

  it('undo puts it back as one', async () => {
    const { assignment } = await book()
    const change = await splitAssignment(assignment.id, '2028-03-13')
    await undoBookingChange(change)
    const mine = read().assignments.filter((a) => a.userId === JORDAN && a.start >= MON && a.end <= NEXT_FRI)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ id: assignment.id, start: MON, end: NEXT_FRI })
  })

  it('redo after undo splits it again with the same ids', async () => {
    const { assignment } = await book()
    const change = await splitAssignment(assignment.id, '2028-03-13')
    await undoBookingChange(change)
    await redoBookingChange(change)
    const mine = read().assignments.filter((a) => a.userId === JORDAN && a.start >= MON && a.end <= NEXT_FRI)
    expect(mine.map((a) => a.id).sort()).toEqual([assignment.id, change.created[0].id].sort())
    expect(read().assignments.find((a) => a.id === assignment.id)).toMatchObject({ start: MON, end: FRI })
    // Twice is the same as once
    await redoBookingChange(change)
    expect(read().assignments.filter((a) => a.id === change.created[0].id)).toHaveLength(1)
  })

  it('redo is refused for someone who does not manage the person', async () => {
    const { assignment } = await book()
    const change = await splitAssignment(assignment.id, '2028-03-13')
    await undoBookingChange(change)
    await signInAs(MARCUS)
    await expect(redoBookingChange(change)).rejects.toThrow(/manager/i)
  })

  it('only a manager of the person can split', async () => {
    const { assignment } = await book()
    await signInAs(MARCUS)
    await expect(splitAssignment(assignment.id, '2028-03-13')).rejects.toThrow(/manager/i)
  })
})

describe('insertAssignment', () => {
  beforeEach(setup)

  const task = { userId: JORDAN, projectId: null, workType: 'Training' as const, start: '2028-03-08', end: '2028-03-09', allocation: 100, onSite: false }

  it('splits the task and pushes the rest after the new one', async () => {
    const { assignment } = await book()
    const change = await insertAssignment(task, { splitId: assignment.id, push: 'rest' })
    const db = read()
    expect(db.assignments.find((a) => a.id === assignment.id)).toMatchObject({ start: MON, end: '2028-03-07' })
    const [inserted, rest] = change.created
    expect(db.assignments.find((a) => a.id === inserted.id)).toMatchObject({ start: '2028-03-08', end: '2028-03-09', workType: 'Training' })
    // Two working days in, so the rest moves from Wed Mar 8 to Fri Mar 10 and ends two working days later
    expect(db.assignments.find((a) => a.id === rest.id)).toMatchObject({ start: FRI, end: '2028-03-21' })
  })

  it('push later also moves work that starts after the day', async () => {
    const { assignment } = await book()
    const after = await book({ start: '2028-03-20', end: '2028-03-24' })
    const before = await book({ start: '2028-03-01', end: '2028-03-03' })
    await insertAssignment(task, { splitId: assignment.id, push: 'later' })
    const db = read()
    expect(db.assignments.find((a) => a.id === after.assignment.id)).toMatchObject({ start: '2028-03-22', end: '2028-03-28' })
    expect(db.assignments.find((a) => a.id === before.assignment.id)).toMatchObject({ start: '2028-03-01', end: '2028-03-03' })
  })

  it('moves nothing when asked not to, and undo removes what it made', async () => {
    const { assignment } = await book()
    const change = await insertAssignment(task, { splitId: assignment.id, push: 'none' })
    expect(change.before).toHaveLength(0)
    expect(read().assignments.find((a) => a.id === assignment.id)).toMatchObject({ start: MON, end: NEXT_FRI })
    await undoBookingChange(change)
    expect(read().assignments.some((a) => a.id === change.created[0].id)).toBe(false)
  })

  it('previews what will move without saving', async () => {
    const { assignment } = await book()
    const later = await book({ start: '2028-03-20', end: '2028-03-24' })
    const all = read().assignments
    expect(insertEffect(all, JORDAN, '2028-03-08', { splitId: assignment.id, push: 'later' })).toMatchObject({
      split: { id: assignment.id },
      pushed: [{ id: later.assignment.id }],
    })
    expect(insertEffect(all, JORDAN, MON, { splitId: assignment.id, push: 'rest' }).split).toBeNull()
  })

  it('needs rights on the person', async () => {
    await signInAs(MARCUS)
    await expect(insertAssignment(task, { push: 'later' })).rejects.toThrow(/manager/i)
  })
})
