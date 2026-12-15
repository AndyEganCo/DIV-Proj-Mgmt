import {
  copyAssignmentsForward,
  defaultRoleSpan,
  durationDays,
  endAfterWorkdays,
  findConflicts,
  getRoleTimeline,
  getScheduleBoard,
  nextEpicTitle,
  projectShortName,
  rollup,
  signInAs,
  sprintNumberFor,
  sprintStartFor,
  taskTitle,
  updateMemberDates,
  utilizationFor,
} from '../api'
import { buildSeed } from '../seed'
import { read, resetDemo } from '../store'
import type { TimeOff } from '../types'

const person = { id: 'u1', holidaySet: 'US' as const }
const MON = '2028-03-06'
const FRI = '2028-03-10'
const NEXT_FRI = '2028-03-17'
const pto = (start: string, end: string): TimeOff => ({ id: `t-${start}`, userId: 'u1', holidaySet: null, type: 'PTO', label: 'PTO', start, end })
const holiday = (d: string): TimeOff => ({ id: `h-${d}`, userId: null, holidaySet: 'US', type: 'Holiday', label: 'Holiday', start: d, end: d })
const task = (id: string, start: string, end: string, allocation = 100) => ({ id, userId: 'u1', start, end, allocation })

describe('sprint cadence', () => {
  it('numbers sprints within the year the way the Smartsheet does', () => {
    expect(sprintStartFor('2026-12-12')).toBe('2026-12-07')
    expect(sprintNumberFor('2026-12-07')).toBe(25)
    expect(sprintNumberFor('2026-12-21')).toBe(26)
    expect(sprintNumberFor('2027-01-04')).toBe(1)
    expect(sprintNumberFor('2026-01-05')).toBe(1)
  })

  it('counts and adds working days', () => {
    expect(durationDays({ start: MON, end: FRI })).toBe(5)
    expect(durationDays({ start: MON, end: NEXT_FRI })).toBe(10)
    expect(endAfterWorkdays(MON, 5)).toBe(FRI)
    expect(endAfterWorkdays('2028-03-09', 3)).toBe('2028-03-13') // Thursday plus three working days lands Monday
    expect(endAfterWorkdays('2028-03-11', 1)).toBe('2028-03-13') // a Saturday start rolls to Monday
  })
})

describe('task names', () => {
  it('reads "Project - work type" with short project names', () => {
    expect(projectShortName({ name: 'Harbor Point Church Campus Refresh' })).toBe('Harbor Point')
    expect(projectShortName({ name: 'Keystone Community Theater' })).toBe('Keystone')
    expect(projectShortName({ name: 'Northgate Arena Broadcast Upgrade' })).toBe('Northgate Arena')
    expect(taskTitle({ name: 'Menlo Ridge Chapel' }, 'CD DI', '(2 of 3)')).toBe('Menlo Ridge - CD DI (2 of 3)')
    expect(taskTitle(null, 'Training')).toBe('Training')
  })

  it('counts epics up when copied forward', () => {
    expect(nextEpicTitle('Menlo Ridge - CD DI (1 of 3)')).toBe('Menlo Ridge - CD DI (2 of 3)')
    expect(nextEpicTitle('Menlo Ridge - CD DI (2 of 3)')).toBe('Menlo Ridge - CD DI (3 of 3) deliverable')
    expect(nextEpicTitle('Menlo Ridge - CD DI (3 of 3) deliverable')).toBe('Menlo Ridge - CD DI (3 of 3) deliverable')
    expect(nextEpicTitle('Lakeside - Support')).toBe('Lakeside - Support')
  })
})

