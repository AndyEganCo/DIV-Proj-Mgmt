import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { buildRoutes } from '@/app/router'
import { canEditProjectIn, signInAs } from '@/data/api'
import { read, resetDemo, write } from '@/data/store'
import { setEditionForTests } from '@/lib/edition'
import { renderApp } from '@/test/render'

describe('status reports', () => {
  it('shows the report data on the project overview', async () => {
    await renderApp('/projects/p-p-1042')
    expect(await screen.findByText('Project health')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Edit On site installation/ })).toBeInTheDocument()
    expect(screen.getByText('Financial log')).toBeInTheDocument()
    expect(screen.getByText('Client action items and RFIs')).toBeInTheDocument()
    expect(screen.getByText('Team and key people')).toBeInTheDocument()
    expect(screen.getAllByText('Colin Mercer').length).toBeGreaterThan(0)
    expect(screen.getByText(/Step 3, Project installation/)).toBeInTheDocument()
  })

  it('opens the latest published report with history', async () => {
    await renderApp('/projects/p-p-1042/status')
    const history = await screen.findByRole('list', { name: 'Report history' })
    expect(within(history).getAllByRole('link')).toHaveLength(3)
    const doc = await screen.findByRole('article', { name: 'Project status report' })
    expect(within(doc).getByText('Project status report')).toBeInTheDocument()
    expect(within(doc).getByText('Project financial log')).toBeInTheDocument()
    expect(within(doc).getAllByText('HOWATLAN-0021142').length).toBeGreaterThan(0)
    expect(within(doc).getByText('Total contract value')).toBeInTheDocument()
  })

  it('starts a draft, previews it and publishes it to history', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/status')
    await user.click(await screen.findByRole('button', { name: /New report/ }))
    const summary = await screen.findByLabelText('Status summary')
    await user.clear(summary)
    await user.type(summary, 'Racks are set in FOH.')
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(await screen.findByText('Racks are set in FOH.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Publish and send/ }))
    await waitFor(() => expect(read().statusReports.filter((r) => r.projectId === 'p-p-1042' && r.status === 'published')).toHaveLength(4))
    expect(read().statusReports.find((r) => r.narrative.summary === 'Racks are set in FOH.')?.status).toBe('published')
  })

  it('prints a report on its own page', async () => {
    const id = read().statusReports.find((r) => r.projectId === 'p-p-1057')?.id ?? 'sr-p-1057-2'
    await renderApp(`/projects/p-p-1057/status/${id}/print`)
    expect(await screen.findByRole('button', { name: /Print or save PDF/ })).toBeInTheDocument()
    expect(await screen.findByRole('article', { name: 'Project status report' })).toBeInTheDocument()
  })
})

describe('status reports on the beta', () => {
  afterEach(() => setEditionForTests('demo'))

  async function renderBeta(path: string, userId = 'u-marcus-bell') {
    resetDemo()
    setEditionForTests('beta')
    await signInAs(userId)
    // Like a real beta project: no project schedule, no contract data, no reports yet
    write((db) => {
      db.milestones = db.milestones.filter((m) => m.projectId !== 'p-p-1042')
      db.billingLines = db.billingLines.filter((l) => l.projectId !== 'p-p-1042')
      db.statusReports = db.statusReports.filter((r) => r.projectId !== 'p-p-1042')
      const p = db.projects.find((x) => x.id === 'p-p-1042')!
      p.contractValue = undefined
    })
    const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: [path] })
    render(
      <Providers client={makeQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    )
  }

  it('writes a report with key dates and publishes it without email', async () => {
    const user = userEvent.setup()
    await renderBeta('/projects/p-p-1042/status')
    expect(await screen.findByText('No status reports yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Weekly client email/ })).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /New report/ })[0])

    const dates = await screen.findByRole('region', { name: 'Key dates' })
    await user.click(within(dates).getByRole('button', { name: /Add standard milestones/ }))
    expect(await within(dates).findByDisplayValue('On site installation')).toBeInTheDocument()
    await waitFor(() => expect(read().statusReports.find((r) => r.projectId === 'p-p-1042')?.schedule).toHaveLength(6))

    await user.type(screen.getByLabelText('Status summary'), 'Racks are set in FOH.')
    await user.clear(screen.getByLabelText('Completed this period'))
    await user.type(screen.getByLabelText('Completed this period'), 'Racks set')
    await user.clear(screen.getByLabelText('Looking ahead, next two weeks'))
    await user.type(screen.getByLabelText('Looking ahead, next two weeks'), 'Terminate FOH')

    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    const doc = await screen.findByRole('article', { name: 'Project status report' })
    expect(within(doc).getByRole('region', { name: 'Project schedule' })).toBeInTheDocument()
    expect(within(doc).queryByRole('region', { name: 'Project financial log' })).not.toBeInTheDocument()

    expect(screen.queryByRole('button', { name: /Publish and send/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Publish$/ }))
    await waitFor(() => expect(read().statusReports.find((r) => r.projectId === 'p-p-1042')?.status).toBe('published'))
    const published = read().statusReports.find((r) => r.projectId === 'p-p-1042')!
    expect(published.snapshot?.milestones).toHaveLength(6)
    expect(read().outbox.some((m) => m.link?.includes(published.id))).toBe(false)
  })

  it('shows reports read only to staff off the team', async () => {
    resetDemo()
    const db = read()
    const outsider = db.users.find((u) => u.orgId === 'org-div' && !canEditProjectIn(db, u, 'p-p-1042'))!
    await renderBeta('/projects/p-p-1042/status', outsider.id)
    expect(await screen.findByRole('note')).toHaveTextContent('View only')
    expect(await screen.findByText('The project team has not published one yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /New report/ })).not.toBeInTheDocument()
  })

  it('shows the report on the project overview', async () => {
    await renderBeta('/projects/p-p-1042')
    expect(await screen.findByText('No report published yet.')).toBeInTheDocument()
    expect(screen.getAllByText('Status report').length).toBeGreaterThan(1)
  })
})
