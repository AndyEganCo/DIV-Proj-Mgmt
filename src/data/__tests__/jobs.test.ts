import { pinToday } from '@/lib/dates'
import { describeJobRun, listJobRuns, pastDueStep, runDailyJobs, runDailyJobsIfDue, signInAs } from '../api'
import { buildSeed } from '../seed'
import { read, resetDemo, write } from '../store'
import type { Issue } from '../types'

const TODAY = '2026-12-12'
const P = 'p-p-1042'

function issue(over: Partial<Issue>): Issue {
  return {
    id: 'x',
    projectId: P,
    seq: 900,
    title: 'Test task',
    description: '',
    activityArea: '',
    system: '',
    reason: '',
    locationId: null,
    priority: 'Medium',
    status: 'In Progress',
    startDate: null,
    dueDate: null,
    closedDate: null,
    nextStep: '',
    ownerPmId: 'u-marcus-bell',
    assigneeId: 'u-jordan-pike',
    meetingAgenda: false,
    clientVisible: false,
    tags: [],
    documentRevisionId: null,
    blockedByIssueIds: [],
    createdAt: `${TODAY}T09:00:00.000Z`,
    createdById: 'u-marcus-bell',
    updatedAt: `${TODAY}T09:00:00.000Z`,
    updatedById: 'u-marcus-bell',
    ...over,
  }
}

/** Seeded people and projects, but only the given issues and a clean slate of runs and messages. */
function onlyIssues(...issues: Issue[]) {
  write((db) => {
    db.issues = issues
    db.issuePeople = []
    db.notifications = []
    db.outbox = []
    db.jobRuns = []
  })
}

function jordanOnDailyEmail() {
  write((db) => {
    db.notificationPrefs = db.notificationPrefs.filter((p) => !(p.userId === 'u-jordan-pike' && p.channel === 'email'))
    db.notificationPrefs.push({ userId: 'u-jordan-pike', channel: 'email', frequency: 'daily' })
  })
}

const noticesFor = (userId: string, event: string) => read().notifications.filter((n) => n.userId === userId && n.event === event)

