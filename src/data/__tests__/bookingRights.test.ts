import {
  addTimeOff,
  approveMoveRequest,
  bookingRightsFor,
  copyAssignmentsForward,
  createAssignment,
  declineMoveRequest,
  deleteAssignment,
  getMyBookingRights,
  listMoveRequests,
  managersOf,
  moveAssignment,
  removeTimeOff,
  restoreTimeOff,
  getTimeOff,
  requestBookingMove,
  signInAs,
  updateAssignment,
  updateTimeOff,
} from '../api'
import { read, resetDemo } from '../store'
import { shiftISO, todayISO } from '@/lib/dates'

const DANA = 'u-dana-whitfield'
const JORDAN = 'u-jordan-pike'
const MARCUS = 'u-marcus-bell'
const idOf = (name: string) => read().users.find((u) => u.name === name)!.id
const futureTask = (userId: string) => ({ ...read().assignments.find((a) => a.userId === userId && a.start > todayISO())! })

beforeEach(() => resetDemo())

describe('who can change the team schedule', () => {
  it('gives leaders everyone, team leads their team, and everyone else no one', () => {
    const db = read()
    const user = (id: string) => db.users.find((u) => u.id === id)!
    expect(bookingRightsFor(db, user(DANA)).all).toBe(true)
    const jordan = bookingRightsFor(db, user(JORDAN))
    expect(jordan.all).toBe(false)
    expect([...jordan.people].sort()).toEqual(
      db.users
        .filter((u) => u.teamId === 't-green')
        .map((u) => u.id)
        .sort(),
    )
    const marcus = bookingRightsFor(db, user(MARCUS))
    expect(marcus.all || marcus.people.size > 0).toBe(false)
  })

  it('tells the screen whether the person is a manager', async () => {
    await signInAs(MARCUS)
    expect((await getMyBookingRights()).manager).toBe(false)
    await signInAs(JORDAN)
    expect(await getMyBookingRights()).toMatchObject({ all: false, manager: true })
  })

  it('stops anyone but a manager from booking, moving, copying or removing work', async () => {
    const sam = idOf('Sam Rivera')
    const task = futureTask(sam)
    await signInAs(MARCUS)
    await expect(moveAssignment(task.id, 7)).rejects.toThrow('Only a manager')
    await expect(deleteAssignment(task.id)).rejects.toThrow('Only a manager')
    await expect(copyAssignmentsForward([task.id])).rejects.toThrow('Only a manager')
    await expect(
      createAssignment({ userId: sam, projectId: null, workType: 'Training', start: task.start, end: task.end, allocation: 50, onSite: false }),
    ).rejects.toThrow('Only a manager')
    await signInAs(sam)
    await expect(moveAssignment(task.id, 7)).rejects.toThrow('Only a manager')
    expect(read().assignments.find((a) => a.id === task.id)?.start).toBe(task.start)
  })

  it('lets someone update progress on their own task, and nothing else', async () => {
    const sam = idOf('Sam Rivera')
    const task = futureTask(sam)
    await signInAs(sam)
    await updateAssignment(task.id, { percentComplete: 40, status: 'In Progress' })
    expect(read().assignments.find((a) => a.id === task.id)?.percentComplete).toBe(40)
    await expect(updateAssignment(task.id, { percentComplete: 50, allocation: 20 })).rejects.toThrow('Only a manager')
  })

  it('lets a team lead move their own people but not another team', async () => {
    const sam = idOf('Sam Rivera')
    const ben = idOf('Ben Archer')
    await signInAs(JORDAN)
    const mine = futureTask(sam)
    await moveAssignment(mine.id, 7)
    expect(read().assignments.find((a) => a.id === mine.id)?.start).toBe(shiftISO(mine.start, 7))
    await expect(updateAssignment(mine.id, { userId: ben })).rejects.toThrow('Only a manager')
    await expect(moveAssignment(futureTask(ben).id, 7)).rejects.toThrow('Only a manager')
  })
})

