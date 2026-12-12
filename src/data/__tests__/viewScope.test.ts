import { getMyViewScope, getViewScopeSettings, peopleInScope, projectsInScope, resolveViewScope, setPersonViewScope, setRoleViewScope, signInAs, viewRoleOf } from '../api'
import { read, resetDemo } from '../store'

const user = (id: string) => read().users.find((u) => u.id === id)!

describe('view scope', () => {
  beforeEach(() => resetDemo())

  it('works out a role from title, team and projects', () => {
    const db = read()
    expect(viewRoleOf(user('u-dana-whitfield'), db)).toBe('leader')
    expect(viewRoleOf(user('u-andy-egan'), db)).toBe('leader')
    expect(viewRoleOf(user('u-marcus-bell'), db)).toBe('pm')
    expect(viewRoleOf(user('u-wes-harlan'), db)).toBe('field')
    const lead = db.teams[0].leadId!
    expect(viewRoleOf(user(lead), db)).toBe('teamLead')
    const engineer = db.users.find((u) => u.teamId && !db.teams.some((t) => t.leadId === u.id) && u.appRole !== 'admin')!
    expect(viewRoleOf(engineer, db)).toBe('engineer')
  })

  it('scopes people: a DE sees their team, a PM their projects, a director everyone', () => {
    const db = read()
    expect(peopleInScope(db, user('u-dana-whitfield'), resolveViewScope(db, user('u-dana-whitfield')).scope)).toBeNull()

    const engineer = db.users.find((u) => u.teamId && !db.teams.some((t) => t.leadId === u.id) && u.appRole !== 'admin')!
    const team = peopleInScope(db, engineer, resolveViewScope(db, engineer).scope)!
    expect([...team].sort()).toEqual(db.users.filter((u) => u.teamId === engineer.teamId).map((u) => u.id).sort())

    const marcus = user('u-marcus-bell')
    const mine = new Set(db.projects.filter((p) => p.pmId === marcus.id).map((p) => p.id))
    const onMine = peopleInScope(db, marcus, 'myProjects')!
    expect(onMine.has(marcus.id)).toBe(true)
    for (const a of db.assignments) if (a.projectId && mine.has(a.projectId)) expect(onMine.has(a.userId)).toBe(true)
    expect(onMine.size).toBeLessThan(db.users.length)
    expect([...peopleInScope(db, marcus, 'justMe')!]).toEqual([marcus.id])
  })

  it('scopes projects: a PM sees the jobs they run or are on, a team sees the jobs it works on', () => {
    const db = read()
    const marcus = user('u-marcus-bell')
    const mine = projectsInScope(db, marcus, 'myProjects')!
    for (const p of db.projects) if (p.pmId === marcus.id) expect(mine.has(p.id)).toBe(true)
    expect(mine.size).toBeLessThan(db.projects.length)
    expect(projectsInScope(db, marcus, 'everyone')).toBeNull()

    const engineer = db.users.find((u) => u.teamId && !db.teams.some((t) => t.leadId === u.id) && u.appRole !== 'admin')!
    const team = peopleInScope(db, engineer, 'myTeam')!
    const jobs = projectsInScope(db, engineer, 'myTeam')!
    for (const a of db.assignments) if (a.projectId && team.has(a.userId)) expect(jobs.has(a.projectId)).toBe(true)
  })

  it('lets a person pick their default, just them, and everyone when allowed', async () => {
    await signInAs('u-marcus-bell')
    const mine = await getMyViewScope()
    expect(mine.scope).toBe('myProjects')
    expect(mine.choices).toEqual(['justMe', 'myProjects', 'everyone'])
    expect(mine.people.everyone).toBeNull()

    await signInAs('u-wes-harlan')
    expect((await getMyViewScope()).choices).not.toContain('everyone')
  })

  it('admins set role defaults and person overrides, audited', async () => {
    await signInAs('u-marcus-bell')
    await expect(setRoleViewScope('pm', 'everyone', true)).rejects.toThrow(/Only admins/)

    await signInAs('u-andy-egan')
    await setRoleViewScope('pm', 'justMe', false)
    expect(resolveViewScope(read(), user('u-erin-castillo'))).toMatchObject({ scope: 'justMe', canSeeAll: false, source: 'role' })

    await setPersonViewScope('u-erin-castillo', { scope: 'everyone', canSeeAll: true })
    expect(resolveViewScope(read(), user('u-erin-castillo'))).toMatchObject({ scope: 'everyone', source: 'person' })
    expect((await getViewScopeSettings()).people.map((p) => p.userId)).toEqual(['u-erin-castillo'])

    await setPersonViewScope('u-erin-castillo', null)
    expect(resolveViewScope(read(), user('u-erin-castillo')).source).toBe('role')
    const log = read().activity.filter((a) => a.entity === 'viewScope')
    expect(log).toHaveLength(3)
    expect(log[0]).toMatchObject({ oldValue: 'People on their projects, can see everyone', newValue: 'Just them' })
  })
})
