import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getIssue } from '@/data/api'
import { read } from '@/data/store'
import { renderApp } from '@/test/render'

const ISSUE = 'i-p-1042-2'
const PATH = `/projects/p-p-1042/issues/${ISSUE}`

describe('deleting issues', () => {
  it('lets the PM delete an issue from its page after a confirm', async () => {
    const user = userEvent.setup()
    await renderApp(PATH)
    await user.click(await screen.findByRole('button', { name: /Delete/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/can restore it/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete issue' }))
    await waitFor(() => expect(read().issues.some((i) => i.id === ISSUE)).toBe(false))
    expect(await getIssue(ISSUE)).toBeNull()
    expect(await screen.findByRole('group', { name: 'Saved views' })).toBeInTheDocument()
  })

  it('hides Delete from a member who did not log the issue', async () => {
    await renderApp(PATH, 'u-wes-harlan')
    const issue = read().issues.find((i) => i.id === ISSUE)!
    expect(issue.createdById).not.toBe('u-wes-harlan')
    await screen.findByLabelText('Status')
    expect(screen.queryByRole('button', { name: /^Delete$/ })).not.toBeInTheDocument()
  })

  it('deletes ticked issues from the list in one go', async () => {
    const user = userEvent.setup()
    await renderApp('/projects/p-p-1042/issues?view=all&state=all')
    const table = await screen.findByTestId('issue-table')
    const before = read().issues.filter((i) => i.projectId === 'p-p-1042').length
    const boxes = within(table).getAllByRole('checkbox', { name: /^Select (?!all)/ })
    await user.click(boxes[0])
    await user.click(boxes[1])
    await user.click(screen.getByRole('button', { name: 'Delete 2' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2)
    await user.click(within(dialog).getByRole('button', { name: 'Delete 2 issues' }))
    await waitFor(() => expect(read().issues.filter((i) => i.projectId === 'p-p-1042').length).toBe(before - 2))
    expect(read().deletedIssues).toHaveLength(2)
  })
})
