import {
  addComment,
  addIssuePerson,
  canCloseIssue,
  canReopenIssue,
  closeIssue,
  createIssue,
  getIssueHistory,
  removeIssuePerson,
  reopenIssue,
  setWatching,
  signInAs,
  updateIssue,
} from '../api'
import { read, resetDemo } from '../store'

const PROJECT = 'p-p-1042' // Marcus Bell is the PM

async function freshIssue(assigneeId = 'u-wes-harlan') {
  await signInAs('u-marcus-bell')
  return createIssue({ projectId: PROJECT, title: 'Stage left wedge buzzing', assigneeId })
}

describe('canCloseIssue', () => {
  const issue = { id: 'i1', ownerPmId: 'pm', assigneeId: 'as' }
  const member = (id: string) => ({ id, appRole: 'member' as const })

  it('lets the owner PM and admins complete or cancel', () => {
    expect(canCloseIssue(member('pm'), issue, 'Complete')).toBe(true)
    expect(canCloseIssue(member('pm'), issue, 'Cancelled')).toBe(true)
    expect(canCloseIssue({ id: 'x', appRole: 'admin' }, issue, 'Cancelled')).toBe(true)
  })

  it('lets the assignee and responsible people complete but not cancel', () => {
    expect(canCloseIssue(member('as'), issue, 'Complete')).toBe(true)
    expect(canCloseIssue(member('as'), issue, 'Cancelled')).toBe(false)
    const people = [{ issueId: 'i1', personId: 'r', role: 'responsible' as const }]
    expect(canCloseIssue(member('r'), issue, 'Complete', people)).toBe(true)
    expect(canCloseIssue(member('r'), issue, 'Cancelled', people)).toBe(false)
  })

  it('refuses everyone else', () => {
    expect(canCloseIssue(member('someone'), issue, 'Complete')).toBe(false)
    const watcher = [{ issueId: 'i1', personId: 'w', role: 'watcher' as const }]
    expect(canCloseIssue(member('w'), issue, 'Complete', watcher)).toBe(false)
  })

  it('only lets the owner PM or an admin reopen', () => {
    expect(canReopenIssue(member('pm'), issue)).toBe(true)
    expect(canReopenIssue({ id: 'x', appRole: 'admin' }, issue)).toBe(true)
    expect(canReopenIssue(member('as'), issue)).toBe(false)
  })
})

