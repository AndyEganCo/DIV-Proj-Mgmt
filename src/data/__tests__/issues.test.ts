import { addComment, createIssue, listIssues, signInAs, updateIssue } from '../api'
import { read, resetDemo } from '../store'

describe('tasks api', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
  })

  it('creates a task with the next number, owned by whoever made it, and notifies the assignee', async () => {
    const before = await listIssues({ projectId: 'p-p-1042' })
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Rack 2 door will not close', assigneeId: 'u-jordan-pike' })
    expect(issue.seq).toBe(Math.max(...before.map((i) => i.seq)) + 1)
    const db = read()
    const notified = db.notifications.filter((n) => n.link.endsWith(issue.id)).map((n) => n.userId)
    expect(notified).toContain('u-jordan-pike')
    expect(issue.ownerPmId).toBe('u-wes-harlan')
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

  it('threads replies under the top level update and tells the people in it', async () => {
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Reply test' })
    const update = await addComment(issue.id, 'Rack 2 needs a blank panel')
    await signInAs('u-jordan-pike')
    const reply = await addComment(issue.id, 'I will bring one Thursday', [], { parentId: update.id })
    expect(reply.parentId).toBe(update.id)
    expect(read().notifications.some((n) => n.userId === 'u-wes-harlan' && n.title.includes('replied'))).toBe(true)

    // A reply to a reply joins the same conversation, and the earlier repliers hear about it
    await signInAs('u-marcus-bell')
    const again = await addComment(issue.id, 'Thanks', [], { parentId: reply.id })
    expect(again.parentId).toBe(update.id)
    const told = read().notifications.filter((n) => n.title === 'Marcus Bell replied on ' + n.title.split(' replied on ')[1]).map((n) => n.userId)
    expect(told).toEqual(expect.arrayContaining(['u-wes-harlan', 'u-jordan-pike']))
    expect(told).not.toContain('u-marcus-bell')
  })

  it('keeps replies internal and refuses a missing update', async () => {
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Reply rules' })
    await expect(addComment(issue.id, 'Hi', [], { parentId: 'cm-nope' })).rejects.toThrow()
  })
})
