import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

describe('equipment tab', () => {
  it('lists the Items Required with status rollups, told vs sold and filters', async () => {
    await renderApp('/projects/p-p-1042/equipment')
    expect(await screen.findByText(/Items Required, \d+ lines/)).toBeInTheDocument()
    const pipeline = screen.getByLabelText('Equipment by status')
    expect(within(pipeline).getByText('Ready to order')).toBeInTheDocument()
    expect(within(pipeline).getByText('Received')).toBeInTheDocument()
    expect(await screen.findByText('Told vs sold')).toBeInTheDocument()
    expect(screen.getAllByText('TBD Equipment').length).toBeGreaterThan(0)

    await userEvent.click(within(screen.getByRole('tablist', { name: 'Equipment status' })).getByRole('tab', { name: 'TBD and OFE' }))
    expect(screen.queryAllByText('PO-4501').length).toBe(0)
    expect(screen.getAllByText('TBD Material').length).toBeGreaterThan(0)
  })

  it('opens every D365 field of a line', async () => {
    await renderApp('/projects/p-p-1042/equipment?state=other')
    const tbd = await screen.findAllByText('TBD Equipment')
    await userEvent.click(tbd[0])
    expect(await screen.findByText('DIV-A50000001')).toBeInTheDocument()
    expect(screen.getByText('Engineering notes')).toBeInTheDocument()
    expect(screen.getByText('VSP vendor account')).toBeInTheDocument()
  })

  it('shows the D365 project card on the overview', async () => {
    await renderApp('/projects/p-p-1042')
    const card = await screen.findByLabelText('D365 project')
    expect(within(card).getByText('HOWATLAN-0021142')).toBeInTheDocument()
    expect(within(card).getByText('House of Worship, Atlanta')).toBeInTheDocument()
    expect(within(card).getByText('CNTR-000061588')).toBeInTheDocument()
    await userEvent.click(within(card).getByRole('button', { name: 'All D365 fields' }))
    expect(await screen.findByText('CRM opportunity ID')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByText('Harold Pemberton')).toBeInTheDocument()
  })
})
