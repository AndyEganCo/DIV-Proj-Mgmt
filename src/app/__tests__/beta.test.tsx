import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { FEATURES, featureOnIn, homePathIn } from '@/app/features'
import { makeQueryClient, Providers } from '@/app/providers'
import { buildRoutes } from '@/app/router'
import { signInAs } from '@/data/api'
import { buildBetaSeed, buildSeed, DB_VERSION } from '@/data/seed'
import { resetDemo, upgradeBeta } from '@/data/store'
import { PROJECT_TABS, splitProjectTabs } from '@/features/projects/tabs'
import { setEditionForTests } from '@/lib/edition'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

const betaOn = (key: keyof typeof FEATURES) => featureOnIn('beta', key)

afterEach(() => setEditionForTests('demo'))

/** The app as the beta builds it: its routes, and its screens with switched off features hidden. */
async function renderBeta(path: string) {
  resetDemo()
  setEditionForTests('beta')
  await signInAs('u-andy-egan')
  const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: [path] })
  render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
  return router
}

describe('beta feature switches', () => {
  it('starts with only the task tracker on, and every feature on in the demo', () => {
    const on = Object.keys(FEATURES).filter((k) => betaOn(k as keyof typeof FEATURES))
    expect(on.sort()).toEqual(['admin', 'checklists', 'emailIntake', 'emailSettings', 'featureRequests', 'issueExport', 'issueImport', 'issuePhotos', 'issues', 'meeting', 'myWork', 'notifications', 'outsidePortal', 'profile', 'projectList', 'purchaseOrders', 'rfis', 'schedule', 'statusReports'])
    expect(Object.keys(FEATURES).every((k) => featureOnIn('demo', k as keyof typeof FEATURES))).toBe(true)
  })

  it('keeps every Microsoft feature off on the beta', () => {
    for (const [key, f] of Object.entries(FEATURES)) if ('microsoft' in f && f.microsoft) expect(betaOn(key as keyof typeof FEATURES)).toBe(false)
  })

  it('opens on my work in the beta and the demo', () => {
    expect(homePathIn('beta')).toBe('/home')
    expect(homePathIn('demo')).toBe('/home')
  })

  it('shows only switched on project tabs', () => {
    const { primary, more } = splitProjectTabs('pm', 'submittals', betaOn, 'beta')
    expect(primary.map((t) => t.to)).toEqual(['', 'tasks', 'checklists', 'meeting', 'rfis', 'purchase-orders', 'shipping', 'status', 'client'])
    expect(more).toEqual([])
    expect(splitProjectTabs('pm', null, () => true).primary.length + splitProjectTabs('pm', null, () => true).more.length).toBe(PROJECT_TABS.length)
  })

  it.each(['/', '/home', '/dashboard', '/portal', '/timesheets', '/outbox', '/about', '/tracker', '/tracker/projects/x', '/sign-in', '/nope'])(
    'sends %s to my work on the beta',
    async (path) => {
      const router = await renderBeta(path)
      expect(await screen.findByRole('heading', { name: 'My work' })).toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/home')
    },
  )

  it('opens my work from the logo, with only switched on cards', async () => {
    await renderBeta('/tasks')
    await screen.findByRole('heading', { name: 'All tasks' })
    await userEvent.click(within(screen.getByRole('banner')).getByRole('link', { name: /Project Hub beta, home/ }))
    expect(await screen.findByRole('heading', { name: 'My work' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'My open tasks' })).toBeInTheDocument()
    expect(screen.queryByText("Today's daily logs")).toBeNull()
  })

  it('lists projects with the D365 import for admins', async () => {
    await renderBeta('/projects')
    expect(await screen.findByRole('heading', { name: 'Projects' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Import from D365/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument()
    expect((await screen.findAllByRole('row')).length).toBeGreaterThan(1)
  })

  it('gives admins the beta admin area, with no demo tabs and no D365 sync', async () => {
    await renderBeta('/admin?tab=project-teams')
    expect(await screen.findByRole('heading', { name: 'Admin' })).toBeInTheDocument()
    expect(await screen.findByLabelText('Project')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Lists/ })).toBeNull()
    expect(screen.queryByText(/Sync from D365/i)).toBeNull()
  })

  it('opens the team schedule, without the views that need switched off features', async () => {
    await renderBeta('/schedule/capacity')
    expect(await screen.findByRole('heading', { name: 'Team schedule' })).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Schedule views' })
    expect(within(tabs).getByRole('link', { name: 'Capacity' })).toHaveAttribute('aria-current', 'page')
    // Setup lives in Admin on the beta
    expect(within(tabs).queryByRole('link', { name: 'Setup' })).toBeNull()
    expect(within(tabs).queryByRole('link', { name: 'Utilization' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Monday summaries/ })).toBeNull()
  })

  it('sends a switched off project tab to the project page', async () => {
    const router = await renderBeta('/projects/p-p-1042/submittals')
    await waitFor(() => expect(router.state.location.pathname).toBe('/projects/HOWATLAN-0021142'))
    expect(await screen.findByRole('navigation', { name: 'Project sections' })).toBeInTheDocument()
    expect(await screen.findByText('Project details')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview' })).toBeInTheDocument()
  })
})

describe('issues renamed tasks', () => {
  it('sends old issue links, from emails and notices sent before the rename, to tasks', async () => {
    const list = await renderBeta('/issues?project=p-p-1042')
    await waitFor(() => expect(list.state.location.pathname).toBe('/tasks'))
    expect(list.state.location.search).toBe('?project=p-p-1042')
  })

  it('sends an old project issues tab link to the project tasks tab', async () => {
    const project = await renderBeta('/projects/p-p-1042/issues')
    await waitFor(() => expect(project.state.location.pathname).toBe('/projects/HOWATLAN-0021142/tasks'), { timeout: 4000 })
    const tabs = await screen.findByRole('navigation', { name: 'Project sections' })
    expect(within(tabs).getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/projects/HOWATLAN-0021142/tasks')
  })
})

describe('beta top bar', () => {
  it('shows Project Hub with a BETA tag and only switched on screens, with no side nav or phone tab bar', async () => {
    await renderBeta('/tasks')
    await screen.findByRole('heading', { name: 'All tasks' })
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: /Project Hub beta, home/ })).toBeInTheDocument()
    expect(within(banner).getAllByText('BETA').length).toBeGreaterThan(0)
    const nav = within(banner).getByRole('navigation', { name: 'Main' })
    const links = within(nav).getAllByRole('link').map((a) => a.textContent)
    expect(links).toEqual(expect.arrayContaining(['Tasks', 'Admin']))
    expect(links).not.toContain('Dashboard')
    expect(within(nav).getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('navigation', { name: 'Tabs' })).toBeNull()
    expect(screen.queryByText(/Demo build/)).toBeNull()
    expect(within(banner).queryByRole('button', { name: /New task/ })).toBeNull()
  })

  it('puts New task on the project task list instead of the top bar', async () => {
    await renderBeta('/projects/p-p-1042/tasks')
    expect(await screen.findByRole('button', { name: /New task/ })).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: /New task/ })).toBeNull()
  })

  it('opens the same links from the hamburger menu', async () => {
    await renderBeta('/tasks')
    await screen.findByRole('heading', { name: 'All tasks' })
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog')
    expect(within(menu).getByRole('link', { name: 'Tasks' })).toBeInTheDocument()
    expect(within(menu).getByRole('link', { name: 'Admin' })).toBeInTheDocument()
    expect(within(menu).queryByRole('link', { name: 'Dashboard' })).toBeNull()
  })
})

describe('beta data', () => {
  it('has no demo data: one admin, no projects, people or history', () => {
    const db = buildBetaSeed()
    expect(db.users.map((u) => [u.name, u.appRole])).toEqual([['Andy Egan', 'admin']])
    for (const table of ['projects', 'issues', 'comments', 'contacts', 'notifications', 'outbox', 'documents', 'assignments', 'activity'] as const) expect(db[table]).toEqual([])
    expect(db.organizations.map((o) => o.name)).toEqual(['Diversified'])
    expect(db.lookups.length).toBeGreaterThan(0)
  })

  it('keeps what people entered when a newer build adds tables', () => {
    const old = { ...buildBetaSeed(), version: DB_VERSION - 1 } as Record<string, unknown>
    old.issues = [{ id: 'i-keep' }]
    delete old.closeouts
    const upgraded = upgradeBeta(old as never)
    expect(upgraded.version).toBe(DB_VERSION)
    expect(upgraded.issues).toEqual([{ id: 'i-keep' }])
    expect(upgraded.closeouts).toEqual([])
  })

  it('starts from the same empty tables as the demo', () => {
    expect(Object.keys(buildBetaSeed()).sort()).toEqual(Object.keys(buildSeed()).sort())
  })
})
