import { canEditProject, canEditProjectIn, listProjects, signInAs } from '../api'
import { read, resetDemo } from '../store'
import type { User } from '../types'

describe('who can change a project', () => {
  beforeEach(() => resetDemo())

  const someone = (patch: Partial<User>): User => ({ ...read().users.find((u) => u.id === 'u-marcus-bell')!, id: 'u-test', title: 'Design Engineer', teamId: null, appRole: 'member', ...patch }) as User

  it('lets the team, admins and leads change a project, and nobody else', () => {
    const db = read()
    const project = db.projects[0]
    const member = db.projectMembers.find((m) => m.projectId === project.id)!
    const lead = db.teams.find((t) => t.leadId)!
    expect(canEditProjectIn(db, db.users.find((u) => u.id === member.userId)!, project.id)).toBe(true)
    expect(canEditProjectIn(db, someone({ appRole: 'admin' }), project.id)).toBe(true)
    expect(canEditProjectIn(db, someone({ title: 'Director of Engineering' }), project.id)).toBe(true)
    expect(canEditProjectIn(db, { ...db.users.find((u) => u.id === lead.leadId)!, appRole: 'member' } as User, project.id)).toBe(true)
    expect(canEditProjectIn(db, someone({}), project.id)).toBe(false)
    expect(canEditProjectIn(db, someone({ title: 'Director of Facilities', orgId: 'org-client' }), project.id)).toBe(false)
    expect(canEditProjectIn(db, null, project.id)).toBe(false)
  })

  it('lists only projects you can change when asked', async () => {
    await signInAs('u-marcus-bell')
    const all = await listProjects()
    const editable = await listProjects({ editable: true })
    const db = read()
    const mine = new Set(db.projectMembers.filter((m) => m.userId === 'u-marcus-bell').map((m) => m.projectId))
    expect(editable.length).toBeLessThanOrEqual(all.length)
    expect(editable.every((p) => mine.has(p.id))).toBe(true)
    const other = all.find((p) => !mine.has(p.id))
    if (other) expect(await canEditProject(other.id)).toBe(false)
  })
})
