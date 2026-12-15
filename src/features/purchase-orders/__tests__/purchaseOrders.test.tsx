import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { canEditProjectIn, listPurchaseOrders, signInAs } from '@/data/api'
import { read, resetDemo } from '@/data/store'
import { renderApp } from '@/test/render'
import { selectOption } from '@/test/selectOption'
import { ShipmentsTab } from '../ShipmentsTab'

const PROJECT = 'p-p-1042'

describe('project purchase orders tab', () => {
  it('adds a PO by hand, then adds tracking with the carrier filled in', async () => {
    const user = userEvent.setup()
    await renderApp(`/projects/${PROJECT}/purchase-orders`)
    await screen.findByRole('heading', { name: 'Purchase orders' })
    await user.click(await screen.findByRole('button', { name: /New PO/ }))
    let dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('PO number'), 'PO-88001')
    await user.type(within(dialog).getByLabelText('Vendor'), 'Biamp')
    await user.type(within(dialog).getByLabelText('Item 1 part number'), 'TesiraFORTE')
    await user.type(within(dialog).getByLabelText('Item 1 description'), 'DSP')
    await user.click(within(dialog).getByRole('button', { name: 'Add PO' }))

    // The new PO opens on save
    dialog = await screen.findByRole('dialog', { name: /PO-88001/ })
    expect(within(dialog).getByText('No tracking yet. Add the tracking number when the vendor ships.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /Add tracking/ }))
    dialog = await screen.findByRole('dialog', { name: 'Add tracking' })
    await user.type(within(dialog).getByLabelText('Tracking number'), '1Z999AA10123456784')
    expect(within(dialog).getByText('Looks like UPS.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add tracking' }))

    dialog = await screen.findByRole('dialog', { name: /PO-88001/ })
    const link = await within(dialog).findByRole('link', { name: /1Z999AA10123456784/ })
    expect(link).toHaveAttribute('href', expect.stringContaining('ups.com/track'))
    expect(link).toHaveAttribute('target', '_blank')
    const saved = (await listPurchaseOrders(PROJECT)).find((p) => p.number === 'PO-88001')!
    expect(saved.vendor).toBe('Biamp')
    expect(saved.shipments[0].carrier).toBe('UPS')
  })

  it('is view only for people who cannot edit the project', async () => {
    resetDemo()
    const viewer = read().users.find((u) => !canEditProjectIn(read(), u, PROJECT))!
    await renderApp(`/projects/${PROJECT}/purchase-orders`, viewer.id)
    await screen.findByRole('heading', { name: 'Purchase orders' })
    expect(await screen.findByRole('note')).toHaveTextContent('View only')
    expect(screen.queryByRole('button', { name: /New PO/ })).not.toBeInTheDocument()
  })
})

describe('beta shipping tab', () => {
  async function renderShipping() {
    resetDemo()
    await signInAs('u-marcus-bell')
    const router = createMemoryRouter([{ path: '/projects/:projectId/shipping', element: <ShipmentsTab /> }], { initialEntries: [`/projects/${PROJECT}/shipping`] })
    return render(
      <Providers client={makeQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    )
  }

  it('lists tracking across the POs and adds one after picking the PO', async () => {
    const user = userEvent.setup()
    await renderShipping()
    await screen.findByRole('heading', { name: 'Shipping' })
    await user.click(screen.getByRole('button', { name: 'All' }))
    const pos = await listPurchaseOrders(PROJECT)
    const first = pos.find((p) => p.shipments.some((s) => s.trackingNumber))!
    expect((await screen.findAllByText(first.number)).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: /Add tracking/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Add tracking' })
    await selectOption(user, within(dialog).getByLabelText('PO'), pos[0].id)
    await user.type(within(dialog).getByLabelText('Tracking number'), '774930218846')
    expect(within(dialog).getByText('Looks like FedEx.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add tracking' }))
    await waitFor(async () => expect((await listPurchaseOrders(PROJECT)).find((p) => p.id === pos[0].id)!.shipments.some((s) => s.trackingNumber === '774930218846')).toBe(true))
    expect(await screen.findByRole('link', { name: /774930218846/ })).toHaveAttribute('href', expect.stringContaining('fedex.com'))
  })
  it('asks before adding tracking with no PO, then lists it as No PO', async () => {
    const user = userEvent.setup()
    await renderShipping()
    await screen.findByRole('heading', { name: 'Shipping' })
    await user.click(screen.getByRole('button', { name: /Add tracking/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Add tracking' })
    await user.type(within(dialog).getByLabelText('Tracking number'), '880160139960')
    await user.click(within(dialog).getByRole('button', { name: 'Add tracking' }))
    expect(within(dialog).getByText(/Add this tracking with no PO/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add with no PO' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add tracking' })).not.toBeInTheDocument())
    expect(await screen.findByText('No PO')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /880160139960/ })).toBeInTheDocument()
  })
})
