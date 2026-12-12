import { screen } from '@testing-library/react'
import { renderApp } from '@/test/render'

describe('project budget tab', () => {
  it('shows margin, labor by work type, equipment vs IR and COs', async () => {
    await renderApp('/projects/p-p-1042/budget')
    expect(await screen.findByText('Forecast margin')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Labor budget by work type' })).toBeInTheDocument()
    expect(screen.getByText('Equipment vs IR')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Change order adjustments' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/under plan/)
    expect(screen.getByRole('link', { name: 'Budget' })).toHaveAttribute('aria-current', 'page')
  })
})
