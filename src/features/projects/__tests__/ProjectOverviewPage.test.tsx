import { screen, within } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('project overview page', () => {
  it('shows stage, key dates, numbers, team and SharePoint for a project in install', async () => {
    await renderApp('/projects/p-p-1042')
    expect(await screen.findByText('Synced from D365')).toBeInTheDocument()
    expect(screen.getByLabelText('Stage tracker')).toBeInTheDocument()
    expect(screen.getByText('Substantial completion')).toBeInTheDocument()
    expect(screen.getByText('Closed this week')).toBeInTheDocument()
    expect(screen.getByText('Issues by status')).toBeInTheDocument()
    expect(screen.getByText('Most past due')).toBeInTheDocument()
    expect(screen.getByText('Client contacts')).toBeInTheDocument()
    expect(screen.getByText('Team and key people')).toBeInTheDocument()
    expect(screen.getByText('Files in SharePoint')).toBeInTheDocument()
    const current = screen.getByLabelText('Stage tracker').querySelector('[aria-current="step"]') as HTMLElement
    expect(within(current).getByText(/Install, current/)).toBeInTheDocument()
  })

  it('renders the handoff project with little data', async () => {
    await renderApp('/projects/p-p-1085')
    expect(await screen.findByText('Synced from D365')).toBeInTheDocument()
    expect(screen.getByText(/No POs yet/)).toBeInTheDocument()
    expect(screen.getAllByText('Empty for now').length).toBeGreaterThan(0)
  })
})
