import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('forwarded email and receiving screens', () => {
  it('reads a pasted sample email and auto matches it, with the late notice', async () => {
    const user = userEvent.setup()
    await renderApp('/shipping')
    await user.click(await screen.findByRole('button', { name: /Simulate forwarded email/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('button', { name: /FedEx delay/ }))
    expect(within(dialog).getByText('What the app found')).toBeInTheDocument()
    expect(within(dialog).getByText('PO-4602')).toBeInTheDocument()
    expect(within(dialog).getByText('774930218846')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Process email' }))
    expect(await within(dialog).findByText('Matched to PO-4602')).toBeInTheDocument()
    expect(within(dialog).getByText('Lands after the needed by date')).toBeInTheDocument()
  })

  it('sends an email with no PO number to the review queue', async () => {
    const user = userEvent.setup()
    await renderApp('/shipping')
    await user.click(await screen.findByRole('button', { name: /Simulate forwarded email/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('button', { name: /Freight pickup/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Process email' }))
    expect(await within(dialog).findByText('Sent to the review queue')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(await screen.findByText('BOL 55120 pickup confirmed, Harbor Point lighting')).toBeInTheDocument()
  })

  it('checks in a delivery with a shortage and logs the issue in one tap', async () => {
    const user = userEvent.setup()
    await renderApp('/shipping', 'u-wes-harlan')
    const card = (await screen.findByText(/On site, ready/)).closest('[data-slot=card]') as HTMLElement
    await user.click((await within(card).findAllByRole('button', { name: /Receive/ }))[0])
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText(/Count against the packing slip/)
    await user.click(within(dialog).getAllByRole('button', { name: 'Less good' })[0])
    expect(within(dialog).getByText('1 short')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Save receipt' }))
    expect(await within(dialog).findByText(/checked in$/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Log shortage issue' }))
    await waitFor(() => expect(within(dialog).getByText(/^T-\d{4} logged$/)).toBeInTheDocument())
  })

  it('shows a Receive button on shipments that are on the way', async () => {
    await renderApp('/projects/p-p-1071/shipping')
    expect((await screen.findAllByRole('button', { name: /Receive/ })).length).toBeGreaterThan(0)
  })
})
