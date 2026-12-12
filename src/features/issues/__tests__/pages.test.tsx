import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('issue list screens', () => {
  beforeEach(() => localStorage.clear())

  it('shows the project Issues tab with saved views and the table', async () => {
    await renderApp('/projects/p-p-1042/issues')
    const table = await screen.findByTestId('issue-table')
    expect(within(table).getByRole('button', { name: /Number/ })).toBeInTheDocument()
    expect(within(table).getAllByText(/^T-\d{4}$/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /My open items/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Blocking commissioning/ })).toBeInTheDocument()
  })

  it('shows all issues with project codes and filters by saved view', async () => {
    const user = userEvent.setup()
    await renderApp('/issues')
    const table = await screen.findByTestId('issue-table')
    expect(within(table).getAllByText(/^HOWATLAN-\d{7} T-\d{4}$/).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: /Overdue/ }))
    expect(screen.getByRole('button', { name: /Overdue/ })).toHaveAttribute('aria-pressed', 'true')
    const rows = within(await screen.findByTestId('issue-table')).getAllByRole('row').slice(1)
    expect(rows.length).toBeGreaterThan(0)
    rows.forEach((r) => expect(within(r).getByText(/d past due/)).toBeInTheDocument())
  })

  it('reads filters from the link', async () => {
    await renderApp('/issues?q=zzzz-not-a-real-issue')
    expect(await screen.findByText('No issues match')).toBeInTheDocument()
  })
})
