import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('timesheet screens', () => {
  it('opens this week prefilled from bookings and submits it', async () => {
    const user = userEvent.setup()
    await renderApp('/timesheets', 'u-jordan-pike')
    expect(await screen.findByRole('heading', { name: 'Timesheet' })).toBeInTheDocument()
    expect(await screen.findByText(/Prefilled from your bookings/)).toBeInTheDocument()
    const total = Number(screen.getByTestId('week-total').textContent?.replace(/\D+/g, ''))
    expect(total).toBeGreaterThan(0)

    await user.clear(screen.getByLabelText('Row 1 Mon hours'))
    await user.type(screen.getByLabelText('Row 1 Mon hours'), '9')
    await user.click(screen.getByRole('button', { name: /^Submit/ }))
    expect(await screen.findByText(/Waiting for a director to approve/)).toBeInTheDocument()
    const mine = read().timesheets.find((t) => t.userId === 'u-jordan-pike' && t.status === 'Submitted')
    expect(mine?.rows[0].hours[0]).toBe(9)
  })

  it('shows the returned note on last week', async () => {
    await renderApp('/timesheets', 'u-jordan-pike')
    await screen.findByRole('heading', { name: 'Timesheet' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Previous week' }))
    expect(await screen.findByText(/Move those hours and resubmit/)).toBeInTheDocument()
  })

  it('lets a director approve the queue', async () => {
    const user = userEvent.setup()
    await renderApp('/timesheets/approvals', 'u-dana-whitfield')
    const rows = await screen.findAllByTestId('approval-row')
    const before = rows.length
    await user.click(within(rows[0]).getByRole('button', { name: 'Approve' }))
    await screen.findByText(new RegExp(`Waiting for approval \\(${before - 1}\\)`))
    expect(screen.getByText(/Not submitted for/)).toBeInTheDocument()
  })

  it('tells others that directors approve', async () => {
    await renderApp('/timesheets/approvals', 'u-marcus-bell')
    expect(await screen.findByText('Directors and admins approve timesheets.')).toBeInTheDocument()
  })

  it('shows utilization on the schedule', async () => {
    await renderApp('/schedule/utilization', 'u-dana-whitfield')
    expect(await screen.findByRole('region', { name: /Utilization by person and week/ })).toBeInTheDocument()
    expect(screen.getAllByTestId('util-cell').length).toBeGreaterThan(20)
    expect(screen.getByRole('link', { name: 'Utilization' })).toHaveAttribute('aria-current', 'page')
  })
})
