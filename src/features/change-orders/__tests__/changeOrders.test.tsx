import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'
import { projectRefOf } from '@/lib/projectRef'

const P = 'p-p-1042'
const co = (n: number) => read().changeOrders.find((c) => c.id === `co-p-1042-${n}`)!

describe('change order screens', () => {
  it('shows the CO log with contract totals', async () => {
    await renderApp(`/projects/${P}/change-orders`)
    expect(await screen.findByText('Change order log')).toBeInTheDocument()
    expect(screen.getByText('Revised contract')).toBeInTheDocument()
    expect(screen.getByText('Added stage pockets and stage I/O expansion')).toBeInTheDocument()
    expect(screen.getByText('Waiting on director approval')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('tab', { name: /^Signed/ }))
    expect(screen.getByText('Add confidence monitor')).toBeInTheDocument()
    expect(screen.queryByText('Added stage pockets and stage I/O expansion')).not.toBeInTheDocument()
  })

  it('requests a CO from an issue', async () => {
    const issue = read().issues.find((i) => i.projectId === P)!
    await renderApp(`/projects/${P}/change-orders?new=1&issue=${issue.id}`)
    const dialog = await screen.findByRole('dialog')
    const user = userEvent.setup()
    await waitFor(() => expect(within(dialog).getByLabelText('Issue')).toHaveValue(issue.id))
    await user.type(within(dialog).getByLabelText('Title'), 'Add lectern mic')
    await user.click(within(dialog).getByRole('button', { name: 'Request change order' }))
    expect(await screen.findByRole('heading', { name: 'Add lectern mic' })).toBeInTheDocument()
    expect(read().changeOrders.find((c) => c.title === 'Add lectern mic')!.source.issueId).toBe(issue.id)
  })

  it('lets the director approve a CO waiting on her', async () => {
    await renderApp(`/projects/${P}/change-orders/${co(4).id}`, 'u-dana-whitfield')
    expect(await screen.findByText('Your director approval')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(co(4).status).toBe('approved'))
    expect(await screen.findAllByText('Ready to send')).not.toHaveLength(0)
  })

  it('sends an approved CO to the client', async () => {
    await renderApp(`/projects/${P}/change-orders/${co(7).id}`)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Send to client' }))
    await user.type(screen.getByLabelText(/Note to/), 'Pricing good for 30 days')
    await user.click(screen.getByRole('button', { name: 'Send for signature' }))
    await waitFor(() => expect(co(7).status).toBe('sent'))
  })

  it('prices a CO line by line', async () => {
    await renderApp(`/projects/${P}/change-orders/${co(6).id}`)
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Add a line' })
    await user.type(within(form).getByLabelText('Description'), 'Install receivers')
    await user.type(within(form).getByLabelText('Hours'), '4')
    await user.click(within(form).getByRole('button', { name: 'Add line' }))
    await waitFor(() => expect(co(6).lines).toHaveLength(1))
    expect(co(6)).toMatchObject({ status: 'pricing' })
    expect(co(6).lines[0]).toMatchObject({ laborRole: 'Install tech', unitPrice: 115 })
  })

  it('syncs a signed CO to D365', async () => {
    await renderApp(`/projects/${P}/change-orders/${co(2).id}`)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Sync to D365' }))
    await waitFor(() => expect(co(2).d365?.number).toBe(`${read().projects.find((p) => p.id === P)!.number}-CO-002`))
  })
})

describe('change orders in the client portal', () => {
  it('lets the owner rep sign a CO with a typed name', async () => {
    await renderApp(`/portal/projects/${P}/change-orders/${co(3).id}`, 'u-renee-ellison')
    expect(await screen.findByRole('heading', { name: 'Second IFB for talent' })).toBeInTheDocument()
    expect(screen.queryByText(/cost|margin/i)).not.toBeInTheDocument()
    const user = userEvent.setup()
    const sign = screen.getByRole('button', { name: /Sign change order/ })
    expect(sign).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'I approve this change' }))
    await user.type(screen.getByLabelText('Type your full name to sign'), 'Renee Ellison')
    await user.click(sign)
    await waitFor(() => expect(co(3).status).toBe('signed'))
    expect(co(3).signatureName).toBe('Renee Ellison')
  })

  it('says not found for a CO that has not been sent', async () => {
    await renderApp(`/portal/projects/${P}/change-orders/${co(4).id}`, 'u-renee-ellison')
    expect(await screen.findByRole('heading', { name: 'Change order not found' })).toBeInTheDocument()
  })
})

describe('change orders on the issue page', () => {
  it('links COs started from the issue', async () => {
    const c = co(7)
    await renderApp(`/projects/${P}/issues/${c.source.issueId}`)
    expect(await screen.findByRole('link', { name: 'Start a change order' })).toBeInTheDocument()
    expect(await screen.findByText(c.title)).toBeInTheDocument()
  })

  it('requests a CO from an RFI with cost impact', async () => {
    const rfi = read().rfis.find((r) => r.projectId === P && r.costImpact === 'Yes' && !read().changeOrders.some((c) => c.source.rfiId === r.id))!
    await renderApp(`/projects/${projectRefOf(P)}/rfis/${rfi.id}`)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Request change order' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByLabelText('RFI')).toHaveValue(rfi.id))
    await user.click(within(dialog).getByRole('button', { name: 'Request change order' }))
    expect(await screen.findByRole('heading', { name: rfi.subject })).toBeInTheDocument()
    const created = read().changeOrders.find((c) => c.source.rfiId === rfi.id)!
    expect(created.source.kind).toBe('rfi')
    expect(screen.getByRole('link', { name: created.source.ref! })).toHaveAttribute('href', `/projects/${projectRefOf(P)}/rfis/${rfi.id}`)
  })

  it('shows the IR line number on a synced CO', async () => {
    const synced = read().changeOrders.find((c) => c.d365 && c.number === 'CO-001' && c.projectId === P)!
    await renderApp(`/projects/${P}/change-orders/${synced.id}`)
    const links = await screen.findAllByRole('link', { name: /^IR line \d+$/ })
    expect(links.length).toBe(synced.lines.filter((l) => l.kind === 'equipment').length)
    expect(links[0]).toHaveAttribute('href', `/projects/HOWATLAN-0021142/equipment`)
  })
})
