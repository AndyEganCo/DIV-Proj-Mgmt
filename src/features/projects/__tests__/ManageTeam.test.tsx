import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { buildRoutes } from '@/app/router'
import { addProjectMember, canManageTeam, issueRights, removeProjectMember, setProjectEor, setProjectMemberRole, signInAs } from '@/data/api'
import { read, resetDemo, write } from '@/data/store'
import { setEditionForTests } from '@/lib/edition'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

const P = 'p-p-1042'
const member = (userId: string) => read().projectMembers.find((m) => m.projectId === P && m.userId === userId)
/** Staff on no team of P */
const offTeam = () => read().users.filter((u) => u.orgId === 'org-div' && !u.deactivated && u.appRole !== 'admin' && !member(u.id))

describe('managing a project team from the project', () => {
  beforeEach(() => resetDemo())
  afterEach(() => setEditionForTests('demo'))

  it('lets the team add staff, set roles and one EOR, and remove people', async () => {
    const pm = read().projectMembers.find((m) => m.projectId === P && m.role === 'pm')!.userId
    await signInAs(pm)
    expect(await canManageTeam(P)).toBe(true)
    const [a, b] = offTeam()
    await addProjectMember(P, a.id, 'pc')
    await addProjectMember(P, b.id, 'de')
    expect(member(a.id)?.role).toBe('pc')
    await setProjectMemberRole(P, a.id, 'de')
    await setProjectEor(P, a.id)
    await setProjectEor(P, b.id)
    expect(member(a.id)?.eor).toBeUndefined()
    expect(member(b.id)?.eor).toBe(true)
    await expect(setProjectEor(P, pm)).rejects.toThrow(/Only a DE/)
    // Changing the EOR's role drops the mark
    await setProjectMemberRole(P, b.id, 'viewer')
    expect(member(b.id)?.eor).toBeUndefined()
    await removeProjectMember(P, a.id)
    expect(member(a.id)).toBeUndefined()
    await expect(addProjectMember(P, b.id, 'client')).rejects.toThrow()
  })

  it('keeps staff off the team from changing it', async () => {
    // Leads (directors, schedule team leads) manage every team, so pick staff who are not
    let outsider: ReturnType<typeof offTeam>[number] | undefined
    for (const u of offTeam()) {
      await signInAs(u.id)
      if (!(await canManageTeam(P))) {
        outsider = u
        break
      }
    }
    expect(outsider).toBeDefined()
    const other = offTeam().find((u) => u.id !== outsider!.id)!
    await expect(addProjectMember(P, other.id, 'de')).rejects.toThrow(/project team and leads/)
    await expect(addProjectMember(P, outsider!.id, 'pm')).rejects.toThrow(/project team and leads/)
  })

  it('lets an assignee off the team work that task only', async () => {
    const [person] = offTeam().filter((u) => !/director|vp|vice|lead/i.test(u.title))
    const [mine, other] = read().issues.filter((i) => i.projectId === P)
    write((db) => {
      db.issues.find((i) => i.id === mine.id)!.assigneeId = person.id
    })
    await signInAs(person.id)
    expect(await issueRights(mine.id)).toEqual({ project: false, issue: true })
    expect((await issueRights(other.id)).issue).toBe(false)
  })

  it('opens Manage team as a modal on the beta project page', async () => {
    setEditionForTests('beta')
    const pm = read().projectMembers.find((m) => m.projectId === P && m.role === 'pm')!.userId
    await signInAs(pm)
    const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: [`/projects/${P}`] })
    render(
      <Providers client={makeQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Manage team' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Manage team' })).toBeInTheDocument()
    expect(within(dialog).getByRole('list', { name: 'Team' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Add to team/ })).toBeInTheDocument()
  })
})
