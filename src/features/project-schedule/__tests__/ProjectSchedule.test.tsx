import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('project schedule tab', () => {
  it('shows the Gantt with slip, critical path and the slipping list', async () => {
    await renderApp('/projects/p-p-1042/schedule')
    const gantt = await screen.findByRole('region', { name: 'Project Gantt' })
    expect(within(gantt).getByRole('button', { name: /Rack and device install,.*critical path/ })).toBeInTheDocument()
    expect(screen.getByText('Needs attention')).toBeInTheDocument()
    expect(screen.getAllByText(/8 days behind baseline/).length).toBeGreaterThan(0)
    expect(screen.getByText('Slipping and late')).toBeInTheDocument()
    expect(screen.getByText(/delayed shipment/)).toBeInTheDocument()
    // Finished phases start closed
    expect(within(gantt).getByRole('button', { name: /Engineering/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('edits a task from the sheet and previews what it pushes', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/schedule?task=st-p-1042-c1')
    const finish = await screen.findByLabelText('Finish')
    await user.clear(finish)
    await user.type(finish, '2027-02-10')
    expect(await screen.findByRole('status')).toHaveTextContent(/moves the project finish/)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(read().scheduleTasks.find((t) => t.id === 'st-p-1042-c1')!.finish).toBe('2027-02-10'))
  })
})
