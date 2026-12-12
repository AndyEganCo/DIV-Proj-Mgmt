import type { Sprint, TimeOff, User } from '../types'
import {
  buildSprintSummaries,
  computeRangeLoad,
  findFreePeople,
  getCapacityHeatMap,
  heatCell,
  loadTone,
  queueSprintSummaries,
  signInAs,
} from '../api'
import { read, resetDemo, write } from '../store'

const us = { id: 'u1', holidaySet: 'US' as const }
const india = { id: 'u2', holidaySet: 'IN' as const }
// Sprint of Monday Dec 14 to Friday Dec 25 2026. Christmas is Friday Dec 25.
const SPRINT: Sprint = { id: 's', number: 9, start: '2026-12-14', end: '2026-12-25' }
const christmas: TimeOff = { id: 'h', userId: null, holidaySet: 'US', type: 'Holiday', label: 'Christmas Day', start: '2026-12-25', end: '2026-12-25' }
const book = (start: string, end: string, allocation = 100, userId = 'u1') => ({ userId, start, end, allocation })

describe('range load', () => {
  it('adds overlapping assignments on the same days', () => {
    const load = computeRangeLoad(india, SPRINT, [book('2026-12-14', '2026-12-25', 100, 'u2'), book('2026-12-14', '2026-12-18', 100, 'u2')], [christmas])
    // 10 days at 100 plus 5 more days at 100 over 10 working days
    expect(load).toMatchObject({ workdays: 10, availableDays: 10, bookedDays: 15, loadPct: 150 })
    expect(loadTone(load)).toBe('over')
  })

  it('takes holidays out of capacity and ignores work booked on them', () => {
    const load = computeRangeLoad(us, SPRINT, [book('2026-12-14', '2026-12-25')], [christmas])
    expect(load).toMatchObject({ availableDays: 9, daysOff: 1, bookedDays: 9, loadPct: 100 })
    // India holiday set does not get Christmas off
    expect(computeRangeLoad(india, SPRINT, [book('2026-12-14', '2026-12-25', 100, 'u2')], [christmas]).availableDays).toBe(10)
  })

  it('handles partial weeks and assignments that start mid week', () => {
    // Wednesday to Tuesday: 4 weekdays, booking covers Thu and Fri only
    const range = { start: '2026-12-16', end: '2026-12-22' }
    const load = computeRangeLoad(us, range, [book('2026-12-17', '2026-12-18', 50)], [])
    expect(load).toMatchObject({ workdays: 5, availableDays: 5, bookedDays: 1, loadPct: 20 })
    // A range that is only a weekend has nothing to book
    expect(computeRangeLoad(us, { start: '2026-12-19', end: '2026-12-20' }, [], [])).toMatchObject({ workdays: 0, loadPct: 0 })
  })

  it('reads grey when out the whole range and counts PTO only for that person', () => {
    const pto: TimeOff = { id: 'p', userId: 'u1', holidaySet: null, type: 'PTO', label: 'PTO', start: '2026-12-14', end: '2026-12-25' }
    const load = computeRangeLoad(us, SPRINT, [book('2026-12-14', '2026-12-25')], [pto])
    expect(load).toMatchObject({ availableDays: 0, bookedDays: 0, loadPct: 0 })
    expect(loadTone(load)).toBe('out')
    expect(computeRangeLoad(india, SPRINT, [], [pto]).availableDays).toBe(10)
  })

  it('bands load: orange over 80, red over 100', () => {
    expect(loadTone({ availableDays: 5, loadPct: 0 })).toBe('free')
    expect(loadTone({ availableDays: 5, loadPct: 80 })).toBe('light')
    expect(loadTone({ availableDays: 5, loadPct: 81 })).toBe('busy')
    expect(loadTone({ availableDays: 5, loadPct: 100 })).toBe('busy')
    expect(loadTone({ availableDays: 5, loadPct: 101 })).toBe('over')
  })

  it('keeps the busier week of a sprint so a spike is not averaged away', () => {
    const user = { id: 'u1', holidaySet: 'US' } as User
    const cell = heatCell(user, SPRINT, [book('2026-12-14', '2026-12-25', 50), book('2026-12-14', '2026-12-18', 100)], [])
    expect(cell.loadPct).toBe(100)
    expect(cell.peakWeekPct).toBe(150)
  })
})

describe('capacity api', () => {
  beforeEach(() => resetDemo())

  it('builds a heat map of everyone scheduled by sprint', async () => {
    const map = await getCapacityHeatMap()
    const scheduled = new Set(read().assignments.map((a) => a.userId))
    expect(map.people).toHaveLength(scheduled.size)
    expect(map.sprints).toHaveLength(8)
    expect(map.currentSprintId).toBe(map.sprints[1].id)
    const p = map.people[0]
    expect(Object.keys(map.cells[p.id])).toEqual(map.sprints.map((s) => s.id))
    // Each cell lists the work and time off in that sprint, by start date
    for (const u of map.people) {
      for (const s of map.sprints) {
        const items = map.items[u.id][s.id]
        expect(items.every((i) => i.start <= s.end && s.start <= i.end)).toBe(true)
        expect(items.map((i) => i.start)).toEqual([...items.map((i) => i.start)].sort())
        const work = read().assignments.filter((a) => a.userId === u.id && a.start <= s.end && s.start <= a.end)
        expect(items.filter((i) => i.kind === 'work').map((i) => i.id).sort()).toEqual(work.map((a) => a.id).sort())
      }
    }
    const gcc = await getCapacityHeatMap({ region: 'GCC India', workType: 'Redlines' })
    expect(gcc.people.every((u) => u.region === 'GCC India' && u.skills.includes('Redlines'))).toBe(true)
  })

  it('finds free people with the skill, most room first', async () => {
    const s = read().sprints[7]
    const list = await findFreePeople({ start: s.start, end: s.end, workType: 'Programming', allocation: 50 })
    const matches = list.filter((p) => p.skillMatch)
    expect(matches.length).toBeGreaterThan(0)
    expect(matches.every((p) => p.user.skills.includes('Programming'))).toBe(true)
    const fit = matches.filter((p) => p.fits)
    for (let i = 1; i < fit.length; i++) expect(fit[i].projectedPct).toBeGreaterThanOrEqual(fit[i - 1].projectedPct)
    for (const p of fit) expect(p.projectedPct).toBeLessThanOrEqual(100)
    expect(await findFreePeople({ start: s.end, end: s.start })).toEqual([])
  })

  it('queues a Monday sprint summary per scheduled person', async () => {
    await signInAs('u-dana-whitfield')
    const seeded = read().outbox.filter((m) => m.event === 'schedule.summary')
    expect(seeded.length).toBeGreaterThan(5)
    const sent = await queueSprintSummaries()
    expect(sent).toBe(seeded.length)
    const jordan = read().outbox.find((m) => m.event === 'schedule.summary' && m.to.includes('jordan.pike@onediversified.example'))
    expect(jordan?.subject).toMatch(/^Your sprint: /)
    expect(jordan?.body).toMatch(/^Good morning Jordan\. You are at \d+% this week/)
    expect(jordan?.digestItems?.length).toBeGreaterThan(0)
  })

  it('skips people with nothing booked that week', () => {
    const n = write((db) => {
      db.assignments = db.assignments.filter((a) => a.userId === 'u-jordan-pike')
      db.outbox = []
      return buildSprintSummaries(db, read().sprints[6].start)
    })
    expect(n).toBeLessThanOrEqual(1)
  })
})
