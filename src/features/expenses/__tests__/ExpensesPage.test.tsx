import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/render'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('ExpensesPage', () => {
  it('shows drafts ready to submit for an installer', async () => {
    await renderApp('/expenses', 'u-wes-harlan')
    expect(await screen.findByRole('heading', { name: 'Travel and expenses' })).toBeInTheDocument()
    expect(await screen.findByText('Ready to submit')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Submit 2 for/ })).toBeInTheDocument()
  })

  it('shows the PM what is waiting and approves it', async () => {
    await renderApp('/expenses?view=approvals', 'u-marcus-bell')
    const approve = await screen.findAllByRole('button', { name: /Approve/ })
    const before = approve.length
    await userEvent.click(approve[0])
    expect(await screen.findAllByRole('button', { name: /Approve/ })).toHaveLength(before - 1)
  })
})
