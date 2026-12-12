import { pinToday } from '@/lib/dates'
import {
  compareMeetingItems,
  getMeetingAgenda,
  getMeetingDigestPreview,
  getTrackerExport,
  groupMeetingItems,
  isMeetingItem,
  NO_AREA,
  sendMeetingDigest,
  signInAs,
  TRACKER_HEADERS,
  updateIssue,
  type MeetingItem,
} from '../api'
import { read, resetDemo } from '../store'

const PROJECT = 'p-p-1042'

const item = (over: Partial<MeetingItem>): MeetingItem => ({
  id: over.number ?? 'x',
  number: 'T-0001',
  title: 'Item',
  activityArea: 'Rack Build',
  system: '',
  status: 'In Progress',
  priority: 'Medium',
  dueDate: null,
  pastDueDays: null,
  nextStep: '',
  assigneeId: null,
  assigneeName: '',
  onAgenda: true,
  link: '/',
  ...over,
})

describe('meeting api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('includes open flagged or past due issues only', () => {
    pinToday(new Date(2026, 11, 12))
    expect(isMeetingItem({ status: 'In Progress', dueDate: null, meetingAgenda: true })).toBe(true)
    expect(isMeetingItem({ status: 'In Progress', dueDate: '2026-12-01', meetingAgenda: false })).toBe(true)
    expect(isMeetingItem({ status: 'In Progress', dueDate: '2026-12-20', meetingAgenda: false })).toBe(false)
    expect(isMeetingItem({ status: 'In Progress', dueDate: '2026-12-12', meetingAgenda: false })).toBe(false)
    expect(isMeetingItem({ status: 'Complete', dueDate: '2026-12-01', meetingAgenda: true })).toBe(false)
  })

  it('sorts most past due first, then priority, then due date', () => {
    const list = [
      item({ number: 'T-0004', priority: 'Low', dueDate: '2026-12-20' }),
      item({ number: 'T-0003', priority: 'Critical', dueDate: '2026-12-30' }),
      item({ number: 'T-0002', pastDueDays: 2, dueDate: '2026-12-10' }),
      item({ number: 'T-0005', priority: 'Low', dueDate: '2026-12-15' }),
      item({ number: 'T-0001', pastDueDays: 9, dueDate: '2026-12-03' }),
    ].sort(compareMeetingItems)
    expect(list.map((i) => i.number)).toEqual(['T-0001', 'T-0002', 'T-0003', 'T-0005', 'T-0004'])
  })

  it('puts areas with past due work first and blank areas last', () => {
    const groups = groupMeetingItems([
      item({ number: 'T-0001', activityArea: 'Audio', priority: 'High' }),
      item({ number: 'T-0002', activityArea: 'Audio' }),
      item({ number: 'T-0003', activityArea: '', pastDueDays: 4 }),
      item({ number: 'T-0004', activityArea: 'Video', pastDueDays: 1 }),
    ])
    expect(groups.map((g) => g.area)).toEqual(['Video', 'Audio', NO_AREA])
    expect(groups[0].pastDue).toBe(1)
  })

  it('builds the agenda for a project with matching stats', async () => {
    const agenda = (await getMeetingAgenda(PROJECT))!
    const items = agenda.groups.flatMap((g) => g.items)
    const db = read()
    const expected = db.issues.filter((i) => i.projectId === PROJECT && isMeetingItem(i)).length
    expect(items.length).toBe(expected)
    expect(agenda.stats.total).toBe(expected)
    expect(agenda.stats.pastDue).toBe(items.filter((i) => (i.pastDueDays ?? 0) > 0).length)
    expect(agenda.project.code).toBe('HOWATLAN-0021142')
    expect(await getMeetingAgenda('nope')).toBeNull()
  })

  it('drops an issue once it is closed or unflagged and no longer late', async () => {
    const issue = read().issues.find((i) => i.projectId === PROJECT && i.status !== 'Complete' && i.status !== 'Cancelled')!
    await updateIssue(issue.id, { meetingAgenda: true, dueDate: null })
    const has = async () => (await getMeetingAgenda(PROJECT))!.groups.some((g) => g.items.some((i) => i.id === issue.id))
    expect(await has()).toBe(true)
    await updateIssue(issue.id, { meetingAgenda: false })
    expect(await has()).toBe(false)
    await updateIssue(issue.id, { dueDate: '2020-01-01' })
    expect(await has()).toBe(true)
    await updateIssue(issue.id, { status: 'Complete' })
    expect(await has()).toBe(false)
  })

  it('exports rows keyed by the tracker headers, in meeting order', async () => {
    const exp = (await getTrackerExport(PROJECT))!
    const agenda = (await getMeetingAgenda(PROJECT))!
    expect(TRACKER_HEADERS).toHaveLength(25)
    expect(exp.sheetName).toBe('Tracker')
    expect(exp.fileName).toMatch(/^HOWATLAN-0021142 Meeting agenda \d{4}-\d{2}-\d{2}\.xlsx$/)
    expect(exp.rows.map((r) => r['TASK NUM'])).toEqual(agenda.groups.flatMap((g) => g.items.map((i) => i.number)))
    for (const row of exp.rows) expect(Object.keys(row)).toEqual([...TRACKER_HEADERS])
    const all = (await getTrackerExport(PROJECT, 'all'))!
    expect(all.rows.length).toBe(read().issues.filter((i) => i.projectId === PROJECT).length)
  })

  it('fills people, emails and the agenda flag the way the sheet does', async () => {
    const issue = read().issues.find((i) => i.projectId === PROJECT && i.status !== 'Complete' && i.status !== 'Cancelled')!
    await updateIssue(issue.id, { meetingAgenda: true, assigneeId: 'u-wes-harlan', nextStep: 'Confirm rack elevation with DE' })
    const row = (await getTrackerExport(PROJECT))!.rows.find((r) => r['TASK NUM'] === `T-${String(issue.seq).padStart(4, '0')}`)!
    const wes = read().users.find((u) => u.id === 'u-wes-harlan')!
    expect(row['ASSIGNED TO']).toBe(wes.name)
    expect(row['ASSIGNED TO EMAIL']).toBe(wes.email)
    expect(row['UPDATE-NEXT']).toBe('Confirm rack elevation with DE')
    expect(row['Include in Meeting Agenda']).toBe('Yes')
    expect(row['Modified By']).toBe('Marcus Bell')
    expect(row['DATE CREATED']).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('previews the team digest without sending, and sends to the team but not me', async () => {
    const before = read().outbox.length
    const preview = (await getMeetingDigestPreview(PROJECT))!
    expect(read().outbox.length).toBe(before)
    expect(preview.event).toBe('meeting.digest')
    expect(preview.link).toBe(`/projects/${PROJECT}/meeting`)
    expect(preview.subject).toMatch(/^HOWATLAN-0021142 weekly meeting:/)
    const agenda = (await getMeetingAgenda(PROJECT))!
    expect(preview.digestItems).toHaveLength(agenda.stats.total)

    const sent = await sendMeetingDigest(PROJECT)
    const db = read()
    const msg = db.outbox[0]
    expect(db.outbox.length).toBe(before + 1)
    expect(msg.event).toBe('meeting.digest')
    expect(sent).toBe(msg.to.length)
    const me = db.users.find((u) => u.id === 'u-marcus-bell')!
    expect(msg.to).not.toContain(me.email)
    const clients = db.projectMembers
      .filter((m) => m.projectId === PROJECT && m.role === 'client')
      .map((m) => db.users.find((u) => u.id === m.userId)?.email)
    for (const c of clients) expect(msg.to).not.toContain(c)
  })
})
