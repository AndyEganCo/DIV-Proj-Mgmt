import { addComment, addIssuePerson, signInAs, updateIssue } from '../api'
import { read, resetDemo, write } from '../store'
import { issuePeopleChoices } from '@/features/issues/people'

const P = 'p-p-1042'
const onTeam = (userId: string) => read().projectMembers.some((m) => m.projectId === P && m.userId === userId)
/** Active Diversified staff who are not admins and not on the project */
const outsiders = () => read().users.filter((u) => u.orgId === 'org-div' && !u.deactivated && u.appRole !== 'admin' && !onTeam(u.id))

describe('assigning an issue to anyone in the company', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
  })

  it('suggests the team first, then everyone else at Diversified, without clients or people who left', () => {
    const db = read()
    const team = db.projectMembers.filter((m) => m.projectId === P).map((m) => db.users.find((u) => u.id === m.userId)!)
    const gone = outsiders()[0]
    write((d) => {
      d.users.find((u) => u.id === gone.id)!.deactivated = true
    })
    const { team: first, others } = issuePeopleChoices(team, read().users)
    expect(first.length).toBe(team.length)
    expect(others.length).toBeGreaterThan(0)
    expect(others.some((u) => team.some((t) => t.id === u.id))).toBe(false)
    expect(others.every((u) => u.orgId === 'org-div')).toBe(true)
    expect(others.some((u) => u.id === gone.id)).toBe(false)
    expect(others.map((u) => u.name)).toEqual([...others.map((u) => u.name)].sort((a, b) => a.localeCompare(b)))
  })

  it('never puts the assignee, issue people or mentioned staff on the project team (Andy, Dec 15)', async () => {
    const [assignee, watcher, mentioned] = outsiders()
    const issue = read().issues.find((i) => i.projectId === P)!
    await updateIssue(issue.id, { assigneeId: assignee.id })
    await addIssuePerson(issue.id, watcher.id, 'watcher')
    await addComment(issue.id, `Can you check this @${mentioned.name}`, [mentioned.id])
    expect(onTeam(assignee.id)).toBe(false)
    expect(onTeam(watcher.id)).toBe(false)
    expect(onTeam(mentioned.id)).toBe(false)
  })
})
