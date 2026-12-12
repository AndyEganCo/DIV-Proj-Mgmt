import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

describe('issue board', () => {
  beforeEach(() => localStorage.clear())

  it('switches the project Issues tab from list to board', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/issues')
    await screen.findByTestId('issue-table')
    await user.click(screen.getByRole('button', { name: 'Board' }))
    const board = await screen.findByTestId('issue-board')
    expect(within(board).getAllByRole('region').length).toBe(6)
    expect(within(board).getByRole('region', { name: /^In Progress, \d+ issues?$/ })).toBeInTheDocument()
    expect(within(board).getAllByTestId('board-card').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Board' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('moves a card from its menu and saves the new status', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/issues?layout=board')
    const board = await screen.findByTestId('issue-board')
    await user.click(within(board).getByRole('button', { name: 'Move T-0006' }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'On Hold' }))
    await waitFor(() => expect(read().issues.find((i) => i.id === 'i-p-1042-6')!.status).toBe('On Hold'))
    const onHold = within(board).getByTestId('board-column-On Hold')
    await waitFor(() => expect(within(onHold).getByText('T-0006')).toBeInTheDocument())
  })

  it('asks for a close note before completing from the board', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/issues?layout=board')
    const board = await screen.findByTestId('issue-board')
    await user.click(within(board).getByRole('button', { name: 'Move T-0006' }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Complete' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Close as complete', { selector: 'h2' })).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Note'), 'Reterminated and tested from FOH')
    await user.click(within(dialog).getByRole('button', { name: 'Close as complete' }))
    await waitFor(() => expect(read().issues.find((i) => i.id === 'i-p-1042-6')!.status).toBe('Complete'))
  })

  it('groups every project issue by assignee on the all issues page', async () => {
    await renderApp('/issues?layout=board&group=assignee')
    const board = await screen.findByTestId('issue-board')
    expect(within(board).getByRole('region', { name: /^Unassigned, / })).toBeInTheDocument()
    expect(within(board).getAllByText(/^HOWATLAN-\d{7} T-\d{4}$/).length).toBeGreaterThan(0)
    expect(screen.getByRole('combobox')).toHaveValue('assignee')
  })
})
