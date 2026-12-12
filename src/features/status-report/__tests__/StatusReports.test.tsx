import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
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
