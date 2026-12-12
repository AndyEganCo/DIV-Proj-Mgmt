import { pinToday } from '@/lib/dates'
import { buildPlans, createIssueAtPin, getProjectPlans, layoutRooms, pinTone, placeIssuePin, removeIssuePin, roomAt, signInAs } from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('floor plans and issue pins', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  const project = () => read().projects.find((p) => (p.key ?? p.code) === 'P-1042')!

  it('lays rooms out inside the sheet without overlap', () => {
    const rooms = layoutRooms(['A', 'B', 'C', 'D', 'E'].map((r, i) => ({ locationId: `l${i}`, room: r })))
    expect(rooms).toHaveLength(5)
    for (const r of rooms) {
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.x + r.w).toBeLessThanOrEqual(1.0001)
      expect(r.y + r.h).toBeLessThanOrEqual(1.0001)
    }
    for (const a of rooms)
      for (const b of rooms) {
        if (a === b) continue
        const overlap = a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9
        expect(overlap).toBe(false)
      }
  })

  it('makes one sheet per building and floor', () => {
    const plans = buildPlans(read().locations.filter((l) => l.projectId === project().id))
    expect(plans.length).toBeGreaterThanOrEqual(2)
    expect(new Set(plans.map((p) => p.sheet)).size).toBe(plans.length)
    expect(plans[0].title).toMatch(/level/)
  })

  it('finds the room under a point and null in the margin', () => {
    const [plan] = buildPlans(read().locations.filter((l) => l.projectId === project().id))
    const r = plan.rooms[0]
    expect(roomAt(plan, r.x + r.w / 2, r.y + r.h / 2)?.room).toBe(r.room)
    expect(roomAt(plan, 0.001, 0.001)).toBeNull()
  })

  it('shows issues with a room on the sheet even before anyone places them', async () => {
    const view = await getProjectPlans(project().id)
    expect(view.pins.length).toBeGreaterThan(0)
    expect(view.pins.every((p) => !p.placed && p.room)).toBe(true)
    for (const pin of view.pins) {
      const plan = view.plans.find((p) => p.id === pin.planId)!
      expect(roomAt(plan, pin.x, pin.y)?.room).toBe(pin.room)
    }
  })

  it('places a pin, clamps it to the sheet and moves the issue to that room', async () => {
    const view = await getProjectPlans(project().id)
    const plan = view.plans[view.plans.length - 1]
    const target = plan.rooms[0]
    const pin = view.pins.find((p) => p.planId !== plan.id) ?? view.pins[0]
    await placeIssuePin(pin.issueId, plan.id, target.x + target.w / 2, target.y + target.h / 2)
    const issue = read().issues.find((i) => i.id === pin.issueId)!
    expect(issue.locationId).toBe(target.locationId)
    expect(read().activity.some((a) => a.entityId === issue.id && a.field === 'locationId')).toBe(true)

    await placeIssuePin(pin.issueId, plan.id, 1.4, -0.2)
    const stored = read().issuePins.filter((p) => p.issueId === pin.issueId)
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({ x: 1, y: 0 })

    await removeIssuePin(pin.issueId)
    expect(read().issuePins.some((p) => p.issueId === pin.issueId)).toBe(false)
  })

  it('logs a new issue from a tap on the sheet with its room and pin', async () => {
    const { plans } = await getProjectPlans(project().id)
    const room = plans[0].rooms[1]
    const issue = await createIssueAtPin(project().id, plans[0].id, room.x + 0.01, room.y + 0.01, {
      title: 'Wall plate missing at stage left',
      priority: 'High',
    })
    expect(issue.locationId).toBe(room.locationId)
    const view = await getProjectPlans(project().id)
    const pin = view.pins.find((p) => p.issueId === issue.id)!
    expect(pin).toMatchObject({ placed: true, room: room.room, planId: plans[0].id })
    await expect(createIssueAtPin(project().id, plans[0].id, 0.5, 0.5, { title: '  ' })).rejects.toThrow(/title/)
  })

  it('colors pins by status', () => {
    expect(pinTone({ status: 'Complete', priority: 'Critical', dueDate: '2026-12-01' }, TODAY)).toBe('done')
    expect(pinTone({ status: 'In Progress', priority: 'Medium', dueDate: '2026-12-01' }, TODAY)).toBe('danger')
    expect(pinTone({ status: 'Waiting on Info', priority: 'Low', dueDate: null }, TODAY)).toBe('warn')
    expect(pinTone({ status: 'Not Started', priority: 'Low', dueDate: '2026-12-30' }, TODAY)).toBe('open')
  })
})
