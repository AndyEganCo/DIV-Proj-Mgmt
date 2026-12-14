import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'
import { sampleTracker } from '@/test/sampleTracker'

const sampleFile = () =>
  new File([sampleTracker()], 'grace-tracker.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })

describe('tracker import dialog', () => {
  it('previews the sample with problem rows flagged, imports it and lists the batch for undo', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1085/issues', 'u-andy-egan')
    await user.click(await screen.findByRole('button', { name: /Import from Excel/ }))
    expect(await screen.findByRole('heading', { name: /Import a tracker/ })).toBeInTheDocument()

    await user.upload(screen.getByLabelText('Tracker workbook'), sampleFile())
    expect(await screen.findByRole('heading', { name: /Check the import/ })).toBeInTheDocument()
    expect(screen.getByText(/Skipped 2 blank rows and the example row/)).toBeInTheDocument()

    const rows = within(screen.getByRole('list', { name: 'Rows to import' }))
    expect(rows.getAllByRole('listitem', { name: /^Row \d+$/ })).toHaveLength(17)
    expect(rows.getByRole('listitem', { name: 'Row 20' })).toHaveAttribute('data-state', 'error')
    expect(rows.getByRole('listitem', { name: 'Row 15' })).toHaveAttribute('data-state', 'warning')
    expect(rows.getByRole('listitem', { name: 'Row 7' })).toHaveAttribute('data-state', 'ok')
    expect(screen.getByText(/Rick Alvarez, Jen Ostrowski/)).toBeInTheDocument()

    await user.click(screen.getByRole('switch'))
    expect(rows.getAllByRole('listitem', { name: /^Row \d+$/ })).toHaveLength(6)

    await user.click(screen.getByRole('button', { name: 'Import 16 issues to HOWATLAN-0021185' }))
    expect(await screen.findByText('16 issues imported to HOWATLAN-0021185')).toBeInTheDocument()
    await waitFor(() => expect(read().imports).toHaveLength(1))
    expect(read().issues.filter((i) => i.tags.includes('imported'))).toHaveLength(16)

    // Reopen: the batch is listed and can be undone
    await user.click(screen.getByRole('button', { name: /Import from Excel/ }))
    expect(await screen.findByText('grace-tracker.xlsx')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo import' }))
    await user.click(screen.getByRole('button', { name: 'Remove 16 issues' }))
    expect(await screen.findByText('Undone')).toBeInTheDocument()
    expect(read().issues.filter((i) => i.tags.includes('imported'))).toHaveLength(0)
  })

  it('explains when the file is not a workbook', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1085/issues', 'u-andy-egan')
    await user.click(await screen.findByRole('button', { name: /Import from Excel/ }))
    await user.upload(screen.getByLabelText('Tracker workbook'), new File(['TASK NUM,SHORT DESC'], 'tracker.xlsx'))
    expect(await screen.findByText('That file did not work')).toBeInTheDocument()
    expect(screen.getByText(/not an Excel workbook/)).toBeInTheDocument()
  })
})
