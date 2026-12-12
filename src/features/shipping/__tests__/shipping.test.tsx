import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('shipping screens', () => {
  it('shows exceptions, in transit and the email queue on /shipping', async () => {
    await renderApp('/shipping')
    expect(await screen.findByText('Exceptions')).toBeInTheDocument()
    expect(screen.getByText('In transit', { selector: '[data-slot=card-title]' })).toBeInTheDocument()
    expect(await screen.findByText('BOL 778120 pickup confirmed')).toBeInTheDocument()
    expect(screen.getByText('Backorder notice')).toBeInTheDocument()
    expect((await screen.findAllByText(/after needed by|Lands \d+d after|Vendor reports|Not shipped, needed|No ETA, needed/)).length).toBeGreaterThan(0)
  })

  it('matches an email to a PO and drops it from the queue', async () => {
    const user = userEvent.setup()
    await renderApp('/shipping')
    const subject = await screen.findByText('BOL 778120 pickup confirmed')
    const card = subject.closest('.rounded-2xl') as HTMLElement
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Match' })).toBeEnabled())
    await user.click(within(card).getByRole('button', { name: 'Match' }))
    await waitFor(() => expect(screen.queryByText('BOL 778120 pickup confirmed')).not.toBeInTheDocument())
    expect(screen.getByText('Backorder notice')).toBeInTheDocument()
  })

  it('shows POs and the rack and room view on the project tab', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/shipping')
    expect(await screen.findByText('Purchase orders')).toBeInTheDocument()
    expect((await screen.findAllByText(/^PO-45\d\d$/)).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/^Needed by /).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('tab', { name: 'By rack and room' }))
    expect(await screen.findByText('Main Auditorium')).toBeInTheDocument()
  })

  it('builds the project POs from the D365 Items Required', async () => {
    await renderApp('/projects/p-p-1042/shipping')
    expect(await screen.findByText(/POs are built from the D365 Items Required/)).toBeInTheDocument()
    const po = (await screen.findByText('PO-4710')).closest('[data-slot=card]') as HTMLElement
    expect(within(po).getByText('Northline AV Supply')).toBeInTheDocument()
    expect(within(po).getByText('In Transit')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /sync now/i })).toBeInTheDocument()
  })
})
