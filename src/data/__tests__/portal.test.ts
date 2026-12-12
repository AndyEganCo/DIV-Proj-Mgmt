import {
  addComment,
  addPortalComment,
  decideClientApproval,
  getClientSignOff,
  getIssueHistory,
  getPortalItem,
  getPortalProject,
  isClientUser,
  listPortalDocuments,
  listPortalItems,
  listPortalProjects,
  requestClientApproval,
  signInAs,
} from '../api'
import { read, resetDemo, write } from '../store'

const CLIENT = 'u-renee-ellison'
const P = 'p-p-1042'

const pmOf = (projectId: string) => read().projects.find((p) => p.id === projectId)!.pmId
const internalItem = () => read().issues.find((i) => i.projectId === P && !i.clientVisible)!
const pending = () => read().clientApprovals.filter((a) => a.projectId === P && a.status === 'requested')

describe('client portal access', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs(CLIENT)
  })

  it('knows a client account from a Diversified one', () => {
    const db = read()
    expect(isClientUser(db.users.find((u) => u.id === CLIENT)!)).toBe(true)
    expect(isClientUser(db.users.find((u) => u.id === 'u-marcus-bell')!)).toBe(false)
  })

  it('lists only the client own project', async () => {
    const projects = await listPortalProjects()
    expect(projects.map((p) => p.id)).toEqual([P])
    expect(projects[0]).toMatchObject({ clientName: 'Grace Fellowship Church', pm: { name: 'Marcus Bell' } })
    expect(projects[0].counts.needsSignOff).toBeGreaterThanOrEqual(3)
  })

  it('never loads another project, its items or its documents', async () => {
    const other = read().projects.find((p) => p.id !== P)!.id
    await expect(getPortalProject(other)).rejects.toThrow('Project not found')
    await expect(listPortalItems(other)).rejects.toThrow('Project not found')
    await expect(listPortalDocuments(other)).rejects.toThrow('Project not found')
    await expect(getPortalProject('p-nope')).rejects.toThrow('Project not found')
    const otherIssue = read().issues.find((i) => i.projectId === other && i.clientVisible)!
    await expect(getPortalItem(otherIssue.id)).rejects.toThrow('Item not found')
    await expect(addPortalComment(otherIssue.id, 'hello')).rejects.toThrow('Item not found')
  })

  it('does not open a project of the client org unless the client is a member', async () => {
    write((db) => (db.projectMembers = db.projectMembers.filter((m) => m.userId !== CLIENT)))
    expect(await listPortalProjects()).toEqual([])
    await expect(getPortalProject(P)).rejects.toThrow('Project not found')
  })

  it('does not open a project of another org even with a client membership', async () => {
    const other = read().projects.find((p) => p.id !== P)!.id
    write((db) => db.projectMembers.push({ projectId: other, userId: CLIENT, role: 'client' }))
    expect((await listPortalProjects()).map((p) => p.id)).toEqual([P])
    await expect(getPortalProject(other)).rejects.toThrow('Project not found')
  })

  it('never shows a non client visible issue', async () => {
    const items = await listPortalItems(P)
    const db = read()
    expect(items.length).toBeGreaterThan(5)
    expect(items.every((i) => db.issues.find((x) => x.id === i.id)!.clientVisible)).toBe(true)
    const hidden = internalItem()
    expect(items.some((i) => i.id === hidden.id)).toBe(false)
    await expect(getPortalItem(hidden.id)).rejects.toThrow('Item not found')
    await expect(addPortalComment(hidden.id, 'hello')).rejects.toThrow('Item not found')
    await expect(decideClientApproval(hidden.id, 'approved')).rejects.toThrow('Item not found')
  })

  it('leaves out internal fields, internal notes and change order values', async () => {
    const items = await listPortalItems(P)
    for (const key of ['nextStep', 'assigneeId', 'ownerPmId', 'tags', 'meetingAgenda']) expect(items[0]).not.toHaveProperty(key)
    const withNotes = read().issues.find(
      (i) => i.projectId === P && i.clientVisible && read().comments.some((c) => c.issueId === i.id && !c.clientVisible),
    )!
    const shown = new Set((await getPortalItem(withNotes.id)).comments.map((c) => c.id))
    const comments = read().comments.filter((c) => c.issueId === withNotes.id)
    expect(comments.filter((c) => !c.clientVisible).some((c) => shown.has(c.id))).toBe(false)
    expect([...shown].every((id) => comments.find((c) => c.id === id)?.clientVisible)).toBe(true)

    const docs = await listPortalDocuments(P)
    expect(docs.map((d) => d.type).sort()).toEqual(['Drawing Set', 'Submittal'])
    expect(docs.every((d) => !('value' in d))).toBe(true)
  })

  it('puts sign off requests first', async () => {
    const items = await listPortalItems(P)
    const firstOther = items.findIndex((i) => i.approval?.status !== 'requested')
    expect(items.slice(0, firstOther).every((i) => i.approval?.status === 'requested')).toBe(true)
    expect(items.slice(firstOther).some((i) => i.approval?.status === 'requested')).toBe(false)
  })

  it('keeps internal people out of the portal api', async () => {
    await signInAs('u-marcus-bell')
    await expect(listPortalProjects()).rejects.toThrow('The portal is for client accounts')
    await expect(getPortalItem(pending()[0].issueId)).rejects.toThrow('The portal is for client accounts')
  })
})

