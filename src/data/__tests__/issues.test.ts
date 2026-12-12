import { addComment, createIssue, listIssues, signInAs, updateIssue } from '../api'
import { read, resetDemo } from '../store'

describe('issues api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
  })

  it('creates an issue with the next number and notifies the assignee and PM', async () => {
    const before = await listIssues({ projectId: 'p-p-1042' })
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Rack 2 door will not close', assigneeId: 'u-jordan-pike' })
    expect(issue.seq).toBe(Math.max(...before.map((i) => i.seq)) + 1)
    const db = read()
    const notified = db.notifications.filter((n) => n.link.endsWith(issue.id)).map((n) => n.userId)
    expect(notified).toContain('u-jordan-pike')
    expect(notified).toContain('u-marcus-bell')
    expect(notified).not.toContain('u-wes-harlan')
    expect(db.outbox.some((o) => o.event === 'issue.created' && o.channel === 'email')).toBe(true)
  })

  it('sets and clears closed date with status', async () => {
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Test close' })
    const closed = await updateIssue(issue.id, { status: 'Complete' })
    expect(closed.closedDate).toBeTruthy()
    const reopened = await updateIssue(issue.id, { status: 'In Progress' })
    expect(reopened.closedDate).toBeNull()
  })

  it('records field changes in the activity log', async () => {
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Track me' })
    await updateIssue(issue.id, { priority: 'Critical' })
    const entry = read().activity.find((a) => a.entityId === issue.id && a.field === 'priority')
    expect(entry).toMatchObject({ oldValue: 'Medium', newValue: 'Critical', actorId: 'u-wes-harlan' })
  })

  it('notifies mentioned people', async () => {
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Mention test' })
    await addComment(issue.id, 'Can you look at this?', ['u-ryan-feld'])
    expect(read().notifications.some((n) => n.userId === 'u-ryan-feld' && n.event === 'issue.mentioned')).toBe(true)
  })
})
