import { screen, within } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('roadmap page', () => {
  it('shows the five phases, the demo story and what needs IT approval', async () => {
    await renderApp('/about')
    expect(await screen.findByText('Phase 1. Issue tracker')).toBeInTheDocument()
    expect(screen.getByText('Phase 5. AI help')).toBeInTheDocument()
    expect(screen.getByText('What switches on with IT approval')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'SharePoint' })).toBeInTheDocument()

    const story = (await screen.findByText('A late shipment')).closest('a')!
    expect(within(story).getByText(/Grace Fellowship/)).toBeInTheDocument()
    expect(screen.getByText(/Jordan Pike is booked at/)).toBeInTheDocument()
    // The guided tour starts from the sign in screen only
    expect(screen.queryByRole('button', { name: /Take the guided tour/ })).not.toBeInTheDocument()
  })

  it('is in the main navigation', async () => {
    await renderApp('/home')
    expect(await screen.findAllByRole('link', { name: 'Roadmap' })).not.toHaveLength(0)
  })
})
