import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('leadership dashboard', () => {
  it('shows the portfolio, KPIs and charts to a director', async () => {
    await renderApp('/dashboard', 'u-dana-whitfield')
    expect(await screen.findByText('Portfolio', { selector: '[data-slot=card-title]' })).toBeInTheDocument()
    expect(screen.getByText(/projects need attention\./)).toBeInTheDocument()
    expect(screen.getAllByText('Active projects').length).toBe(1)
    expect(screen.getByText('Engineering load')).toBeInTheDocument()
    for (const title of ['Issue aging', 'Opened vs closed', 'Engineering utilization', 'Shipping exceptions'])
      expect(screen.getByText(title, { selector: '[data-slot=card-title]' })).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(read().projects.length + 1)
    expect(within(table).getByText('Grace Fellowship Worship Center')).toBeInTheDocument()
    expect(within(table).getAllByText(/At risk|Watch|On track/).length).toBe(read().projects.length)
    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument()
  })

  it('filters by region', async () => {
    const user = userEvent.setup()
    await renderApp('/dashboard', 'u-andy-egan')
    const table = await screen.findByRole('table')
    expect(within(table).getByText('Northgate Arena Broadcast Upgrade')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Faith & Performance' }))
    await waitFor(() => expect(within(screen.getByRole('table')).queryByText('Northgate Arena Broadcast Upgrade')).not.toBeInTheDocument())
    expect(within(screen.getByRole('table')).getByText('Grace Fellowship Worship Center')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Faith & Performance' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/in Faith & Performance need attention|in Faith & Performance are on track/)).toBeInTheDocument()
  })

  it('is hidden from people outside leadership', async () => {
    await renderApp('/dashboard', 'u-marcus-bell')
    expect(await screen.findByText('The portfolio dashboard is for directors and admins')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument()
  })
})