describe('time off', () => {
  it('lets anyone add their own PTO and tells their team lead', async () => {
    const sam = idOf('Sam Rivera')
    await signInAs(sam)
    const start = shiftISO(todayISO(), 30)
    const t = await addTimeOff({ userId: sam, type: 'PTO', label: 'Family trip', start, end: shiftISO(start, 4) })
    const db = read()
    expect(db.timeOff.find((x) => x.id === t.id)).toMatchObject({ userId: sam, label: 'Family trip', holidaySet: null })
    expect(db.notifications.some((n) => n.userId === JORDAN && n.event === 'timeOff.added')).toBe(true)
    expect(db.activity.some((e) => e.entity === 'timeOff' && e.entityId === t.id)).toBe(true)
    await removeTimeOff(t.id)
    expect(read().timeOff.some((x) => x.id === t.id)).toBe(false)
  })

  it('does not let people add time off for someone else unless they manage them', async () => {
    const sam = idOf('Sam Rivera')
    const start = shiftISO(todayISO(), 30)
    await signInAs(MARCUS)
    await expect(addTimeOff({ userId: sam, type: 'PTO', start, end: start })).rejects.toThrow('Only a manager')
    await signInAs(JORDAN)
    await expect(addTimeOff({ userId: sam, type: 'Comp', start, end: start })).resolves.toMatchObject({ userId: sam })
    await expect(addTimeOff({ userId: JORDAN, type: 'Holiday', start, end: start })).rejects.toThrow('Pick PTO or comp time')
  })

  it('lets the person or their manager change time off, and no one else', async () => {
    const sam = idOf('Sam Rivera')
    await signInAs(sam)
    const start = shiftISO(todayISO(), 30)
    const t = await addTimeOff({ userId: sam, type: 'PTO', label: 'Trip', start, end: start })
    await expect(updateTimeOff(t.id, { type: 'PTO', label: 'Trip', start, end: shiftISO(start, 2) })).resolves.toMatchObject({ end: shiftISO(start, 2) })
    await signInAs(MARCUS)
    await expect(updateTimeOff(t.id, { type: 'PTO', start, end: start })).rejects.toThrow('Only a manager')
    await signInAs(JORDAN)
    await expect(updateTimeOff(t.id, { type: 'Comp', start, end: shiftISO(start, 1) })).resolves.toMatchObject({ type: 'Comp', label: 'Comp' })
    expect(read().activity.some((e) => e.entity === 'timeOff' && e.entityId === t.id && e.action === 'updated')).toBe(true)
    await expect(updateTimeOff(t.id, { type: 'PTO', start, end: shiftISO(start, -1) })).rejects.toThrow('End date is before')
  })

  it('puts removed time off back with the same id, for its person or their manager only', async () => {
    const sam = idOf('Sam Rivera')
    await signInAs(sam)
    const start = shiftISO(todayISO(), 30)
    const t = await addTimeOff({ userId: sam, type: 'PTO', label: 'Trip', start, end: start })
    const removed = await removeTimeOff(t.id)
    expect(await getTimeOff(t.id)).toBeNull()
    await signInAs(MARCUS)
    await expect(restoreTimeOff(removed)).rejects.toThrow('Only a manager')
    await signInAs(sam)
    await restoreTimeOff(removed)
    expect(await getTimeOff(t.id)).toMatchObject({ id: t.id, label: 'Trip', start })
    expect(read().activity.some((e) => e.entity === 'timeOff' && e.entityId === t.id && e.action === 'restored')).toBe(true)
    // Restoring again changes nothing
    await restoreTimeOff(removed)
    expect(read().timeOff.filter((x) => x.id === t.id)).toHaveLength(1)
  })

  it('sends a person with no team lead to the directors', () => {
    expect(managersOf(read(), MARCUS)).toContain(DANA)
    expect(managersOf(read(), idOf('Sam Rivera'))).toEqual([JORDAN])
  })
})

describe('asking to move a booking', () => {
  it('goes to the team lead, who can move it to other dates', async () => {
    const sam = idOf('Sam Rivera')
    const task = futureTask(sam)
    await signInAs(sam)
    const r = await requestBookingMove(task.id, { start: shiftISO(task.start, 7), end: shiftISO(task.end, 7), note: 'Site walk moved' })
    expect(r).toMatchObject({ status: 'Pending', fromStart: task.start, canDecide: false })
    await expect(requestBookingMove(task.id, { start: shiftISO(task.start, 14), end: shiftISO(task.end, 14), note: '' })).rejects.toThrow(
      'already waiting',
    )
    expect(read().notifications.some((n) => n.userId === JORDAN && n.event === 'request.created')).toBe(true)
    await expect(approveMoveRequest(r.id)).rejects.toThrow('Only a manager')

    await signInAs(JORDAN)
    const [waiting] = (await listMoveRequests()).filter((m) => m.id === r.id)
    expect(waiting.canDecide).toBe(true)
    const done = await approveMoveRequest(r.id, { start: shiftISO(task.start, 14), end: shiftISO(task.end, 14) })
    expect(done.status).toBe('Approved')
    expect(done.decisionNote).toMatch(/instead/)
    expect(read().assignments.find((a) => a.id === task.id)).toMatchObject({ start: shiftISO(task.start, 14), end: shiftISO(task.end, 14) })
    expect(read().notifications.some((n) => n.userId === sam && n.event === 'request.approved')).toBe(true)
  })

  it('can be declined with a reason and leaves the booking alone', async () => {
    const sam = idOf('Sam Rivera')
    const task = futureTask(sam)
    await signInAs(sam)
    const r = await requestBookingMove(task.id, { start: shiftISO(task.start, 7), end: shiftISO(task.end, 7), note: '' })
    await signInAs(DANA)
    await expect(declineMoveRequest(r.id, ' ')).rejects.toThrow('Add a reason')
    await declineMoveRequest(r.id, 'Client review that week')
    expect(read().moveRequests.find((m) => m.id === r.id)?.status).toBe('Declined')
    expect(read().assignments.find((a) => a.id === task.id)?.start).toBe(task.start)
  })

  it('lets the project PM ask, but not someone off the booking and project', async () => {
    const db = read()
    const mine = new Set(db.projects.filter((p) => p.pmId === MARCUS).map((p) => p.id))
    const onMine = { ...db.assignments.find((a) => a.projectId && mine.has(a.projectId) && a.start > todayISO())! }
    const elsewhere = { ...db.assignments.find((a) => a.projectId && !mine.has(a.projectId) && a.userId !== MARCUS && a.start > todayISO())! }
    await signInAs(MARCUS)
    await expect(requestBookingMove(onMine.id, { start: shiftISO(onMine.start, 7), end: shiftISO(onMine.end, 7), note: '' })).resolves.toMatchObject({
      requestedById: MARCUS,
    })
    await expect(
      requestBookingMove(elsewhere.id, { start: shiftISO(elsewhere.start, 7), end: shiftISO(elsewhere.end, 7), note: '' }),
    ).rejects.toThrow('Only the person on this booking')
  })
})
