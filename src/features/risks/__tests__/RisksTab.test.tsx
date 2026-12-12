import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('RisksTab', () => {
  it('shows the register and the heat map, and opens a risk', async () => {
    await renderApp('/projects/p-p-1042/risks')
    expect(await screen.findByText('Balcony power not on the electrical drawings')).toBeInTheDocument()
    expect(screen.getByText('Open risks by likelihood and impact')).toBeInTheDocument()
    await userEvent.click(screen.getByText('Balcony power not on the electrical drawings'))
    expect(await screen.findByRole('button', { name: 'Save risk' })).toBeInTheDocument()
  })
})
