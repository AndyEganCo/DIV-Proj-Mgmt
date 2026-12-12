import { pinToday } from '@/lib/dates'
import {
  analyzeSchedule,
  buildPortfolioStats,
  buildStatusSnapshot,
  createScheduleFromTemplate,
  draftHealth,
  getProjectSchedule,
  milestoneState,
  planTaskChange,
  projectHealth,
  rebaselineSchedule,
  reschedule,
  signInAs,
  summarizeSchedule,
  updateScheduleTask,
} from '../api'
import { read, resetDemo, write } from '../store'
import type { ScheduleTask } from '../types'

const TODAY = '2026-12-12'

function task(id: string, start: string, finish: string, over: Partial<ScheduleTask> = {}): ScheduleTask {
  return {
    id,
    projectId: 'p',
    phase: 'install',
    name: id,
    kind: 'task',
    baselineStart: start,
    baselineFinish: finish,
    start,
    finish,
    actualStart: null,
    actualFinish: null,
    percentComplete: 0,
    dependsOn: [],
    ownerId: null,
    milestoneId: null,
    note: '',
    sortOrder: 0,
    ...over,
  }
}

/** A to B to Done, with C in parallel to B carrying 5 days of float */
const chain = () => [
  task('a', '2027-01-01', '2027-01-05', { sortOrder: 0 }),
  task('b', '2027-01-06', '2027-01-15', { dependsOn: ['a'], sortOrder: 1 }),
  task('c', '2027-01-06', '2027-01-10', { dependsOn: ['a'], sortOrder: 2 }),
  task('done', '2027-01-15', '2027-01-15', { kind: 'milestone', dependsOn: ['b', 'c'], sortOrder: 3 }),
]

