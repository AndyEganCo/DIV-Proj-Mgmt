import { addComment, canDeleteIssue, createIssue, deleteIssues, deleteRightsFor, getDeleteRights, getIssue, getIssueHistory, listDeletedIssues, purgeIssue, restoreIssues, signInAs } from '../api'
import { read, resetDemo } from '../store'

const P = 'p-p-1042'

describe('deleting issues', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
  })

  it('works out who may delete', () => {
    const members = [
      { projectId: 'p1', userId: 'pm', role: 'pm' as const },
      { projectId: 'p1', userId: 'inst', role: 'installer' as const },
    ]
    const issue = { projectId: 'p1', createdById: 'logger' }
    expect(canDeleteIssue(deleteRightsFor({ id: 'pm', appRole: 'member' }, members), issue)).toBe(true)
    expect(canDeleteIssue(deleteRightsFor({ id: 'logger', appRole: 'member' }, members), issue)).toBe(true)
    expect(canDeleteIssue(deleteRightsFor({ id: 'admin', appRole: 'admin' }, members), issue)).toBe(true)
    expect(canDeleteIssue(deleteRightsFor({ id: 'inst', appRole: 'member' }, members), issue)).toBe(false)
    // PM on another project is no PM here
    expect(canDeleteIssue(deleteRightsFor({ id: 'pm', appRole: 'member' }, members), { projectId: 'p2', createdById: 'x' })).toBe(false)
  })

  it('moves an issue to deleted issues with its updates, logs it, and restores it', async () => {
    const issue = await createIssue({ projectId: P, title: 'Wrong rack listed' })
    await addComment(issue.id, 'Logged on the wrong project')
    expect(await deleteIssues([issue.id])).toBe(1)

    const db = read()
    expect(db.issues.some((i) => i.id === issue.id)).toBe(false)
    expect(db.comments.some((c) => c.issueId === issue.id)).toBe(false)
    expect(await getIssue(issue.id)).toBeNull()
    expect(db.activity.some((a) => a.entityId === issue.id && a.action === 'deleted' && a.actorId === 'u-wes-harlan')).toBe(true)

    const deleted = await listDeletedIssues()
    expect(deleted[0]).toMatchObject({ id: issue.id, title: 'Wrong rack listed', deletedByName: 'Wes Harlan' })

    expect(await restoreIssues([issue.id])).toBe(1)
    const back = await getIssue(issue.id)
    expect(back?.comments).toHaveLength(1)
    expect((await getIssueHistory(issue.id)).map((h) => h.summary)).toEqual(expect.arrayContaining(['deleted this issue', 'restored this issue']))
    expect(await listDeletedIssues()).toHaveLength(0)
  })

  it('refuses issues the person did not log on a project they do not manage, all or nothing', async () => {
    const mine = await createIssue({ projectId: P, title: 'Mine' })
    const theirs = read().issues.find((i) => i.projectId === P && i.createdById !== 'u-wes-harlan')!
    const rights = await getDeleteRights()
    expect(canDeleteIssue(rights, theirs)).toBe(false)
    await expect(deleteIssues([mine.id, theirs.id])).rejects.toThrow(/issues you logged/)
    expect(read().issues.some((i) => i.id === mine.id)).toBe(true)
  })

  it('lets the project PM delete any issue on the project', async () => {
    const theirs = await createIssue({ projectId: P, title: 'Logged by Wes' })
    await signInAs('u-marcus-bell')
    expect(read().projectMembers.some((m) => m.projectId === P && m.userId === 'u-marcus-bell' && m.role === 'pm')).toBe(true)
    expect(await deleteIssues([theirs.id])).toBe(1)
  })

  it('keeps a deleted number taken', async () => {
    const issue = await createIssue({ projectId: P, title: 'Highest number' })
    await deleteIssues([issue.id])
    const next = await createIssue({ projectId: P, title: 'Next' })
    expect(next.seq).toBe(issue.seq + 1)
  })

  it('lets only an admin delete for good', async () => {
    const issue = await createIssue({ projectId: P, title: 'Gone for good' })
    await deleteIssues([issue.id])
    await expect(purgeIssue(issue.id)).rejects.toThrow(/admin/)
    await signInAs('u-andy-egan')
    await purgeIssue(issue.id)
    expect(read().deletedIssues).toHaveLength(0)
    expect(read().activity.some((a) => a.entityId === issue.id && a.action === 'purged')).toBe(true)
  })
})
