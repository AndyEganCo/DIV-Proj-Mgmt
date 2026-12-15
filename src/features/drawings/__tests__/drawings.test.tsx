import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('drawings tab', () => {
  it('shows the phase, the checklist by phase with set revisions, and checks a line', async () => {
    await renderApp('/projects/p-p-1063/drawings', 'u-jordan-pike')
    expect(await screen.findByText('Drawing phase')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Move to Review/ })).toBeInTheDocument()
    const cad = screen.getByRole('region', { name: 'CAD review checklist' })
    expect(within(cad).getByText('Current')).toBeInTheDocument()
    const line = 'Layers and xrefs clean, no placeholder text'
    const done = within(cad).getByRole('button', { name: `Done: ${line}` })
    expect(done).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(done)
    await waitFor(() => expect(within(cad).getByRole('button', { name: `Done: ${line}` })).toHaveAttribute('aria-pressed', 'true'))
    await waitFor(() => expect(read().drawingItems.find((i) => i.projectId === 'p-p-1063' && i.text === line)!.answer).toBe('yes'))
  })

  it('links phases to drawing set revisions in Documents', async () => {
    await renderApp('/projects/p-p-1042/drawings', 'u-jordan-pike')
    const ifc = await screen.findByRole('region', { name: 'IFC checklist' })
    expect(within(ifc).getByRole('link', { name: /IFC Rev 2/ })).toHaveAttribute('href', '/projects/HOWATLAN-0021142/documents/d-p-1042-dwg?rev=d-p-1042-dwg-2')
  })

  it('answers "Did you think about?" and turns a no into an RFI', async () => {
    await renderApp('/projects/p-p-1063/drawings?list=prompts', 'u-jordan-pike')
    const prompt = 'Shelf or pull out for the engineering laptop in the rack room'
    const group = await screen.findByRole('group', { name: `Answer: ${prompt}` })
    expect(within(group).getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText(`Note: ${prompt}`)).toHaveDisplayValue(/^Rack room is tight/)
    const rackRoom = screen.getByRole('region', { name: 'Rack room' })
    fireEvent.click(within(rackRoom).getByRole('button', { name: 'Draft RFI' }))
    expect(await within(rackRoom).findByRole('link', { name: /RFI-\d{2} draft/ })).toBeInTheDocument()

    const open = 'Lectern with mic, power and inputs'
    fireEvent.click(within(screen.getByRole('group', { name: `Answer: ${open}` })).getByRole('button', { name: 'N/A' }))
    await waitFor(() => expect(read().drawingItems.find((i) => i.projectId === 'p-p-1063' && i.text === open)!.answer).toBe('na'))
  })

  it('filters prompts to the no answers', async () => {
    await renderApp('/projects/p-p-1063/drawings?list=prompts', 'u-jordan-pike')
    fireEvent.click(await screen.findByRole('button', { name: 'No (2)' }))
    expect(screen.getAllByRole('group', { name: /^Answer:/ })).toHaveLength(2)
  })

  it('shows drawing progress on the project overview', async () => {
    await renderApp('/projects/p-p-1063')
    expect(await screen.findByText('Drawings', { selector: '[data-slot=card-title]' })).toBeInTheDocument()
    expect(await screen.findByTestId('drawing-phase')).toHaveTextContent('CAD review')
    expect(screen.getByText('2 answered no with no issue or RFI')).toBeInTheDocument()
  })
})

describe('admin drawing defaults', () => {
  it('lists defaults by phase and adds a prompt category', async () => {
    await renderApp('/admin?tab=drawings', 'u-andy-egan')
    expect(await screen.findByRole('region', { name: 'IFC' })).toBeInTheDocument()
    expect(screen.getByText('Rack power calculations for each rack')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Did you think about?' }))
    expect(await screen.findByText('Courtesy power at each rack')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('New category'), { target: { value: 'Acoustics' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(read().designCategories.some((c) => c.kind === 'prompt' && c.name === 'Acoustics')).toBe(true))
  })
})
