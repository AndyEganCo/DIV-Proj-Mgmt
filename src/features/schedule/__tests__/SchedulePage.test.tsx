import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('people board', () => {
  it('shows every scheduled engineer grouped by region', async () => {
    await renderApp('/schedule')
    expect(await screen.findByRole('region', { name: 'People board' })).toBeInTheDocument()
    const scheduled = new Set(read().assignments.map((a) => a.userId))
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(scheduled.size)
    expect(screen.getByRole('region', { name: 'GCC India' })).toBeInTheDocument()
    expect(screen.getByText('Arjun Mehta')).toBeInTheDocument()
    expect(screen.getAllByText(/^Sprint \d+$/).length).toBeGreaterThan(20)
  })

  it('filters by region and search', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: 'People board' })
    await user.selectOptions(screen.getByLabelText('Region'), 'GCC India')
    const rows = screen.getAllByTestId('schedule-row')
    expect(rows).toHaveLength(read().users.filter((u) => u.region === 'GCC India' && read().assignments.some((a) => a.userId === u.id)).length)
    await user.type(screen.getByLabelText('Search people'), 'kavya')
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(1)
    await user.type(screen.getByLabelText('Search people'), 'zzz')
    expect(await screen.findByText('No engineers match these filters.')).toBeInTheDocument()
  })

  it('opens assignment details from a bar', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: 'People board' })
    await user.type(screen.getByLabelText('Search people'), 'Jordan Pike')
    const row = screen.getByTestId('schedule-row')
    const bar = within(row).getAllByRole('button')[0]
    await user.click(bar)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Percent complete')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Open project/ })).toHaveAttribute('href', expect.stringMatching(/^\/projects\//))
  })

  it('switches bar colors to work type', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule')
    await screen.findByRole('region', { name: 'People board' })
    await user.click(screen.getByRole('button', { name: 'By work type' }))
    expect(screen.getByRole('button', { name: 'By work type' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(screen.getByLabelText('Legend')).getByText('Commissioning')).toBeInTheDocument()
  })
})
