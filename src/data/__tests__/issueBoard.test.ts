import { addAttachment, listIssueRows, listMyNotifications, moveIssueOnBoard, planBoardMove, signInAs } from '../api'
import { read, resetDemo } from '../store'

const issue = (id: string) => read().issues.find((i) => i.id === id)!

describe('planBoardMove', () => {
  const open = { status: 'In Progress' as const, assigneeId: 'u-a', system: 'Audio' }

  it('does nothing when the card stays in its column', () => {
    expect(planBoardMove(open, 'status', 'In Progress')).toEqual({ kind: 'unchanged' })
    expect(planBoardMove(open, 'assignee', 'u-a')).toEqual({ kind: 'unchanged' })
    expect(planBoardMove(open, 'system', 'Audio')).toEqual({ kind: 'unchanged' })
  })

  it('asks for a close note when moving to Complete or Cancelled', () => {
    expect(planBoardMove(open, 'status', 'Complete')).toEqual({ kind: 'needsCloseNote', status: 'Complete' })
    expect(planBoardMove(open, 'status', 'Cancelled')).toEqual({ kind: 'needsCloseNote', status: 'Cancelled' })
  })

  it('reopens a closed issue dragged to an open column', () => {
    expect(planBoardMove({ ...open, status: 'Complete' }, 'status', 'On Hold')).toEqual({ kind: 'reopen', status: 'On Hold' })
  })

  it('patches the grouped field', () => {
    expect(planBoardMove(open, 'status', 'On Hold')).toEqual({ kind: 'patch', patch: { status: 'On Hold' } })
    expect(planBoardMove(open, 'assignee', '')).toEqual({ kind: 'patch', patch: { assigneeId: null } })
    expect(planBoardMove(open, 'system', 'Video')).toEqual({ kind: 'patch', patch: { system: 'Video' } })
  })

  it('refuses a status that does not exist', () => {
    expect(() => planBoardMove(open, 'status', 'Done')).toThrow('Unknown status')
  })
})

describe('moveIssueOnBoard', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('changes status, audits it and notifies the assignee like any status change', async () => {
    // T-0006 on HOWATLAN-0021142 is In Progress and assigned to Aisha Morgan
    const result = await moveIssueOnBoard('i-p-1042-6', 'status', 'On Hold')
    expect(result.kind).toBe('moved')
    expect(issue('i-p-1042-6').status).toBe('On Hold')
    const audit = read().activity.filter((a) => a.entityId === 'i-p-1042-6' && a.field === 'status').at(-1)
    expect(audit).toMatchObject({ oldValue: 'In Progress', newValue: 'On Hold', actorId: 'u-marcus-bell' })
    await signInAs('u-aisha-morgan')
    const mine = await listMyNotifications()
    expect(mine.some((n) => n.title.includes('T-0006') && n.body.includes('status is now On Hold'))).toBe(true)
  })

  it('leaves closing to the close note dialog', async () => {
    expect(await moveIssueOnBoard('i-p-1042-6', 'status', 'Complete')).toEqual({ kind: 'needsCloseNote', status: 'Complete' })
    expect(issue('i-p-1042-6').status).toBe('In Progress')
  })

  it('reopens a cancelled issue for the owner PM', async () => {
    await moveIssueOnBoard('i-p-1042-7', 'status', 'Not Started')
    expect(issue('i-p-1042-7')).toMatchObject({ status: 'Not Started', closedDate: null })
  })

  it('does not let someone who is not the owner PM reopen from the board', async () => {
    await signInAs('u-wes-harlan')
    await expect(moveIssueOnBoard('i-p-1042-7', 'status', 'Not Started')).rejects.toThrow('Only the owner PM or an admin can reopen')
  })

  it('reassigns within the project team, and refuses people who are not on it', async () => {
    await moveIssueOnBoard('i-p-1042-6', 'assignee', 'u-wes-harlan')
    expect(issue('i-p-1042-6').assigneeId).toBe('u-wes-harlan')
    await moveIssueOnBoard('i-p-1042-6', 'assignee', '')
    expect(issue('i-p-1042-6').assigneeId).toBeNull()
    await expect(moveIssueOnBoard('i-p-1042-6', 'assignee', 'u-paul-jensen')).rejects.toThrow('is not on the HOWATLAN-0021142 team')
  })

  it('moves an issue to another system', async () => {
    await moveIssueOnBoard('i-p-1042-6', 'system', 'Cameras')
    expect(issue('i-p-1042-6').system).toBe('Cameras')
  })
})

describe('board card data', () => {
  it('counts photos and carries the assignee avatar color', async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
    await addAttachment('i-p-1042-6', { name: 'Rack rear', url: 'data:image/png;base64,iVBORw0KGgo=' })
    await addAttachment('i-p-1042-6', { name: 'As Built', url: 'data:application/pdf;base64,JVBERi0=', kind: 'file' })
    const row = (await listIssueRows({ projectId: 'p-p-1042' })).find((r) => r.id === 'i-p-1042-6')!
    expect(row.photoCount).toBe(1)
    expect(row.assigneeAvatarColor).toBe(read().users.find((u) => u.id === 'u-aisha-morgan')!.avatarColor)
  })
})
