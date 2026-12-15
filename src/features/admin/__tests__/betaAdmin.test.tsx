import { render, screen, waitFor, within } from '@testing-library/react'
import { selectOption } from '@/test/selectOption'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { buildRoutes } from '@/app/router'
import { createIssue, deleteIssues, listEmailAllowed, signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { setEditionForTests } from '@/lib/edition'
import { adminTabFrom } from '../beta/BetaAdminPage'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

afterEach(() => setEditionForTests('demo'))

async function renderBetaAdmin(path: string, userId = 'u-andy-egan') {
  resetDemo()
  setEditionForTests('beta')
  await signInAs(userId)
  const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: [path] })
  render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
  return router
}

describe('beta admin area', () => {
  it('picks the tab from the link', () => {
    expect(adminTabFrom(new URLSearchParams(''))).toBe('users')
    expect(adminTabFrom(new URLSearchParams('project=p-1'))).toBe('project-teams')
    expect(adminTabFrom(new URLSearchParams('tab=audit'))).toBe('audit')
    expect(adminTabFrom(new URLSearchParams('tab=nope'))).toBe('users')
  })

  it('opens on users, filters them and makes someone an admin after a check', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin')
    expect(await screen.findByRole('heading', { name: 'Admin' })).toBeInTheDocument()
    const sections = screen.getByRole('navigation', { name: 'Admin sections' })
    for (const t of ['Users', 'Departments', 'Schedule teams', 'Project teams', 'Projects', 'Holidays', 'Schedule views', 'Settings', 'Audit log'])
      expect(within(sections).getByRole('button', { name: t })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Add from Excel' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search people'), 'Jordan')
    await user.click(await screen.findByRole('button', { name: 'Edit Jordan Pike' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('switch', { name: 'Admin' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Make Jordan Pike an admin?')
    expect(read().users.find((u) => u.id === 'u-jordan-pike')?.appRole).toBe('member')
    await user.click(within(dialog).getByRole('button', { name: 'Make admin' }))
    await waitFor(() => expect(read().users.find((u) => u.id === 'u-jordan-pike')?.appRole).toBe('admin'))
  })

  it('adds only Diversified people and staff roles to a project team; clients come in by invite', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=project-teams')
    const link = await screen.findByRole('link', { name: 'Client portal tab' })
    expect(link.getAttribute('href')).toMatch(/^\/projects\/.+\/client$/)
    await user.click(screen.getByLabelText('Role'))
    const roles = [...screen.getByRole('listbox').querySelectorAll<HTMLElement>('[data-option-value]')].map((o) => o.dataset.optionValue)
    expect(roles).toContain('pm')
    expect(roles).not.toContain('client')
    expect(roles).not.toContain('contractor')
  })

  it('keeps departments apart from schedule teams', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=departments')
    await user.click(await screen.findByRole('button', { name: 'Add department' }))
    await user.type(await screen.findByLabelText('Name'), 'Project Managers')
    await user.click(screen.getByRole('button', { name: 'Save department' }))
    expect(await screen.findByRole('cell', { name: 'Project Managers' })).toBeInTheDocument()
    const dept = read().lookups.find((l) => l.list === 'department')!

    await user.click(screen.getByRole('button', { name: 'Users' }))
    await user.click(await screen.findByRole('button', { name: 'Edit Marcus Bell' }))
    const dialog = await screen.findByRole('dialog')
    await selectOption(user, within(dialog).getByLabelText('Department'), dept.id)
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(read().users.find((u) => u.id === 'u-marcus-bell')?.departmentId).toBe(dept.id))
    expect(read().users.find((u) => u.id === 'u-marcus-bell')?.teamId ?? null).toBeNull()
  })

  it('adds a division with its D365 business units and puts someone in it', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=divisions')
    await user.click(await screen.findByRole('button', { name: 'Add division' }))
    await user.type(await screen.findByLabelText('Name'), 'Sports')
    await user.type(screen.getByLabelText('D365 business units'), 'SLE')
    await user.click(screen.getByRole('button', { name: 'Save division' }))
    expect(await screen.findByRole('cell', { name: 'Sports' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'SLE' })).toBeInTheDocument()
    const division = read().lookups.find((l) => l.list === 'division')!

    await user.click(screen.getByRole('button', { name: 'Users' }))
    await user.click(await screen.findByRole('button', { name: 'Edit Marcus Bell' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Region')).not.toBeInTheDocument()
    await selectOption(user, within(dialog).getByLabelText('Division'), division.id)
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(read().users.find((u) => u.id === 'u-marcus-bell')?.divisionId).toBe(division.id))
  })

  it('turns task emails on for one person, off by default', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=users')
    await user.click(await screen.findByRole('button', { name: 'Edit Jordan Pike' }))
    const dialog = await screen.findByRole('dialog')
    const emails = await within(dialog).findByRole('switch', { name: 'Gets task emails' })
    await waitFor(() => expect(emails).toBeEnabled())
    expect(emails).not.toBeChecked()
    await user.click(emails)
    await waitFor(() => expect(emails).toBeChecked())
    expect(await listEmailAllowed()).toContain('u-jordan-pike')
    await user.click(emails)
    await waitFor(() => expect(emails).not.toBeChecked())
  })

  it('deactivates someone after a check and lists them under Deactivated', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=users')
    await user.click(await screen.findByRole('button', { name: 'Edit Jordan Pike' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Deactivate Jordan Pike?')
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate Jordan' }))
    await waitFor(() => expect(read().users.find((u) => u.id === 'u-jordan-pike')?.deactivated).toBe(true))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit Jordan Pike' })).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Deactivated' }))
    await user.click(await screen.findByRole('button', { name: 'Edit Jordan Pike' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reactivate' }))
    await waitFor(() => expect(read().users.find((u) => u.id === 'u-jordan-pike')?.deactivated).toBe(false))
  })

  it('does not offer you your own admin switch', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=users')
    await user.click(await screen.findByRole('button', { name: 'Edit Andy Egan' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('switch', { name: 'Admin' })).not.toBeInTheDocument()
  })

  it('adds a company holiday', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=holidays')
    await user.click(await screen.findByRole('button', { name: 'Add holiday' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Company day')
    await user.type(within(dialog).getByLabelText('First day'), '2027-03-05')
    await user.click(within(dialog).getByRole('button', { name: 'Save holiday' }))
    await waitFor(() => expect(read().timeOff.some((t) => t.label === 'Company day' && t.userId === null && t.end === '2027-03-05')).toBe(true))
  })

  it('shows teams, features and the audit log', async () => {
    const user = userEvent.setup()
    await renderBetaAdmin('/admin?tab=teams')
    expect(await screen.findByText(read().teams[0].name)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    expect(await screen.findByRole('table', { name: 'Features' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Audit log' }))
    expect(await screen.findByRole('list', { name: 'Audit log' })).toBeInTheDocument()
  })

  it('keeps non admins out', async () => {
    await renderBetaAdmin('/admin', 'u-marcus-bell')
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Admin sections' })).not.toBeInTheDocument())
  })

  it('sends the old schedule setup link to Admin', async () => {
    const router = await renderBetaAdmin('/schedule/setup')
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'))
    expect(router.state.location.search).toBe('?tab=users')
  })

  it('lists deleted tasks and restores one', async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Logged on the wrong project' })
    await deleteIssues([issue.id])
    setEditionForTests('beta')
    await signInAs('u-andy-egan')
    const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: ['/admin?tab=deleted-issues'] })
    render(
      <Providers client={makeQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    )
    const list = await screen.findByRole('list', { name: 'Deleted tasks' })
    expect(within(list).getByText('Logged on the wrong project')).toBeInTheDocument()
    expect(within(list).getByText(/Deleted by Wes Harlan/)).toBeInTheDocument()
    await userEvent.setup().click(within(list).getByRole('button', { name: /Restore/ }))
    await waitFor(() => expect(read().issues.some((i) => i.id === issue.id)).toBe(true))
    expect(await screen.findByText('No deleted tasks.')).toBeInTheDocument()
  })
})
