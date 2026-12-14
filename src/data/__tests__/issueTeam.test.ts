import { addIssuePerson, signInAs, updateIssue } from '../api'
import { roleFromTitle } from '../api/issueTeam'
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

  it('puts the assignee on the project team so they can open the issue', async () => {
    const person = outsiders()[0]
    const issue = read().issues.find((i) => i.projectId === P)!
    await updateIssue(issue.id, { assigneeId: person.id })
    expect(onTeam(person.id)).toBe(true)
    expect(read().projectMembers.find((m) => m.projectId === P && m.userId === person.id)!.role).not.toBe('pm')
  })

  it('does the same for people added to an issue, but never for a deactivated person', async () => {
    const [watcher, gone] = outsiders()
    write((d) => {
      d.users.find((u) => u.id === gone.id)!.deactivated = true
    })
    const issue = read().issues.find((i) => i.projectId === P)!
    await addIssuePerson(issue.id, watcher.id, 'watcher')
    await updateIssue(issue.id, { assigneeId: gone.id })
    expect(onTeam(watcher.id)).toBe(true)
    expect(onTeam(gone.id)).toBe(false)
  })

  it('picks a role from the title and never PM', () => {
    expect(roleFromTitle('Senior Programmer')).toBe('programmer')
    expect(roleFromTitle('Install Lead')).toBe('installer')
    expect(roleFromTitle('Design Engineer')).toBe('de')
    expect(roleFromTitle('Senior Project Manager')).toBe('viewer')
    expect(roleFromTitle('')).toBe('viewer')
  })
})