describe('client sign off', () => {
  beforeEach(() => resetDemo())

  it('demo flow: PM shares an item, the client approves it, the PM is told', async () => {
    await signInAs('u-marcus-bell')
    const issue = internalItem()
    await requestClientApproval(issue.id, 'Grommet is in. Please sign off.')
    expect(read().issues.find((i) => i.id === issue.id)!.clientVisible).toBe(true)
    const ask = read().notifications.find((n) => n.userId === CLIENT && n.event === 'client.approvalRequested' && n.link.endsWith(issue.id))
    expect(ask?.link).toBe(`/portal/projects/${P}/items/${issue.id}`)
    expect(read().outbox.some((m) => m.to.includes('renee.ellison@gracefellowship.example') && m.link === ask?.link)).toBe(true)

    await signInAs(CLIENT)
    const item = await getPortalItem(issue.id)
    expect(item.approval).toMatchObject({ status: 'requested', requestNote: 'Grommet is in. Please sign off.', requestedByName: 'Marcus Bell' })
    await decideClientApproval(issue.id, 'approved', 'Looks right from the booth.')

    const db = read()
    const notice = db.notifications.find(
      (n) => n.userId === 'u-marcus-bell' && n.event === 'client.approved' && n.link === `/projects/${P}/issues/${issue.id}`,
    )
    expect(notice?.title).toMatch(/^Renee Ellison signed off on HOWATLAN-0021142 T-\d{4}$/)
    expect(db.notifications.some((n) => n.userId === CLIENT && n.event === 'client.approved')).toBe(false)
    expect((await getPortalItem(issue.id)).approval).toMatchObject({
      status: 'approved',
      decidedByName: 'Renee Ellison',
      decisionNote: 'Looks right from the booth.',
    })
    expect((await getPortalItem(issue.id)).comments.at(-1)?.body).toBe('Signed off: Looks right from the booth.')

    await signInAs('u-marcus-bell')
    const history = await getIssueHistory(issue.id)
    expect(history.some((h) => h.fieldLabel === 'Client sign off' && h.newText === 'Signed off' && h.actorName === 'Renee Ellison')).toBe(true)
    expect(history.some((h) => h.field === 'clientVisible' && h.newText === 'Yes')).toBe(true)
    expect((await getClientSignOff(issue.id)).approval?.status).toBe('approved')
  })

  it('needs a reason to send an item back, and tells the PM', async () => {
    await signInAs(CLIENT)
    const id = pending()[0].issueId
    await expect(decideClientApproval(id, 'rejected', ' ')).rejects.toThrow('Tell the team what still needs work')
    await decideClientApproval(id, 'rejected', 'Two grilles still look white.')
    expect(
      read().notifications.some((n) => n.userId === pmOf(P) && n.event === 'client.rejected' && n.body.includes('Two grilles still look white.')),
    ).toBe(true)
    await expect(decideClientApproval(id, 'approved')).rejects.toThrow('Nothing is waiting for your sign off')
  })

  it('only the PM or an admin can ask, and not twice', async () => {
    const issue = internalItem()
    await signInAs('u-wes-harlan')
    await expect(requestClientApproval(issue.id, 'Please')).rejects.toThrow('Only the PM or an admin')
    await signInAs(CLIENT)
    await expect(requestClientApproval(issue.id, 'Please')).rejects.toThrow('Client accounts cannot do this')
    await signInAs('u-andy-egan')
    await expect(requestClientApproval(issue.id, '  ')).rejects.toThrow('Say what you are asking')
    await requestClientApproval(issue.id, 'Please')
    await expect(requestClientApproval(issue.id, 'Again')).rejects.toThrow('Already waiting on the client')
  })

  it('will not ask on a project with no client login', async () => {
    await signInAs('u-andy-egan')
    const issue = read().issues.find((i) => i.projectId !== P && i.status !== 'Cancelled')!
    await expect(requestClientApproval(issue.id, 'Please')).rejects.toThrow('No client contact has portal access')
  })
})

describe('shared messages', () => {
  beforeEach(() => resetDemo())

  it('a client message is shared and reaches the PM', async () => {
    await signInAs(CLIENT)
    const id = pending()[0].issueId
    await expect(addPortalComment(id, '   ')).rejects.toThrow('Write a message first')
    await addPortalComment(id, 'Can we look at this Sunday?')
    expect((await getPortalItem(id)).comments.at(-1)).toMatchObject({
      body: 'Can we look at this Sunday?',
      side: 'client',
      authorName: 'Renee Ellison',
    })
    expect(read().notifications.some((n) => n.userId === pmOf(P) && n.event === 'client.commented')).toBe(true)
  })

  it('an internal update stays internal unless the PM shares it', async () => {
    await signInAs('u-marcus-bell')
    const id = pending()[0].issueId
    await addComment(id, 'Painter invoice is high, check with accounting')
    await addComment(id, 'Touched up two more grilles today.', [], { shareWithClient: true })
    await expect(addComment(internalItem().id, 'x', [], { shareWithClient: true })).rejects.toThrow('Make the issue client visible')
    await signInAs(CLIENT)
    const bodies = (await getPortalItem(id)).comments.map((c) => c.body)
    expect(bodies).toContain('Touched up two more grilles today.')
    expect(bodies).not.toContain('Painter invoice is high, check with accounting')
    expect(read().notifications.some((n) => n.userId === CLIENT && n.title.startsWith('New update on'))).toBe(true)
  })
})