describe('utilization', () => {
  it('counts booked days against days the person can work', () => {
    const u = utilizationFor(person, { start: MON, end: NEXT_FRI }, [task('a', MON, FRI), task('b', '2028-03-13', '2028-03-14', 50)], [])
    expect(u).toMatchObject({ availableDays: 10, daysOff: 0, bookedDays: 6, openDays: 3, pct: 60, overDays: [] })
  })

  it('takes PTO and holidays out of capacity and ignores work booked on them', () => {
    const u = utilizationFor(person, { start: MON, end: FRI }, [task('a', MON, FRI)], [pto(MON, '2028-03-07'), holiday('2028-03-08')])
    expect(u).toMatchObject({ availableDays: 2, daysOff: 3, bookedDays: 2, pct: 100 })
  })

  it('recalculates the moment a booking moves', () => {
    const before = utilizationFor(person, { start: MON, end: FRI }, [task('a', MON, FRI)], [])
    const after = utilizationFor(person, { start: MON, end: FRI }, [task('a', '2028-03-09', '2028-03-15')], [])
    expect(before.pct).toBe(100)
    expect(after.pct).toBe(40)
  })

  it('rolls people up into a team', () => {
    const a = utilizationFor(person, { start: MON, end: FRI }, [task('a', MON, FRI)], [])
    const b = utilizationFor({ id: 'u2', holidaySet: 'US' }, { start: MON, end: FRI }, [], [])
    expect(rollup([a, b])).toMatchObject({ availableDays: 10, bookedDays: 5, pct: 50, openDays: 5 })
  })
})

describe('conflicts', () => {
  it('finds double booking as one run of days', () => {
    const c = findConflicts([person], { start: MON, end: NEXT_FRI }, [task('a', MON, FRI), task('b', '2028-03-08', '2028-03-13')], [])
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ kind: 'overbooked', start: '2028-03-08', end: FRI, assignmentIds: ['a', 'b'], message: 'Booked 200% on Mar 8 to Mar 10' })
  })

  it('finds work booked on PTO but not on holidays', () => {
    const c = findConflicts([person], { start: MON, end: FRI }, [task('a', MON, FRI)], [pto('2028-03-09', '2028-03-09'), holiday(MON)])
    expect(c).toEqual([expect.objectContaining({ kind: 'timeOff', assignmentIds: ['a'], start: '2028-03-09', end: '2028-03-09', message: 'Booked during PTO on Mar 9' })])
  })

  it('stays quiet when the plan fits', () => {
    expect(findConflicts([person], { start: MON, end: FRI }, [task('a', MON, '2028-03-07'), task('b', '2028-03-08', FRI)], [])).toEqual([])
  })
})

describe('seeded team schedule', () => {
  const db = buildSeed()

  it('groups people into the Smartsheet teams', () => {
    expect(db.teams.map((t) => t.name)).toEqual([
      'Solutions Architects',
      'Green Team',
      'Red Team',
      'Blue Team',
      'Infrastructure Design Team',
      'Sales Support Team',
      'CAD Support Team',
      'Field Commissioning Team',
    ])
    expect(db.users.find((u) => u.name === 'Andy Egan')?.teamId).toBe('t-cad')
    db.teams.forEach((t) => expect(db.users.some((u) => u.id === t.leadId && u.teamId === t.id)).toBe(true))
  })

  it('names tasks "Project - work type" inside sprints', () => {
    const projectTasks = db.assignments.filter((a) => a.projectId && !a.id.startsWith('as-story'))
    expect(projectTasks.length).toBeGreaterThan(150)
    expect(projectTasks.every((a) => a.title.includes(' - '))).toBe(true)
    expect(db.assignments.some((a) => a.projectId === null && a.workType === 'Sales Support')).toBe(true)
    expect(db.assignments.some((a) => / \(\d of \d\)/.test(a.title))).toBe(true)
    // Tasks never span two sprints: each one fits between a sprint's start and end
    const sprintOf = (d: string) => db.sprints.find((s) => s.start <= d && d <= s.end)
    expect(db.assignments.every((a) => sprintOf(a.start) && sprintOf(a.start) === sprintOf(a.end))).toBe(true)
  })

  it('has the demo conflicts and a holiday sprint full of PTO', () => {
    const conflicts = findConflicts(db.users, { start: db.sprints[6].start, end: db.sprints[8].end }, db.assignments, db.timeOff)
    expect(conflicts.some((c) => c.kind === 'overbooked' && c.userId === 'u-sam-rivera')).toBe(true)
    expect(conflicts.some((c) => c.kind === 'timeOff' && c.userId === 'u-caleb-turner')).toBe(true)
  })
})