describe('task detail api', () => {
  beforeEach(() => resetDemo())

  it('completing sets the closed date, saves the note and notifies inform on complete', async () => {
    const issue = await freshIssue()
    await addIssuePerson(issue.id, 'u-jordan-pike', 'informComplete')
    await addIssuePerson(issue.id, 'c-carla-mendes', 'informComplete')
    await signInAs('u-wes-harlan')
    const closed = await closeIssue(issue.id, 'Complete', 'Replaced the cable, tested from FOH')

    expect(closed.status).toBe('Complete')
    expect(closed.closedDate).toBe(new Date().toISOString().slice(0, 10))
    const db = read()
    expect(db.comments.some((c) => c.issueId === issue.id && c.body === 'Closed as complete: Replaced the cable, tested from FOH')).toBe(true)
    const closedNotes = db.notifications.filter((n) => n.event === 'issue.closed' && n.link.endsWith(issue.id))
    expect(closedNotes.map((n) => n.userId)).toEqual(expect.arrayContaining(['u-jordan-pike', 'u-marcus-bell']))
    expect(closedNotes.every((n) => n.userId !== 'u-wes-harlan')).toBe(true)
    expect(closedNotes[0].body).toContain('tested from FOH')
    // Outside contacts on the inform list get the email
    expect(db.outbox.some((o) => o.event === 'issue.closed' && o.to.includes('cmendes@brightbuild.example'))).toBe(true)
  })

  it('requires a note to close', async () => {
    const issue = await freshIssue()
    await expect(closeIssue(issue.id, 'Complete', '   ')).rejects.toThrow('note')
    expect(read().issues.find((i) => i.id === issue.id)!.status).toBe('Not Started')
  })

  it('only the owner PM or an admin can cancel or reopen', async () => {
    const issue = await freshIssue()
    await signInAs('u-wes-harlan')
    await expect(closeIssue(issue.id, 'Cancelled', 'Not needed')).rejects.toThrow('task owner')
    await closeIssue(issue.id, 'Complete', 'Done')
    await expect(reopenIssue(issue.id)).rejects.toThrow('task owner')

    await signInAs('u-andy-egan')
    const reopened = await reopenIssue(issue.id, 'In Progress', 'Buzz is back')
    expect(reopened.status).toBe('In Progress')
    expect(reopened.closedDate).toBeNull()
    expect(read().comments.some((c) => c.issueId === issue.id && c.body === 'Reopened: Buzz is back')).toBe(true)
  })

  it('@mentioning someone creates a notification for them', async () => {
    const issue = await freshIssue()
    await addComment(issue.id, '@Jordan Pike can you check the DSP gain?', ['u-jordan-pike'])
    const n = read().notifications.find((x) => x.userId === 'u-jordan-pike' && x.event === 'issue.mentioned')
    expect(n?.title).toMatch(/^Marcus Bell mentioned you on HOWATLAN-0021142 T-\d{4}$/)
    expect(n?.link).toBe(`/projects/${PROJECT}/tasks/${issue.id}`)
  })

  it('adds and removes people with an audit trail and tells the person added', async () => {
    const issue = await freshIssue()
    await addIssuePerson(issue.id, 'u-jordan-pike', 'consulted')
    await addIssuePerson(issue.id, 'u-jordan-pike', 'consulted') // no duplicate
    let db = read()
    expect(db.issuePeople.filter((p) => p.issueId === issue.id && p.personId === 'u-jordan-pike')).toHaveLength(1)
    expect(db.notifications.some((n) => n.userId === 'u-jordan-pike' && n.title.includes('as consulted'))).toBe(true)

    await removeIssuePerson(issue.id, 'u-jordan-pike', 'consulted')
    db = read()
    expect(db.issuePeople.some((p) => p.issueId === issue.id && p.personId === 'u-jordan-pike')).toBe(false)

    const history = await getIssueHistory(issue.id)
    expect(history.map((h) => h.summary)).toEqual(
      expect.arrayContaining(['added Jordan Pike as consulted', 'removed Jordan Pike from consulted']),
    )
  })

  it('watch and unwatch for the current user', async () => {
    const issue = await freshIssue()
    await signInAs('u-dana-whitfield')
    await setWatching(issue.id, true)
    expect(read().issuePeople.some((p) => p.issueId === issue.id && p.personId === 'u-dana-whitfield' && p.role === 'watcher')).toBe(true)
    await setWatching(issue.id, false)
    expect(read().issuePeople.some((p) => p.issueId === issue.id && p.personId === 'u-dana-whitfield')).toBe(false)
  })

  it('history shows names and readable values', async () => {
    const issue = await freshIssue()
    const loc = read().locations.find((l) => l.projectId === PROJECT)!
    await updateIssue(issue.id, { assigneeId: 'u-jordan-pike', dueDate: '2027-01-15', meetingAgenda: true, locationId: loc.id, tags: ['blocking commissioning'] })
    const history = await getIssueHistory(issue.id)
    const by = (field: string) => history.find((h) => h.field === field)!

    expect(by('assigneeId')).toMatchObject({ actorName: 'Marcus Bell', fieldLabel: 'Assignee', oldText: 'Wes Harlan', newText: 'Jordan Pike' })
    expect(by('dueDate')).toMatchObject({ oldText: null, newText: 'Jan 15, 2027', summary: 'changed Due date to Jan 15, 2027' })
    expect(by('meetingAgenda')).toMatchObject({ oldText: 'No', newText: 'Yes' })
    expect(by('locationId').newText).toBe(`${loc.building}, ${loc.room}`)
    expect(by('tags').newText).toBe('blocking commissioning')
    expect(history.at(-1)!.summary).toBe('logged this task')
  })
})
