import type { TimeOff } from '../types'
import {
  computeWeekLoad,
  getPersonLoad,
  getScheduleBoard,
  listAssignments,
  listSprints,
  listTimeOff,
  weeksBetween,
  weekStartOf,
  workingDaysIn,
} from '../api'
import { read, resetDemo } from '../store'

const us = { id: 'u1', holidaySet: 'US' as const }
const india = { id: 'u2', holidaySet: 'IN' as const }
// Week of Monday Nov 23 2026. Thanksgiving is Thursday Nov 26.
const WEEK = '2026-11-23'
const thanksgiving: TimeOff = {
  id: 'h1',
  userId: null,
  holidaySet: 'US',
  type: 'Holiday',
  label: 'Thanksgiving',
  start: '2026-11-26',
  end: '2026-11-26',
}

describe('weekly load', () => {
  it('is 100 percent for a full week at full allocation', () => {
    const load = computeWeekLoad(
      us,
      WEEK,
      [
        {
          userId: 'u1',
          start: '2026-11-16',
          end: '2026-12-04',
          allocation: 100,
        },
      ],
      [],
    )
    expect(load).toMatchObject({
      availableDays: 5,
      daysOff: 0,
      bookedDays: 5,
      loadPct: 100,
    })
  })

  it('subtracts holidays for the person holiday set only', () => {
    const work = [
      { userId: 'u1', start: WEEK, end: '2026-11-27', allocation: 100 },
      { userId: 'u2', start: WEEK, end: '2026-11-27', allocation: 100 },
    ]
    expect(computeWeekLoad(us, WEEK, work, [thanksgiving])).toMatchObject({
      availableDays: 4,
      daysOff: 1,
      bookedDays: 4,
      loadPct: 100,
    })
    expect(computeWeekLoad(india, WEEK, work, [thanksgiving])).toMatchObject({
      availableDays: 5,
      daysOff: 0,
      loadPct: 100,
    })
  })

  it('subtracts PTO and ignores work booked on days off', () => {
    const pto: TimeOff = {
      id: 'p1',
      userId: 'u1',
      holidaySet: null,
      type: 'PTO',
      label: 'PTO',
      start: '2026-11-23',
      end: '2026-11-24',
    }
    const load = computeWeekLoad(us, WEEK, [{ userId: 'u1', start: WEEK, end: '2026-11-27', allocation: 100 }], [pto, thanksgiving])
    expect(load).toMatchObject({
      availableDays: 2,
      daysOff: 3,
      bookedDays: 2,
      loadPct: 100,
    })
  })

  it('adds stacked assignments to show over booking', () => {
    const work = [
      { userId: 'u1', start: WEEK, end: '2026-11-27', allocation: 100 },
      { userId: 'u1', start: '2026-11-25', end: '2026-11-27', allocation: 50 },
    ]
    expect(computeWeekLoad(us, WEEK, work, [])).toMatchObject({
      bookedDays: 6.5,
      loadPct: 130,
    })
  })

  it('counts partial weeks and ignores other people and weekends', () => {
    const work = [
      { userId: 'u1', start: '2026-11-26', end: '2026-11-29', allocation: 50 },
      { userId: 'u9', start: WEEK, end: '2026-11-27', allocation: 100 },
    ]
    // Thu and Fri at 50 percent, weekend ignored
    expect(computeWeekLoad(us, WEEK, work, [])).toMatchObject({
      bookedDays: 1,
      loadPct: 20,
    })
  })

  it('is zero when the whole week is off', () => {
    const pto: TimeOff = {
      id: 'p1',
      userId: 'u1',
      holidaySet: null,
      type: 'PTO',
      label: 'PTO',
      start: WEEK,
      end: '2026-11-27',
    }
    expect(computeWeekLoad(us, WEEK, [{ userId: 'u1', start: WEEK, end: '2026-11-27', allocation: 100 }], [pto])).toMatchObject({
      availableDays: 0,
      bookedDays: 0,
      loadPct: 0,
    })
  })

  it('normalizes any day to its Monday', () => {
    expect(weekStartOf('2026-11-26')).toBe('2026-11-23')
    expect(weekStartOf('2026-11-29')).toBe('2026-11-23')
    expect(computeWeekLoad(us, '2026-11-27', [], []).weekStart).toBe(WEEK)
  })
})

describe('date helpers', () => {
  it('lists Mondays across a range', () => {
    expect(weeksBetween({ start: '2026-11-25', end: '2026-12-08' })).toEqual(['2026-11-23', '2026-11-30', '2026-12-07'])
  })
  it('counts working days in a sprint', () => {
    expect(workingDaysIn({ start: '2026-11-23', end: '2026-12-04' })).toBe(10)
  })
})

describe('scheduling api', () => {
  beforeEach(() => resetDemo())

  it('lists sprints in order', async () => {
    const sprints = await listSprints()
    expect(sprints).toHaveLength(26)
    expect(sprints.map((s) => s.start)).toEqual([...sprints.map((s) => s.start)].sort())
    // Numbered within the year the way the team counts them: Sprint 26 is followed by Sprint 1
    sprints.slice(1).forEach((s, i) => expect(s.number === sprints[i].number + 1 || s.number === 1).toBe(true))
  })

  it('filters assignments by range, project and region', async () => {
    const all = await listAssignments()
    const project = all.find((a) => a.projectId)!.projectId!
    const byProject = await listAssignments(undefined, { projectId: project })
    expect(byProject.length).toBeGreaterThan(0)
    expect(byProject.every((a) => a.projectId === project && a.project?.code)).toBe(true)

    const india = await listAssignments(undefined, { region: 'GCC India' })
    const indiaIds = new Set(
      read()
        .users.filter((u) => u.region === 'GCC India')
        .map((u) => u.id),
    )
    expect(india.length).toBeGreaterThan(0)
    expect(india.every((a) => indiaIds.has(a.userId))).toBe(true)

    const range = { start: all[5].start, end: all[5].start }
    const inRange = await listAssignments(range)
    expect(inRange.every((a) => a.start <= range.end && a.end >= range.start)).toBe(true)
  })

  it('includes a person holiday set with their time off', async () => {
    const indian = read().users.find((u) => u.holidaySet === 'IN')!
    const list = await listTimeOff(undefined, indian.id)
    expect(list.some((t) => t.label === 'Diwali')).toBe(true)
    expect(list.some((t) => t.label === 'Thanksgiving')).toBe(false)
  })

  it('returns a person load for a week', async () => {
    const a = read().assignments.find((x) => x.status === 'In Progress')!
    const load = await getPersonLoad(a.userId, a.start)
    expect(load.weekStart).toBe(weekStartOf(a.start))
    expect(load.bookedDays).toBeGreaterThan(0)
  })

  it('builds the board with every scheduled engineer, including GCC India', async () => {
    const board = await getScheduleBoard()
    const scheduled = new Set(read().assignments.map((a) => a.userId))
    expect(board.people).toHaveLength(scheduled.size)
    expect(board.people.some((u) => u.region === 'GCC India')).toBe(true)
    expect(board.weeks.length).toBeGreaterThanOrEqual(52)
    expect(Object.keys(board.loads[board.people[0].id])).toEqual(board.weeks)
    // Holidays are expanded per person
    expect(board.timeOff.some((t) => t.type === 'Holiday' && t.userId === board.people[0].id)).toBe(true)
  })
})
