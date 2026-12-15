import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { listPurchaseOrders, savePurchaseOrder, signInAs } from '@/data/api'
import type { ProjectEmailRow } from '@/data/cloud/projectEmails'
import { resetDemo } from '@/data/store'
import { renderWithProviders } from '@/test/render'
import { ProjectEmails } from '../ProjectEmails'

const rows: ProjectEmailRow[] = []
const updates: unknown[] = []
vi.mock('@/data/cloud/projectEmails', () => ({
  projectEmailsAvailable: () => true,
  fetchProjectEmails: async () => rows,
  fetchInboxEmails: async () => [],
  updateProjectEmail: async (id: string, patch: unknown) => void updates.push({ id, patch }),
  projectEmailFileUrl: async () => 'https://example.test/file',
}))

const PROJECT = 'p-p-1042'

describe('forwarded emails on the Shipping tab', () => {
  it('lists a forwarded email and adds its tracking number to the PO it names', async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
    const po = await savePurchaseOrder(PROJECT, { number: 'PO-0077001', vendor: 'Shure', status: 'Open order', orderedAt: '', neededBy: '', notes: '', lines: [] })
    rows.splice(0, rows.length, {
      id: 'e1',
      project_id: PROJECT,
      project_ref: 'HOWATLAN-0021142',
      sender_id: null,
      from_address: 'marcus@onediversified.com',
      from_name: 'Marcus Bell',
      subject: 'FW: Your Shure order PO 0077001 has shipped HOWATLAN-0021142',
      body_text: 'Tracking 1Z999AA10123456784',
      received_at: '2026-12-15T10:00:00Z',
      found: { tracking: [{ number: '1Z999AA10123456784', carrier: 'UPS' }], poNumbers: ['0077001'] },
      attachments: [{ name: 'packing slip.pdf', path: 'e1/1-packing_slip.pdf', size: 20480, type: 'application/pdf' }],
      status: 'new',
      handled_by: null,
      handled_at: null,
    })
    const user = userEvent.setup()
    const pos = await listPurchaseOrders(PROJECT)
    renderWithProviders(<ProjectEmails projectId={PROJECT} projectNumber="HOWATLAN-0021142" pos={pos} canEdit />)

    expect(await screen.findByText('FW: Your Shure order PO 0077001 has shipped HOWATLAN-0021142')).toBeInTheDocument()
    expect(screen.getByText('projects@divprojecthub.com')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add to PO-0077001' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add tracking' })
    expect(within(dialog).getByLabelText('Tracking number')).toHaveValue('1Z999AA10123456784')
    await user.click(within(dialog).getByRole('button', { name: 'Add tracking' }))
    const after = (await listPurchaseOrders(PROJECT)).find((p) => p.id === po.id)!
    expect(after.shipments.map((s) => [s.carrier, s.trackingNumber])).toEqual([['UPS', '1Z999AA10123456784']])
  })

  it('marks an email done from its dialog', async () => {
    const user = userEvent.setup()
    renderWithProviders(<ProjectEmails projectId={PROJECT} projectNumber="HOWATLAN-0021142" pos={[]} canEdit />)
    await user.click(await screen.findByRole('button', { name: /FW: Your Shure order/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Tracking 1Z999AA10123456784')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /packing slip.pdf/ })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /Mark done/ }))
    expect(updates).toContainEqual({ id: 'e1', patch: { status: 'done' } })
  })
  it('offers a PO written as PO- in the chain, filled with the number and vendor', async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
    rows.splice(0, rows.length, {
      id: 'e2',
      project_id: PROJECT,
      project_ref: 'HOWATLAN-0021142',
      sender_id: null,
      from_address: 'marcus@onediversified.com',
      from_name: 'Marcus Bell',
      subject: 'FW: SMF cards HOWATLAN-0021142',
      body_text: 'From: Sam Ortiz <sortiz@northwind.com>\nShipped today.\n\nFrom: Marcus Bell <marcus@onediversified.com>\nPO-000333267',
      received_at: '2026-12-15T10:00:00Z',
      found: { tracking: [], poNumbers: ['PO-000333267'] },
      attachments: [],
      status: 'new',
      handled_by: null,
      handled_at: null,
    })
    const user = userEvent.setup()
    renderWithProviders(<ProjectEmails projectId={PROJECT} projectNumber="HOWATLAN-0021142" pos={[]} canEdit />)
    await user.click(await screen.findByRole('button', { name: 'Add PO-000333267' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByDisplayValue('PO-000333267')).toBeInTheDocument()
    expect(within(dialog).getByDisplayValue('Northwind')).toBeInTheDocument()
  })
})