describe('schedule api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-dana-whitfield')
  })

  it('returns teams, everyone on a team and each project team', async () => {
    const board = await getScheduleBoard()
    expect(board.teams).toHaveLength(8)
    expect(board.people.filter((p) => p.teamId)).toHaveLength(read().users.filter((u) => u.teamId).length)
    expect(board.projectTeams['p-p-1042'].some((m) => m.role === 'pm' && m.userId === 'u-marcus-bell')).toBe(true)
    expect(board.assignments.some((a) => a.project === null)).toBe(true)
  })

  it('copies tasks into the next sprint and tells each person once', async () => {
    const src = read().assignments.find((a) => / \(1 of [2-4]\)/.test(a.title))!
    const before = read().notifications.filter((n) => n.userId === src.userId).length
    const [made] = await copyAssignmentsForward([src.id])
    expect(made.assignment).toMatchObject({
      userId: src.userId,
      projectId: src.projectId,
      title: src.title.replace('(1 of', '(2 of'),
      status: 'Planned',
      percentComplete: 0,
      start: new Date(Date.parse(src.start) + 14 * 864e5).toISOString().slice(0, 10),
    })
    expect(read().notifications.filter((n) => n.userId === src.userId)).toHaveLength(before + 1)
    expect(read().activity.some((e) => e.entityId === made.assignment.id && e.newValue?.includes('copied forward'))).toBe(true)
    await expect(copyAssignmentsForward([])).rejects.toThrow('Pick at least one booking')
  })
})

describe('project teams by role', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-dana-whitfield')
  })

  it('spans each role over the project dates', () => {
    const p = { startDate: '2028-01-03', installDate: '2028-04-03', substantialCompletion: '2028-06-02' }
    expect(defaultRoleSpan(p, 'pm')).toEqual({ start: '2028-01-03', end: '2028-06-23' })
    expect(defaultRoleSpan(p, 'de')).toEqual({ start: '2028-01-03', end: '2028-04-10' })
    expect(defaultRoleSpan(p, 'lead')).toEqual({ start: '2028-03-27', end: '2028-06-02' })
    expect(defaultRoleSpan(p, 'installer')).toEqual({ start: '2028-04-03', end: '2028-05-26' })
  })

  it('lists PMs, leads and installers with their projects', async () => {
    const t = await getRoleTimeline()
    expect(t.roles.map((r) => r.role)).toEqual(['pm', 'de', 'programmer', 'lead', 'installer'])
    const pm = t.bookings.filter((b) => b.userId === 'u-marcus-bell' && b.role === 'pm').map((b) => b.projectId)
    expect(pm).toEqual(expect.arrayContaining(['p-p-1042', 'p-p-1071', 'p-p-1090']))
    expect(t.roles.find((r) => r.role === 'installer')!.people.length).toBeGreaterThan(4)
  })

  it('saves expected dates, audits them and tells the person', async () => {
    await updateMemberDates('p-p-1042', 'u-wes-harlan', 'lead', { start: '2026-11-02', end: '2027-02-12' })
    const t = await getRoleTimeline()
    expect(t.bookings.find((b) => b.projectId === 'p-p-1042' && b.userId === 'u-wes-harlan')).toMatchObject({ start: '2026-11-02', end: '2027-02-12', custom: true })
    expect(read().notifications.some((n) => n.userId === 'u-wes-harlan' && n.title === 'HOWATLAN-0021142 dates changed')).toBe(true)
    await expect(updateMemberDates('p-p-1042', 'u-wes-harlan', 'lead', { start: '2027-03-01', end: '2027-02-01' })).rejects.toThrow('before the start')
    await expect(updateMemberDates('p-p-1042', 'u-paul-jensen', 'lead', { start: '2027-01-01', end: '2027-02-01' })).rejects.toThrow('not on this project')
  })
})