describe('project schedule', () => {
  beforeEach(() => pinToday(new Date(`${TODAY}T12:00:00`)))
  afterEach(() => pinToday(null))

  it('pushes successors when a predecessor finishes late, keeping durations', () => {
    const tasks = chain()
    tasks[0].finish = '2027-01-08'
    const moved = reschedule(tasks)
    expect(moved.sort()).toEqual(['b', 'c', 'done'])
    expect(tasks[1]).toMatchObject({ start: '2027-01-09', finish: '2027-01-18' })
    expect(tasks[2]).toMatchObject({ start: '2027-01-09', finish: '2027-01-13' })
    // A milestone lands on the day its predecessor finishes
    expect(tasks[3]).toMatchObject({ start: '2027-01-18', finish: '2027-01-18' })
  })

  it('does not move started work', () => {
    const tasks = chain()
    tasks[1].actualStart = '2027-01-06'
    tasks[0].finish = '2027-01-08'
    reschedule(tasks)
    expect(tasks[1].start).toBe('2027-01-06')
  })

  it('finds the critical path and float', () => {
    const a = analyzeSchedule(chain(), TODAY)
    expect(a.get('a')!.critical).toBe(true)
    expect(a.get('b')!.critical).toBe(true)
    expect(a.get('done')!.critical).toBe(true)
    expect(a.get('c')).toMatchObject({ critical: false, floatDays: 5 })
  })

  it('flags slip and late work and rates schedule health', () => {
    const tasks = chain()
    tasks[2].finish = '2027-01-12'
    let s = summarizeSchedule(tasks, TODAY)!
    expect(analyzeSchedule(tasks, TODAY).get('c')).toMatchObject({ slipDays: 2, status: 'Slipping', critical: false })
    // Float absorbs it
    expect(s).toMatchObject({ finishSlipDays: 0, health: 'On track', slipping: 1 })

    const late = planTaskChange(chain(), 'b', { finish: '2027-01-20' }, TODAY).tasks
    s = summarizeSchedule(late, TODAY)!
    expect(s).toMatchObject({ finishSlipDays: 5, health: 'Needs attention', reasons: ['Finish 5 days behind baseline'] })

    const atRisk = planTaskChange(chain(), 'a', { finish: '2027-01-16' }, TODAY).tasks
    expect(summarizeSchedule(atRisk, TODAY)!.health).toBe('At risk')

    const overdue = chain().map((t) => ({ ...t, start: '2026-12-01', finish: '2026-12-05', baselineStart: '2026-12-01', baselineFinish: '2026-12-05' }))
    expect(summarizeSchedule(overdue.slice(0, 1), TODAY)).toMatchObject({ lateCritical: 1, health: 'At risk' })
  })

  it('previews a change without touching the input', () => {
    const tasks = chain()
    const plan = planTaskChange(tasks, 'a', { finish: '2027-01-07' }, TODAY)
    expect(plan.moved.sort()).toEqual(['b', 'c', 'done'])
    expect(plan.finishShiftDays).toBe(2)
    expect(tasks[0].finish).toBe('2027-01-05')
    expect(() => planTaskChange(tasks, 'a', { finish: '2026-12-01' }, TODAY)).toThrow(/before the start/)
  })

  it('marks actual dates when progress changes', () => {
    const plan = planTaskChange(chain(), 'a', { percentComplete: 100 }, '2027-01-04')
    expect(plan.tasks[0]).toMatchObject({ actualStart: '2027-01-01', actualFinish: '2027-01-04' })
    const reopened = planTaskChange(plan.tasks, 'a', { percentComplete: 50 }, '2027-01-04')
    expect(reopened.tasks[0].actualFinish).toBeNull()
  })

  it('reads milestone slip against the baseline', () => {
    expect(milestoneState({ start: '2027-01-01', target: '2027-01-20', baselineTarget: '2027-01-15', percentComplete: 10 }, TODAY)).toBe('Behind')
    expect(milestoneState({ start: '2027-01-01', target: '2027-01-15', baselineTarget: '2027-01-15', percentComplete: 10 }, TODAY)).toBe('Not started')
  })

  it('takes schedule health into project health and status report drafts', () => {
    expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 0, schedule: { health: 'At risk', reasons: ['Finish 12 days behind baseline'] } })).toEqual({
      health: 'red',
      reasons: ['Finish 12 days behind baseline'],
    })
    expect(projectHealth({ pastDue: 0, criticalPastDue: 0, lateShipments: 0, schedule: { health: 'Needs attention', reasons: ['x'] } }).health).toBe('orange')
    expect(draftHealth({ overall: 'On track', schedule: 'On track', budget: 'Needs attention' }, 'At risk')).toEqual({
      overall: 'At risk',
      schedule: 'At risk',
      budget: 'Needs attention',
    })
  })

  describe('with the demo data', () => {
    beforeEach(async () => {
      resetDemo()
      await signInAs('u-marcus-bell')
    })

    it('seeds a schedule on every project that rolls up into the status milestones', async () => {
      const db = read()
      for (const p of db.projects) expect(db.scheduleTasks.filter((t) => t.projectId === p.id).length).toBeGreaterThan(10)
      const view = (await getProjectSchedule('p-p-1042'))!
      expect(view.summary).toMatchObject({ health: 'Needs attention' })
      expect(view.summary!.finishSlipDays).toBeGreaterThan(0)
      expect(view.tasks.some((t) => t.critical)).toBe(true)
      const install = db.milestones.find((m) => m.projectId === 'p-p-1042' && m.name === 'On site installation')!
      expect(install.target > install.baselineTarget!).toBe(true)
      const snap = buildStatusSnapshot(db, 'p-p-1042')!
      expect(snap.milestones.find((m) => m.name === 'On site installation')).toMatchObject({ state: 'Behind' })
      expect(snap.milestones.find((m) => m.name === 'On site installation')!.slipDays).toBeGreaterThan(0)
    })

    it('feeds the leadership dashboard health', () => {
      const stats = buildPortfolioStats(read(), TODAY)
      const lakeside = stats.projects.find((p) => p.id === 'p-p-1078')!
      expect(lakeside.health).toBe('red')
      expect(lakeside.healthReasons.some((r) => /behind baseline/.test(r))).toBe(true)
    })

    it('saves a change, pushes successors, audits and tells the team when the finish slips', async () => {
      const before = (await getProjectSchedule('p-p-1042'))!
      const id = 'st-p-1042-c1'
      const c1 = before.tasks.find((t) => t.id === id)!
      const r = await updateScheduleTask(id, { finish: '2027-02-10', note: 'Waiting on DSP firmware' })
      expect(r.finishShiftDays).toBeGreaterThan(0)
      const after = (await getProjectSchedule('p-p-1042'))!
      expect(after.summary!.finish > before.summary!.finish).toBe(true)
      const db = read()
      expect(db.activity.some((a) => a.entity === 'scheduleTask' && a.entityId === id && a.field === 'finish' && a.oldValue === c1.finish)).toBe(true)
      expect(db.activity.some((a) => a.entity === 'scheduleTask' && a.action === 'rescheduled')).toBe(true)
      const notice = db.notifications.find((n) => n.event === 'schedule.slipped')!
      expect(notice.link).toBe(`/projects/p-p-1042/schedule?task=${id}`)
      expect(db.notifications.filter((n) => n.event === 'schedule.slipped').every((n) => n.userId !== 'u-marcus-bell')).toBe(true)
    })

    it('rebaselines and builds from template, PM only', async () => {
      await rebaselineSchedule('p-p-1042')
      expect((await getProjectSchedule('p-p-1042'))!.summary!.finishSlipDays).toBe(0)

      write((db) => (db.scheduleTasks = db.scheduleTasks.filter((t) => t.projectId !== 'p-p-1071')))
      expect(await createScheduleFromTemplate('p-p-1071')).toBe(20)
      expect(await createScheduleFromTemplate('p-p-1071')).toBe(0)

      await signInAs('u-jordan-pike')
      await expect(updateScheduleTask('st-p-1042-c1', { percentComplete: 50 })).rejects.toThrow(/PM/)
    })
  })
})