describe('daily jobs', () => {
  beforeEach(() => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
  })
  afterEach(() => pinToday(null))

  it('reminds the assignee and responsible people two days out, and not three', async () => {
    onlyIssues(issue({ id: 'soon', seq: 1, dueDate: '2026-12-14' }), issue({ id: 'later', seq: 2, dueDate: '2026-12-15' }))
    write((db) => db.issuePeople.push({ issueId: 'soon', personId: 'u-wes-harlan', personKind: 'user', role: 'responsible' }))

    const run = await runDailyJobs(TODAY)

    expect(run.summary.dueSoon).toBe(1)
    expect(noticesFor('u-jordan-pike', 'issue.dueSoon').map((n) => n.title)).toEqual(['HOWATLAN-0021142 T-0001 is due in 2 days'])
    expect(noticesFor('u-wes-harlan', 'issue.dueSoon')).toHaveLength(1)
    // The owner PM is not chased for due soon items
    expect(noticesFor('u-marcus-bell', 'issue.dueSoon')).toHaveLength(0)
  })

  it('sends due soon to the owner PM when nobody is assigned', async () => {
    onlyIssues(issue({ id: 'orphan', seq: 3, dueDate: TODAY, assigneeId: null }))
    await runDailyJobs(TODAY)
    expect(noticesFor('u-marcus-bell', 'issue.dueSoon').map((n) => n.title)).toEqual(['HOWATLAN-0021142 T-0003 is due today'])
  })

  it('escalates past due items to the owner PM', async () => {
    onlyIssues(issue({ id: 'late', seq: 4, dueDate: '2026-12-09' }))
    const run = await runDailyJobs(TODAY)
    expect(run.summary.pastDue).toBe(1)
    expect(noticesFor('u-jordan-pike', 'issue.pastDue')[0].title).toBe('HOWATLAN-0021142 T-0004 is 3 days past due')
    expect(noticesFor('u-marcus-bell', 'issue.pastDue')[0].body).toContain('Marcus Bell is copied as the task owner')
    expect(read().outbox.some((m) => m.event === 'issue.pastDue' && m.to.includes('marcus.bell@onediversified.example'))).toBe(true)
  })

  it('skips closed, on hold and undated tasks', async () => {
    onlyIssues(
      issue({ id: 'done', seq: 5, dueDate: '2026-12-09', status: 'Complete', closedDate: '2026-12-10' }),
      issue({ id: 'hold', seq: 6, dueDate: '2026-12-09', status: 'On Hold' }),
      issue({ id: 'nodate', seq: 7, dueDate: null }),
    )
    const run = await runDailyJobs(TODAY)
    expect(run.summary.dueSoon + run.summary.pastDue).toBe(0)
  })

  it('never sends the same reminder or digest twice on a rerun', async () => {
    onlyIssues(issue({ id: 'soon', seq: 1, dueDate: '2026-12-13', meetingAgenda: true }), issue({ id: 'late', seq: 2, dueDate: '2026-12-10' }))
    jordanOnDailyEmail()

    const first = await runDailyJobs(TODAY)
    const counts = { notifications: read().notifications.length, outbox: read().outbox.length }
    const second = await runDailyJobs(TODAY)

    expect(first.summary).toEqual({ dueSoon: 1, pastDue: 1, dailyDigests: 1, meetingDigests: 1 })
    expect(second.summary).toEqual({ dueSoon: 0, pastDue: 0, dailyDigests: 0, meetingDigests: 0 })
    expect(describeJobRun(second)).toBe('Nothing new to send')
    expect({ notifications: read().notifications.length, outbox: read().outbox.length }).toEqual(counts)
  })

  it('escalates past due in steps: day 1, day 3, then weekly', async () => {
    expect([0, 1, 2, 3, 6, 7, 13, 14].map(pastDueStep)).toEqual([null, '1', '1', '3', '3', 'w1', 'w1', 'w2'])

    onlyIssues(issue({ id: 'late', seq: 1, dueDate: '2026-12-11' }))
    expect((await runDailyJobs('2026-12-12')).summary.pastDue).toBe(1)
    expect((await runDailyJobs('2026-12-13')).summary.pastDue).toBe(0)
    expect((await runDailyJobs('2026-12-14')).summary.pastDue).toBe(1)
  })

  it('reminds again when the due date moves', async () => {
    onlyIssues(issue({ id: 'soon', seq: 1, dueDate: '2026-12-13' }))
    await runDailyJobs(TODAY)
    write((db) => (db.issues[0].dueDate = '2026-12-14'))
    expect((await runDailyJobs(TODAY)).summary.dueSoon).toBe(1)
  })

  it('sends daily digest people one email that rolls up the reminders', async () => {
    onlyIssues(issue({ id: 'late', seq: 8, dueDate: '2026-12-08' }))
    jordanOnDailyEmail()
    await runDailyJobs(TODAY)
    const mine = read().outbox.filter((m) => m.channel === 'email' && m.to.includes('jordan.pike@onediversified.example'))
    expect(mine).toHaveLength(1)
    expect(mine[0].digestKind).toBe('daily')
    expect(mine[0].digestItems?.map((d) => d.title)).toContain('HOWATLAN-0021142 T-0008 is 4 days past due')
  })

  it('sends one weekly meeting digest per project with agenda items, past due first', async () => {
    onlyIssues(
      issue({ id: 'a', seq: 1, dueDate: '2026-12-20', meetingAgenda: true, priority: 'Critical' }),
      issue({ id: 'b', seq: 2, dueDate: '2026-12-05', meetingAgenda: true }),
      issue({ id: 'c', seq: 3, dueDate: '2026-12-20', meetingAgenda: false }),
    )
    await runDailyJobs(TODAY)
    const digests = read().outbox.filter((m) => m.digestKind === 'meeting')
    expect(digests).toHaveLength(1)
    expect(digests[0].subject).toBe('HOWATLAN-0021142 weekly meeting: 1 past due, 2 items to cover')
    expect(digests[0].link).toBe(`/projects/${P}/meeting`)
    expect(digests[0].to).toContain('marcus.bell@onediversified.example')
    // Same email the meeting view sends: past due first
    expect(digests[0].digestItems!.map((d) => d.link)).toEqual([`/projects/${P}/tasks/b`, `/projects/${P}/tasks/a`])

    // Saturday and Sunday are the same week; the next Monday sends a fresh one
    expect((await runDailyJobs('2026-12-13')).summary.meetingDigests).toBe(0)
    expect((await runDailyJobs('2026-12-14')).summary.meetingDigests).toBe(1)
  })

  it('runs once per day on app load, then stays quiet', async () => {
    write((db) => (db.jobRuns = db.jobRuns.filter((r) => r.date !== TODAY)))
    const first = await runDailyJobsIfDue()
    expect(first?.trigger).toBe('auto')
    expect(await runDailyJobsIfDue()).toBeNull()
  })

  it('records who ran it by hand in the history', async () => {
    await signInAs('u-andy-egan')
    await runDailyJobs(TODAY)
    const [latest] = await listJobRuns()
    expect(latest).toMatchObject({ trigger: 'manual', ranByName: 'Andy Egan', date: TODAY })
  })
})

describe('seeded job history', () => {
  afterEach(() => pinToday(null))

  it('seeds yesterday as the last run, so today still has work to do', () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    const db = buildSeed()
    expect(db.jobRuns).toHaveLength(1)
    expect(db.jobRuns[0]).toMatchObject({ id: 'job-seed-1', date: '2026-12-11', trigger: 'auto' })
    expect(db.notifications.some((n) => n.event === 'issue.pastDue')).toBe(true)
  })
})
