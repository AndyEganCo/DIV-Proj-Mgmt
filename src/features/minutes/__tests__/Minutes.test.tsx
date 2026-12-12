import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('Meeting minutes', () => {
  it('lists minutes and opens one with its action items', async () => {
    await renderApp('/projects/p-p-1042/meeting/minutes')
    expect(await screen.findByRole('heading', { name: 'Meeting minutes' })).toBeInTheDocument()
    const rows = await screen.findAllByText('Weekly project call')
    await userEvent.click(rows[0])
    expect(await screen.findByText('Action items')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Make it an issue/ }).length).toBeGreaterThan(0)
  })
})
